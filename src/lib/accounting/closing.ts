import { eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts } from "@/db/schema";
import { D } from "@/lib/money";
import { totalsByAccount } from "./reports";

/** Saldos de ingresos, costos y gastos del año (sin contar cierres) que el asiento de cierre debe dejar en cero. */
export async function closingPlan(companyId: string, year: number) {
  const [list, totals] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.companyId, companyId)),
    totalsByAccount(companyId, `${year}-01-01`, `${year}-12-31`, { excludeClosing: true }),
  ]);
  const lines = list
    .filter((a) => a.postable && ["ingreso", "costo", "gasto"].includes(a.type))
    .map((a) => { const t = totals.get(a.id); return { a, net: t ? t.credit.minus(t.debit) : D(0) }; })   // crédito − débito
    .filter((x) => !x.net.isZero())
    .sort((x, y) => x.a.code.localeCompare(y.a.code, undefined, { numeric: true }));
  const result = lines.reduce((s, x) => s.plus(x.net), D(0)); // + utilidad, − pérdida
  return { lines, result };
}
