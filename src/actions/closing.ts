"use server";
import { and, eq, gt } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { fiscalClosings, periods } from "@/db/schema";
import { AccountingError, audit, postEntry, voidEntry } from "@/lib/accounting/engine";
import { closingPlan } from "@/lib/accounting/closing";
import { requireLinks } from "@/lib/accounting/links";
import { requireUser } from "@/lib/session";

const enc = encodeURIComponent;

export async function closeYear(fd: FormData) {
  const u = await requireUser();
  const year = Number(fd.get("year"));
  const back = `/cierre?year=${year}`;
  const fail = (m: string): never => redirect(`${back}&error=${enc(m)}`);
  if (u.role !== "admin" && u.role !== "contador") fail("Solo un administrador o contador puede cerrar el ejercicio.");
  if (!Number.isInteger(year) || year < 2000 || year > new Date().getFullYear()) fail("Año no válido.");
  if (fd.get("confirm") !== "on") fail("Marque la confirmación para continuar.");
  try {
    await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(fiscalClosings).where(and(eq(fiscalClosings.companyId, u.companyId), eq(fiscalClosings.year, year), eq(fiscalClosings.voided, false)));
      if (existing) throw new AccountingError(`El ejercicio ${year} ya está cerrado.`);
      const [later] = await tx.select().from(fiscalClosings).where(and(eq(fiscalClosings.companyId, u.companyId), gt(fiscalClosings.year, year), eq(fiscalClosings.voided, false)));
      if (later) throw new AccountingError(`Ya se cerró el ejercicio ${later.year}. Cierre los años en orden.`);
      const { lines, result } = await closingPlan(u.companyId, year, tx);
      if (lines.length === 0) throw new AccountingError(`No hay saldos de ingresos, costos o gastos en ${year}.`);
      const L = await requireLinks(tx, u.companyId, ["resultados_acumulados"]);

      const entry = await postEntry(tx, {
        companyId: u.companyId, userId: u.id, date: `${year}-12-31`, source: "CIERRE", sourceRef: String(year),
        concept: `Cierre del ejercicio ${year}`,
        lines: [
          ...lines.map((x) => (x.net.gt(0) ? { accountId: x.a.id, debit: x.net.toFixed(2) } : { accountId: x.a.id, credit: x.net.abs().toFixed(2) })),
          result.gt(0) ? { accountId: L.resultados_acumulados, credit: result.toFixed(2), memo: "Utilidad del ejercicio" }
            : { accountId: L.resultados_acumulados, debit: result.abs().toFixed(2), memo: "Pérdida del ejercicio" },
        ],
      });
      await tx.insert(fiscalClosings).values({ companyId: u.companyId, year, entryId: entry.id, result: result.toFixed(2), createdBy: u.id });

      for (let m = 1; m <= 12; m++) {
        await tx.insert(periods).values({ companyId: u.companyId, year, month: m, status: "cerrado", closedAt: new Date() })
          .onConflictDoUpdate({ target: [periods.companyId, periods.year, periods.month], set: { status: "cerrado", closedAt: new Date() } });
      }
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "CERRAR_EJERCICIO", entity: "fiscal_closings", entityId: String(year), detail: { result: result.toFixed(2), entry: entry.number } });
    });
  } catch (e) { if (e instanceof AccountingError) return fail(e.message); throw e; }
  revalidatePath("/cierre");
  redirect(`${back}&ok=${enc("Ejercicio cerrado: los 12 períodos quedaron cerrados y el resultado pasó a resultados acumulados.")}`);
}

export async function reopenYear(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("id"));
  const fail = (m: string): never => redirect(`/cierre?error=${enc(m)}`);
  if (u.role !== "admin") fail("Solo un administrador puede reabrir un ejercicio.");
  let year = 0;
  try {
    await db.transaction(async (tx) => {
      const [c] = await tx.select().from(fiscalClosings).where(and(eq(fiscalClosings.id, id), eq(fiscalClosings.companyId, u.companyId)));
      if (!c || c.voided) throw new AccountingError("El cierre no existe o ya fue anulado.");
      year = c.year;
      const [later] = await tx.select().from(fiscalClosings).where(and(eq(fiscalClosings.companyId, u.companyId), gt(fiscalClosings.year, c.year), eq(fiscalClosings.voided, false)));
      if (later) throw new AccountingError(`Primero reabra el ejercicio ${later.year}.`);
      // El reverso se contabiliza el 31/12, así que diciembre debe estar abierto.
      await tx.update(periods).set({ status: "abierto", closedAt: null }).where(and(eq(periods.companyId, u.companyId), eq(periods.year, c.year), eq(periods.month, 12)));
      await voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId: c.entryId, date: `${c.year}-12-31` });
      await tx.update(fiscalClosings).set({ voided: true }).where(eq(fiscalClosings.id, c.id));
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "REABRIR_EJERCICIO", entity: "fiscal_closings", entityId: String(c.year) });
    });
  } catch (e) { if (e instanceof AccountingError) return fail(e.message); throw e; }
  revalidatePath("/cierre");
  redirect(`/cierre?year=${year}&ok=${enc("Ejercicio reabierto. Solo diciembre quedó abierto: reabra en Períodos los meses que necesite corregir.")}`);
}
