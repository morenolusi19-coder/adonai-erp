import { and, eq, sql } from "drizzle-orm";
import Decimal from "decimal.js";
import { db } from "@/db";
import { depreciationLines, depreciationRuns, fixedAssets } from "@/db/schema";
import { D } from "@/lib/money";
import type { Q } from "@/lib/accounting/reports";

export type Asset = typeof fixedAssets.$inferSelect;

/** Depreciación acumulada por activo (solo corridas no anuladas). */
export async function accumulatedByAsset(companyId: string, q: Q = db) {
  const rows = await q.select({ id: depreciationLines.assetId, total: sql<string>`sum(${depreciationLines.amount})`, n: sql<number>`count(*)::int` })
    .from(depreciationLines).innerJoin(depreciationRuns, eq(depreciationRuns.id, depreciationLines.runId))
    .where(and(eq(depreciationRuns.companyId, companyId), eq(depreciationRuns.voided, false))).groupBy(depreciationLines.assetId);
  return new Map(rows.map((r) => [r.id, { accumulated: D(r.total), months: r.n }]));
}

/**
 * Cuota de un mes (línea recta): (costo − valor residual) / vida útil, redondeada a 2 decimales.
 * El último mes absorbe el redondeo para que nunca se deprecie más de la base depreciable.
 */
export function monthlyAmount(a: Pick<Asset, "cost" | "residual" | "lifeMonths">, accumulated: Decimal, monthsDone: number) {
  const base = D(a.cost).minus(a.residual);
  const remaining = base.minus(accumulated);
  if (remaining.lte(0)) return D(0);
  if (monthsDone + 1 >= a.lifeMonths) return remaining;
  return Decimal.min(base.div(a.lifeMonths).toDecimalPlaces(2, Decimal.ROUND_HALF_UP), remaining);
}

export async function depreciationPlan(companyId: string, year: number, month: number, q: Q = db) {
  const assets = await q.select().from(fixedAssets).where(and(eq(fixedAssets.companyId, companyId), eq(fixedAssets.disposed, false)));
  const acc = await accumulatedByAsset(companyId, q);
  const key = year * 12 + (month - 1);
  return assets
    .filter((a) => Number(a.startDate.slice(0, 4)) * 12 + (Number(a.startDate.slice(5, 7)) - 1) <= key)
    .map((a) => {
      const x = acc.get(a.id) ?? { accumulated: D(0), months: 0 };
      return { asset: a, accumulated: x.accumulated, amount: monthlyAmount(a, x.accumulated, x.months) };
    })
    .filter((p) => p.amount.gt(0))
    .sort((p, q) => p.asset.code.localeCompare(q.asset.code, undefined, { numeric: true }));
}
