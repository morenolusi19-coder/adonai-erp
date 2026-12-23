"use server";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { accounts, depreciationLines, depreciationRuns, fixedAssets, journalEntries } from "@/db/schema";
import { AccountingError, audit, postEntry, voidEntry, type LineInput } from "@/lib/accounting/engine";
import { depreciationPlan } from "@/lib/assets";
import { D, MESES, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

const enc = encodeURIComponent;
const money = z.string().transform((v) => v.replace(",", ".")).refine((v) => { const d = D(v || 0); return !d.isNaN() && !d.isNegative() && d.decimalPlaces() <= 2; }, "Monto no válido (máximo 2 decimales).");

export async function createAsset(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/activos?error=${enc(m)}`);
  if (!WRITERS.includes(u.role)) fail("Su rol no permite registrar activos.");
  const p = z.object({
    code: z.string().trim().min(1, "Indique el código.").max(30), name: z.string().trim().min(3, "Indique el nombre.").max(160),
    acquisitionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida."), cost: money, residual: money,
    lifeMonths: z.coerce.number().int().min(1, "La vida útil debe ser de al menos 1 mes.").max(600),
    assetAccountId: z.string().uuid("Elija la cuenta del activo."), accumulatedAccountId: z.string().uuid("Elija la cuenta de depreciación acumulada."),
    expenseAccountId: z.string().uuid("Elija la cuenta de gasto por depreciación."),
  }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  if (D(d.cost).lte(0)) return fail("El costo debe ser mayor que cero.");
  if (D(d.residual).gte(d.cost)) return fail("El valor residual debe ser menor que el costo.");
  const ids = [d.assetAccountId, d.accumulatedAccountId, d.expenseAccountId];
  const found = await db.select().from(accounts).where(and(eq(accounts.companyId, u.companyId)));
  const by = new Map(found.map((a) => [a.id, a]));
  const [a, ac, ex] = ids.map((i) => by.get(i));
  if (!a || !ac || !ex || ![a, ac, ex].every((x) => x.postable && x.active)) return fail("Las cuentas elegidas deben existir y aceptar movimientos.");
  if (a.type !== "activo" || ac.type !== "activo") return fail("El activo y su depreciación acumulada deben ser cuentas de activo.");
  if (ex.type !== "gasto" && ex.type !== "costo") return fail("La cuenta de depreciación del período debe ser de gasto o costo.");
  const [dup] = await db.select({ id: fixedAssets.id }).from(fixedAssets).where(and(eq(fixedAssets.companyId, u.companyId), eq(fixedAssets.code, d.code)));
  if (dup) return fail(`Ya existe un activo con el código ${d.code}.`);

  // Se empieza a depreciar el mes de la adquisición.
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(fixedAssets).values({
      companyId: u.companyId, code: d.code, name: d.name, acquisitionDate: d.acquisitionDate, cost: D(d.cost).toFixed(2), residual: D(d.residual).toFixed(2),
      lifeMonths: d.lifeMonths, startDate: `${d.acquisitionDate.slice(0, 7)}-01`, assetAccountId: d.assetAccountId,
      accumulatedAccountId: d.accumulatedAccountId, expenseAccountId: d.expenseAccountId, createdBy: u.id,
    }).returning({ id: fixedAssets.id });
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "CREAR", entity: "fixed_assets", entityId: row.id, detail: { code: d.code, cost: d.cost } });
  });
  revalidatePath("/activos");
  redirect("/activos?ok=" + enc("Activo registrado. La depreciación se calcula en «Depreciación»."));
}

export async function runDepreciation(fd: FormData) {
  const u = await requireUser();
  const year = Number(fd.get("year")), month = Number(fd.get("month"));
  const back = `/activos/depreciacion?year=${year}&month=${month}`;
  const fail = (m: string): never => redirect(`${back}&error=${enc(m)}`);
  if (!WRITERS.includes(u.role)) fail("Su rol no permite contabilizar la depreciación.");
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) fail("Período no válido.");
  try {
    await db.transaction(async (tx) => {
      const [exists] = await tx.select({ id: depreciationRuns.id }).from(depreciationRuns)
        .where(and(eq(depreciationRuns.companyId, u.companyId), eq(depreciationRuns.year, year), eq(depreciationRuns.month, month), eq(depreciationRuns.voided, false)));
      if (exists) throw new AccountingError(`La depreciación de ${MESES[month - 1]} de ${year} ya fue contabilizada. Anúlela primero si necesita rehacerla.`);
      const plan = await depreciationPlan(u.companyId, year, month, tx);
      if (plan.length === 0) throw new AccountingError("No hay activos con depreciación pendiente en ese mes.");

      // Un solo asiento: se agrupa por par (gasto, depreciación acumulada).
      const groups = new Map<string, { exp: string; acc: string; total: ReturnType<typeof D> }>();
      for (const p of plan) {
        const k = `${p.asset.expenseAccountId}|${p.asset.accumulatedAccountId}`;
        const g = groups.get(k) ?? { exp: p.asset.expenseAccountId, acc: p.asset.accumulatedAccountId, total: D(0) };
        g.total = g.total.plus(p.amount); groups.set(k, g);
      }
      const lines: LineInput[] = [...groups.values()].flatMap((g) => [
        { accountId: g.exp, debit: g.total.toFixed(2), memo: "Depreciación del mes" }, { accountId: g.acc, credit: g.total.toFixed(2), memo: "Depreciación del mes" },
      ]);
      const total = plan.reduce((s, p) => s.plus(p.amount), D(0));
      const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
      const entry = await postEntry(tx, { companyId: u.companyId, userId: u.id, date: last, source: "DEP", sourceRef: `${year}-${String(month).padStart(2, "0")}`, concept: `Depreciación de activos fijos ${MESES[month - 1]} ${year}`, lines });
      const [run] = await tx.insert(depreciationRuns).values({ companyId: u.companyId, year, month, entryId: entry.id, total: total.toFixed(2), createdBy: u.id }).returning({ id: depreciationRuns.id });
      await tx.insert(depreciationLines).values(plan.map((p) => ({ runId: run.id, assetId: p.asset.id, amount: p.amount.toFixed(2) })));
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "DEPRECIAR", entity: "depreciation_runs", entityId: run.id, detail: { year, month, total: total.toFixed(2), entry: entry.number } });
    });
  } catch (e) {
    if (e instanceof AccountingError) return fail(e.message);
    if (String(e).includes("dep_run_month_active")) return fail("Otra persona acaba de contabilizar la depreciación de ese mes.");
    throw e;
  }
  revalidatePath("/activos"); revalidatePath("/activos/depreciacion");
  redirect(`${back}&ok=${enc("Depreciación contabilizada.")}`);
}

export async function voidDepreciation(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("id"));
  let error: string | null = null, year = new Date().getFullYear(), month = 1;
  if (!WRITERS.includes(u.role)) error = "Su rol no permite anular la depreciación.";
  else {
    try {
      await db.transaction(async (tx) => {
        const [run] = await tx.select().from(depreciationRuns).where(and(eq(depreciationRuns.id, id), eq(depreciationRuns.companyId, u.companyId)));
        if (!run) throw new AccountingError("La corrida no existe.");
        year = run.year; month = run.month;
        if (run.voided) throw new AccountingError("Ya está anulada.");
        const [orig] = await tx.select({ status: journalEntries.status }).from(journalEntries).where(eq(journalEntries.id, run.entryId));
        if (orig?.status !== "anulado") await voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId: run.entryId, date: today() });
        await tx.update(depreciationRuns).set({ voided: true }).where(eq(depreciationRuns.id, run.id));
        await audit(tx, { companyId: u.companyId, userId: u.id, action: "ANULAR", entity: "depreciation_runs", entityId: run.id, detail: { year: run.year, month: run.month } });
      });
    } catch (e) { if (e instanceof AccountingError) error = e.message; else throw e; }
  }
  revalidatePath("/activos/depreciacion");
  const back = `/activos/depreciacion?year=${year}&month=${month}`;
  redirect(error ? `${back}&error=${enc(error)}` : `${back}&ok=${enc("Depreciación anulada con su asiento de reverso.")}`);
}
