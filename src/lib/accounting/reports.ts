import { and, asc, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, journalEntries, journalLines, users } from "@/db/schema";
import { D } from "@/lib/money";
import type Decimal from "decimal.js";

type AccountType = "activo" | "pasivo" | "patrimonio" | "ingreso" | "costo" | "gasto";
export const DEBIT_NATURE: AccountType[] = ["activo", "costo", "gasto"];

/** Filtro SQL: deja fuera los asientos de cierre del ejercicio y los reversos que los anulan. */
export const notClosing = sql`(${journalEntries.source} <> 'CIERRE' and (${journalEntries.reversalOf} is null or ${journalEntries.reversalOf} not in (select id from journal_entries where source = 'CIERRE')))`;

/** Suma de debe y haber por cuenta en un rango de fechas (los reversos de anulaciones netean solos). */
export type Q = Pick<typeof db, "select" | "selectDistinctOn">;

export async function totalsByAccount(companyId: string, from: string, to: string, opts: { excludeClosing?: boolean } = {}, q: Q = db) {
  const rows = await q.select({
    accountId: journalLines.accountId,
    debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
    credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
  })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(eq(journalEntries.companyId, companyId), gte(journalEntries.date, from), lte(journalEntries.date, to), opts.excludeClosing ? notClosing : undefined))
    .groupBy(journalLines.accountId);
  return new Map(rows.map((r) => [r.accountId, { debit: D(r.debit), credit: D(r.credit) }]));
}

export async function trialBalance(companyId: string, from: string, to: string, opts: { excludeClosing?: boolean } = {}) {
  const [list, totals] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.companyId, companyId)).orderBy(asc(accounts.code)),
    totalsByAccount(companyId, from, to, opts),
  ]);
  return list
    .filter((a) => a.postable || totals.has(a.id))
    .map((a) => {
      const t = totals.get(a.id) ?? { debit: D(0), credit: D(0) };
      const net = t.debit.minus(t.credit);
      return { ...a, debit: t.debit, credit: t.credit, balanceDebit: net.gt(0) ? net : D(0), balanceCredit: net.lt(0) ? net.abs() : D(0) };
    })
    .filter((r) => !r.debit.isZero() || !r.credit.isZero());
}

export async function ledger(companyId: string, accountId: string, from: string, to: string) {
  const [acc] = await db.select().from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.companyId, companyId)));
  if (!acc) return null;
  const [open] = await db.select({
    debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
    credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
  }).from(journalLines).innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(eq(journalEntries.companyId, companyId), eq(journalLines.accountId, accountId), lt(journalEntries.date, from)));

  const moves = await db.select({
    id: journalEntries.id, date: journalEntries.date, number: journalEntries.number, concept: journalEntries.concept,
    memo: journalLines.memo, debit: journalLines.debit, credit: journalLines.credit,
  }).from(journalLines).innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(eq(journalEntries.companyId, companyId), eq(journalLines.accountId, accountId), gte(journalEntries.date, from), lte(journalEntries.date, to)))
    .orderBy(asc(journalEntries.date), asc(journalEntries.number));

  const sign = DEBIT_NATURE.includes(acc.type) ? 1 : -1;
  const opening = D(open.debit).minus(D(open.credit)).times(sign);
  let running: Decimal = opening;
  const rows = moves.map((m) => {
    running = running.plus(D(m.debit).minus(D(m.credit)).times(sign));
    return { ...m, balance: running };
  });
  return { account: acc, opening, rows, closing: running };
}

export async function dashboardKpis(companyId: string, today: string) {
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const [all, ytd] = await Promise.all([totalsByAccount(companyId, "1900-01-01", today), totalsByAccount(companyId, yearStart, today, { excludeClosing: true })]);
  const list = await db.select().from(accounts).where(eq(accounts.companyId, companyId));
  const sum = (m: typeof all, type: AccountType) =>
    list.filter((a) => a.type === type).reduce((acc, a) => {
      const t = m.get(a.id);
      if (!t) return acc;
      return acc.plus(DEBIT_NATURE.includes(type) ? t.debit.minus(t.credit) : t.credit.minus(t.debit));
    }, D(0));

  const activo = sum(all, "activo"), pasivo = sum(all, "pasivo"), patrimonio = sum(all, "patrimonio");
  // Resultado acumulado de toda la historia (para que la ecuación contable cuadre siempre).
  const resultado = sum(all, "ingreso").minus(sum(all, "costo")).minus(sum(all, "gasto"));
  const ingresos = sum(ytd, "ingreso"), costos = sum(ytd, "costo"), gastos = sum(ytd, "gasto");

  const recientes = await db.select({
    id: journalEntries.id, number: journalEntries.number, date: journalEntries.date, concept: journalEntries.concept,
    source: journalEntries.source, status: journalEntries.status, createdAt: journalEntries.createdAt, by: users.name,
    total: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
  }).from(journalEntries)
    .leftJoin(journalLines, eq(journalLines.entryId, journalEntries.id))
    .leftJoin(users, eq(users.id, journalEntries.createdBy))
    .where(eq(journalEntries.companyId, companyId))
    .groupBy(journalEntries.id, users.name)
    .orderBy(desc(journalEntries.createdAt)).limit(8);

  return {
    asOf: new Date().toISOString(),
    activo: activo.toFixed(2), pasivo: pasivo.toFixed(2), patrimonio: patrimonio.toFixed(2),
    resultado: resultado.toFixed(2),
    ingresosAnio: ingresos.toFixed(2), costosAnio: costos.toFixed(2), gastosAnio: gastos.toFixed(2),
    resultadoAnio: ingresos.minus(costos).minus(gastos).toFixed(2),
    cuadra: activo.equals(pasivo.plus(patrimonio).plus(resultado)),
    recientes: recientes.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), total: D(r.total).toFixed(2) })),
  };
}
