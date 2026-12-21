"use server";
import { createHash } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { accounts, bankAccounts, bankStatementLines, journalEntries, journalLines } from "@/db/schema";
import { AccountingError, audit, postEntry } from "@/lib/accounting/engine";
import { parseStatement } from "@/lib/bank/import";
import { D } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

const enc = encodeURIComponent;

export async function createBankAccount(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/bancos?error=${enc(m)}`);
  if (!WRITERS.includes(u.role)) fail("Su rol no permite crear cuentas bancarias.");
  const p = z.object({
    name: z.string().trim().min(3, "Indique un nombre para la cuenta."), bank: z.string().trim().max(80),
    number: z.string().trim().max(40), currency: z.enum(["VES", "USD"]), accountId: z.string().uuid("Elija la cuenta contable."),
  }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  const [acc] = await db.select().from(accounts).where(and(eq(accounts.id, d.accountId), eq(accounts.companyId, u.companyId)));
  if (!acc || !acc.postable || acc.type !== "activo") return fail("La cuenta contable debe ser de activo y aceptar movimientos.");
  const [dup] = await db.select({ id: bankAccounts.id }).from(bankAccounts).where(and(eq(bankAccounts.companyId, u.companyId), eq(bankAccounts.accountId, d.accountId)));
  if (dup) return fail("Esa cuenta contable ya está asignada a otra cuenta bancaria.");
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(bankAccounts).values({ ...d, companyId: u.companyId }).returning();
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "CREAR", entity: "bank_accounts", entityId: row.id, detail: { name: d.name } });
  });
  revalidatePath("/bancos");
  redirect("/bancos?ok=1");
}

/** Movimiento sin documento (comisiones, intereses, traspasos, aportes...). */
export async function createMovement(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/bancos/movimiento?error=${enc(m)}`);
  if (!WRITERS.includes(u.role)) fail("Su rol no permite registrar movimientos.");
  const p = z.object({
    bankAccountId: z.string().uuid(), date: z.string(), type: z.enum(["ingreso", "egreso"]), counterId: z.string().uuid("Elija la cuenta de contrapartida."),
    amount: z.string().refine((v) => { const d = D(v.replace(",", ".")); return !d.isNaN() && d.gt(0) && d.decimalPlaces() <= 2; }, "Monto no válido."),
    reference: z.string().trim().max(60), concept: z.string().trim().min(3, "Escriba el concepto.").max(200),
  }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  try {
    await db.transaction(async (tx) => {
      const [bank] = await tx.select().from(bankAccounts).where(and(eq(bankAccounts.id, d.bankAccountId), eq(bankAccounts.companyId, u.companyId)));
      if (!bank) throw new AccountingError("La cuenta bancaria no existe.");
      if (bank.accountId === d.counterId) throw new AccountingError("La contrapartida no puede ser la misma cuenta del banco.");
      const amt = D(d.amount.replace(",", ".")).toFixed(2);
      const bankSide = d.type === "ingreso" ? "debit" : "credit", counterSide = d.type === "ingreso" ? "credit" : "debit";
      await postEntry(tx, {
        companyId: u.companyId, userId: u.id, date: d.date, source: "BANCO", sourceRef: d.reference || null,
        concept: `${bank.name}: ${d.concept}${d.reference ? ` (ref. ${d.reference})` : ""}`,
        lines: [{ accountId: bank.accountId, [bankSide]: amt, memo: d.reference || null }, { accountId: d.counterId, [counterSide]: amt, memo: d.concept }],
      });
    });
  } catch (e) { if (e instanceof AccountingError) return fail(e.message); throw e; }
  revalidatePath("/bancos");
  redirect("/bancos?ok=" + enc("Movimiento registrado y contabilizado."));
}

export async function importStatement(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("bankAccountId"));
  const back = `/bancos/${id}/conciliacion`;
  if (!WRITERS.includes(u.role)) redirect(`${back}?error=${enc("Su rol no permite importar estados de cuenta.")}`);
  const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.id, id), eq(bankAccounts.companyId, u.companyId)));
  const file = fd.get("file");
  if (!bank || !(file instanceof File) || file.size === 0) redirect(`${back}?error=${enc("Elija un archivo del banco (.xlsx o .csv).")}`);
  if (file.size > 3_000_000) redirect(`${back}?error=${enc("El archivo supera 3 MB.")}`);
  const { rows, errors } = await parseStatement(file);
  if (rows.length === 0) redirect(`${back}?error=${enc(errors[0] ?? "El archivo no tiene movimientos.")}`);
  if (rows.length > 5000) redirect(`${back}?error=${enc("Máximo 5.000 movimientos por archivo.")}`);

  const seen = new Map<string, number>();
  const values = rows.map((r) => {
    const base = [r.date, r.amount, r.reference, r.description].join("|");
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n); // mismo movimiento repetido en el archivo: se distingue por orden
    return { companyId: u.companyId, bankAccountId: bank.id, ...r, fingerprint: createHash("sha1").update(`${base}|${n}`).digest("hex") };
  });
  let inserted = 0;
  await db.transaction(async (tx) => {
    for (let i = 0; i < values.length; i += 500) {
      const res = await tx.insert(bankStatementLines).values(values.slice(i, i + 500)).onConflictDoNothing().returning({ id: bankStatementLines.id });
      inserted += res.length;
    }
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "IMPORTAR_ESTADO", entity: "bank_accounts", entityId: bank.id, detail: { inserted, file: file.name } });
  });
  revalidatePath(back);
  const skipped = rows.length - inserted;
  redirect(`${back}?ok=${enc(`${inserted} movimientos importados${skipped ? `, ${skipped} ya existían` : ""}${errors.length ? `, ${errors.length} filas con error (${errors[0]})` : ""}.`)}`);
}

type Ledger = { id: string; date: string; number: string; net: ReturnType<typeof D> };
async function unmatchedLedger(companyId: string, accountId: string): Promise<Ledger[]> {
  const rows = await db.select({ id: journalLines.id, date: journalEntries.date, number: journalEntries.number, debit: journalLines.debit, credit: journalLines.credit })
    .from(journalLines).innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .leftJoin(bankStatementLines, eq(bankStatementLines.journalLineId, journalLines.id))
    .where(and(eq(journalEntries.companyId, companyId), eq(journalLines.accountId, accountId), isNull(bankStatementLines.id)));
  return rows.map((r) => ({ id: r.id, date: r.date, number: r.number, net: D(r.debit).minus(D(r.credit)) }));
}

/** Empareja uno a uno por monto exacto y fecha cercana (hasta 5 días); si hay varias, la más próxima. */
export async function autoReconcile(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("bankAccountId"));
  const back = `/bancos/${id}/conciliacion`;
  if (!WRITERS.includes(u.role)) redirect(`${back}?error=${enc("Su rol no permite conciliar.")}`);
  const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.id, id), eq(bankAccounts.companyId, u.companyId)));
  if (!bank) redirect("/bancos");
  const [lines, ledger] = await Promise.all([
    db.select().from(bankStatementLines).where(and(eq(bankStatementLines.bankAccountId, id), isNull(bankStatementLines.journalLineId))),
    unmatchedLedger(u.companyId, bank.accountId),
  ]);
  const used = new Set<string>();
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  const pairs: [string, string][] = [];
  for (const l of lines) {
    let best: Ledger | null = null, bestGap = 6;
    for (const g of ledger) {
      if (used.has(g.id) || !g.net.equals(l.amount)) continue;
      const gap = Math.abs(day(g.date) - day(l.date));
      if (gap < bestGap) { best = g; bestGap = gap; }
    }
    if (best) { used.add(best.id); pairs.push([l.id, best.id]); }
  }
  await db.transaction(async (tx) => {
    for (const [lineId, jl] of pairs) await tx.update(bankStatementLines).set({ journalLineId: jl, matchedAt: new Date() }).where(eq(bankStatementLines.id, lineId));
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "CONCILIAR_AUTO", entity: "bank_accounts", entityId: id, detail: { matched: pairs.length } });
  });
  revalidatePath(back);
  redirect(`${back}?ok=${enc(`${pairs.length} movimientos conciliados automáticamente.`)}`);
}

export async function matchManual(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("bankAccountId"));
  const back = `/bancos/${id}/conciliacion`;
  const fail = (m: string): never => redirect(`${back}?error=${enc(m)}`);
  if (!WRITERS.includes(u.role)) fail("Su rol no permite conciliar.");
  const lineId = String(fd.get("statementLineId") ?? ""), jlId = String(fd.get("journalLineId") ?? "");
  if (!lineId || !jlId) return fail("Seleccione un movimiento del banco y una partida de los libros.");
  const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.id, id), eq(bankAccounts.companyId, u.companyId)));
  const [line] = await db.select().from(bankStatementLines).where(and(eq(bankStatementLines.id, lineId), eq(bankStatementLines.bankAccountId, id)));
  const [jl] = await db.select({ id: journalLines.id, debit: journalLines.debit, credit: journalLines.credit, accountId: journalLines.accountId })
    .from(journalLines).innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(eq(journalLines.id, jlId), eq(journalEntries.companyId, u.companyId)));
  if (!bank || !line || !jl || jl.accountId !== bank.accountId) return fail("La selección no es válida.");
  if (line.journalLineId) return fail("Ese movimiento del banco ya está conciliado.");
  if (!D(jl.debit).minus(D(jl.credit)).equals(line.amount)) return fail("Los montos no coinciden. Registre primero el movimiento que falta (por ejemplo, una comisión).");
  try {
    await db.update(bankStatementLines).set({ journalLineId: jl.id, matchedAt: new Date() }).where(eq(bankStatementLines.id, line.id));
  } catch { return fail("Esa partida de los libros ya está conciliada."); }
  revalidatePath(back);
  redirect(`${back}?ok=1`);
}

export async function unmatch(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("bankAccountId")), lineId = String(fd.get("statementLineId"));
  const back = `/bancos/${id}/conciliacion`;
  if (!WRITERS.includes(u.role)) redirect(`${back}?error=${enc("Su rol no permite deshacer conciliaciones.")}`);
  await db.update(bankStatementLines).set({ journalLineId: null, matchedAt: null })
    .where(and(eq(bankStatementLines.id, lineId), eq(bankStatementLines.companyId, u.companyId), eq(bankStatementLines.bankAccountId, id)));
  revalidatePath(back);
  redirect(`${back}?ok=1`);
}
