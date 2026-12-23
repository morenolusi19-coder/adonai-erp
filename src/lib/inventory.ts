import Decimal from "decimal.js";
import { and, asc, desc, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { inventoryItems, inventoryMovements } from "@/db/schema";
import { D } from "@/lib/money";
import type { Q } from "@/lib/accounting/reports";

export type MovementKind = "inicial" | "entrada" | "salida" | "ajuste_entrada" | "ajuste_salida";
export const KIND_LABEL: Record<MovementKind, string> = { inicial: "Inventario inicial", entrada: "Entrada por compra", salida: "Salida", ajuste_entrada: "Ajuste (sobrante)", ajuste_salida: "Ajuste (merma)" };
export const isInflow = (k: MovementKind) => k === "inicial" || k === "entrada" || k === "ajuste_entrada";

export class InventoryError extends Error {}
const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const r4 = (d: Decimal) => d.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

export type Balance = { qty: Decimal; value: Decimal };

/**
 * Costo promedio ponderado móvil.
 * - Entrada: suma cantidad y valor; el costo promedio es valor / cantidad.
 * - Salida: sale al costo promedio vigente; si se retira todo el saldo, sale exactamente el valor restante (sin residuos por redondeo).
 */
export function applyMovement(kind: MovementKind, bal: Balance, quantity: Decimal, unitCost?: Decimal) {
  if (!quantity.gt(0) || quantity.decimalPlaces() > 4) throw new InventoryError("La cantidad debe ser mayor que cero (máximo 4 decimales).");
  if (isInflow(kind)) {
    if (!unitCost || unitCost.isNaN() || unitCost.isNegative()) throw new InventoryError("Indique el costo unitario.");
    const total = r2(quantity.times(unitCost));
    return { unitCost: r4(unitCost), total, newQty: bal.qty.plus(quantity), newValue: bal.value.plus(total) };
  }
  if (quantity.gt(bal.qty)) throw new InventoryError(`Existencia insuficiente: hay ${bal.qty.toFixed(4)} y se pide ${quantity.toFixed(4)}.`);
  const total = quantity.equals(bal.qty) ? bal.value : r2(quantity.times(bal.value).div(bal.qty));
  return { unitCost: r4(total.div(quantity)), total, newQty: bal.qty.minus(quantity), newValue: bal.value.minus(total) };
}

/** Saldo vigente de un artículo: el del último movimiento no anulado. */
export async function itemBalance(q: Q, itemId: string) {
  const [m] = await q.select({ qty: inventoryMovements.balanceQty, value: inventoryMovements.balanceValue, date: inventoryMovements.date, id: inventoryMovements.id, seq: inventoryMovements.seq })
    .from(inventoryMovements).where(and(eq(inventoryMovements.itemId, itemId), eq(inventoryMovements.voided, false))).orderBy(desc(inventoryMovements.seq)).limit(1);
  return m ? { qty: D(m.qty), value: D(m.value), lastDate: m.date, lastId: m.id } : { qty: D(0), value: D(0), lastDate: null as string | null, lastId: null as string | null };
}

export async function stockList(companyId: string, q: Q = db) {
  const items = await q.select().from(inventoryItems).where(eq(inventoryItems.companyId, companyId)).orderBy(asc(inventoryItems.code));
  const last = await q.selectDistinctOn([inventoryMovements.itemId], { itemId: inventoryMovements.itemId, qty: inventoryMovements.balanceQty, value: inventoryMovements.balanceValue })
    .from(inventoryMovements).where(and(eq(inventoryMovements.companyId, companyId), eq(inventoryMovements.voided, false))).orderBy(inventoryMovements.itemId, desc(inventoryMovements.seq));
  const by = new Map(last.map((l) => [l.itemId, l]));
  return items.map((it) => {
    const l = by.get(it.id), qty = D(l?.qty), value = D(l?.value);
    return { item: it, qty, value, avg: qty.gt(0) ? r4(value.div(qty)) : D(0), low: qty.lte(it.minStock) && D(it.minStock).gt(0) };
  });
}

export async function kardex(companyId: string, itemId: string, from: string, to: string, q: Q = db) {
  const [opening] = await q.select({ qty: inventoryMovements.balanceQty, value: inventoryMovements.balanceValue }).from(inventoryMovements)
    .where(and(eq(inventoryMovements.companyId, companyId), eq(inventoryMovements.itemId, itemId), eq(inventoryMovements.voided, false), lt(inventoryMovements.date, from))).orderBy(desc(inventoryMovements.seq)).limit(1);
  const rows = await q.select().from(inventoryMovements)
    .where(and(eq(inventoryMovements.companyId, companyId), eq(inventoryMovements.itemId, itemId), eq(inventoryMovements.voided, false), sql`${inventoryMovements.date} >= ${from}`, sql`${inventoryMovements.date} <= ${to}`)).orderBy(asc(inventoryMovements.seq));
  return { opening: { qty: D(opening?.qty), value: D(opening?.value) }, rows };
}
