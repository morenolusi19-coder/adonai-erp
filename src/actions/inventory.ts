"use server";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { accounts, inventoryItems, inventoryMovements, journalEntries, taxDocuments } from "@/db/schema";
import { AccountingError, audit, postEntry, voidEntry, type LineInput } from "@/lib/accounting/engine";
import { requireLinks } from "@/lib/accounting/links";
import { nextSequence } from "@/lib/accounting/sequence";
import { applyMovement, InventoryError, isInflow, itemBalance, type MovementKind } from "@/lib/inventory";
import { D, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

const enc = encodeURIComponent;
const num = z.string().transform((v) => v.replace(",", ".")).refine((v) => { const d = D(v || 0); return !d.isNaN() && !d.isNegative(); }, "Cantidad o costo no válido.");

export async function createItem(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/inventario?error=${enc(m)}`);
  if (!WRITERS.includes(u.role) && u.role !== "operador") fail("Su rol no permite crear artículos.");
  const p = z.object({ code: z.string().trim().min(1, "Indique el código.").max(30), name: z.string().trim().min(2, "Indique el nombre.").max(160), unit: z.string().trim().min(1).max(12), minStock: num.default("0") }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const [dup] = await db.select({ id: inventoryItems.id }).from(inventoryItems).where(and(eq(inventoryItems.companyId, u.companyId), eq(inventoryItems.code, p.data.code)));
  if (dup) return fail(`Ya existe el código ${p.data.code}.`);
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(inventoryItems).values({ ...p.data, minStock: D(p.data.minStock).toFixed(4), companyId: u.companyId }).returning({ id: inventoryItems.id });
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "CREAR", entity: "inventory_items", entityId: row.id, detail: { code: p.data.code } });
  });
  revalidatePath("/inventario");
  redirect("/inventario?ok=" + enc("Artículo creado."));
}

const payload = z.object({
  kind: z.enum(["inicial", "entrada", "salida", "ajuste_entrada", "ajuste_salida"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida."),
  documentId: z.string().uuid().optional().or(z.literal("")),
  counterAccountId: z.string().uuid().optional().or(z.literal("")),
  concept: z.string().trim().max(200).default(""),
  lines: z.array(z.object({ itemId: z.string().uuid("Elija el artículo."), quantity: num, unitCost: num.optional().or(z.literal("")) })).min(1, "Agregue al menos un artículo.").max(300),
});

/**
 * Registra un movimiento de inventario (una o varias líneas) y su asiento cuando corresponde:
 * - Entrada por compra: se vincula a la factura de compra (que ya cargó el inventario) y su valor debe coincidir con ella; no genera asiento.
 * - Salida por venta: Dr costo de mercancía vendida / Cr inventarios al costo promedio.
 * - Inventario inicial, salidas sin venta y ajustes: Dr / Cr inventarios contra la cuenta indicada.
 */
export async function registerInventoryMovement(raw: unknown): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) return { ok: false, error: "Su rol no permite registrar movimientos de inventario." };
  const p = payload.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const d = p.data, kind = d.kind as MovementKind;
  try {
    const number = await db.transaction(async (tx) => {
      const ids = d.lines.map((l) => l.itemId);
      if (new Set(ids).size !== ids.length) throw new InventoryError("Un artículo aparece repetido en el movimiento.");
      // Bloqueo de los artículos: dos movimientos simultáneos no pueden romper la cadena de costos.
      const items = await tx.select().from(inventoryItems).where(and(eq(inventoryItems.companyId, u.companyId), inArray(inventoryItems.id, ids))).for("update");
      if (items.length !== ids.length) throw new InventoryError("Uno de los artículos no existe.");
      if (items.some((i) => !i.active)) throw new InventoryError("Hay un artículo inactivo en el movimiento.");

      const L = await requireLinks(tx, u.companyId, ["inv_inventario", ...(kind === "salida" && d.documentId ? (["inv_costo_ventas"] as const) : []), ...(kind.startsWith("ajuste") ? (["inv_ajustes"] as const) : [])]);
      let counterId = d.counterAccountId || "";
      let doc: typeof taxDocuments.$inferSelect | undefined;

      if (kind === "entrada") {
        if (!d.documentId) throw new InventoryError("La entrada debe vincularse a una factura de compra.");
        [doc] = await tx.select().from(taxDocuments).where(and(eq(taxDocuments.id, d.documentId), eq(taxDocuments.companyId, u.companyId))).for("update");
        if (!doc || doc.kind !== "compra" || doc.voided || doc.docType === "nota_credito") throw new InventoryError("La factura de compra no es válida.");
        if (doc.accountId !== L.inv_inventario) throw new InventoryError("Esa factura no se registró contra la cuenta de inventarios; regístrela así para poder recibirla.");
        const [already] = await tx.select({ n: inventoryMovements.number }).from(inventoryMovements).where(and(eq(inventoryMovements.documentId, doc.id), eq(inventoryMovements.kind, "entrada"), eq(inventoryMovements.voided, false))).limit(1);
        if (already) throw new InventoryError(`Esa factura ya tiene la entrada ${already.n}.`);
      } else if (kind === "salida" && d.documentId) {
        [doc] = await tx.select().from(taxDocuments).where(and(eq(taxDocuments.id, d.documentId), eq(taxDocuments.companyId, u.companyId)));
        if (!doc || doc.kind !== "venta" || doc.voided) throw new InventoryError("La factura de venta no es válida.");
        counterId = L.inv_costo_ventas;
      } else if (kind.startsWith("ajuste")) {
        counterId = counterId || L.inv_ajustes;
      } else if (!counterId) {
        throw new InventoryError(kind === "inicial" ? "Elija la cuenta contra la que se registra el inventario inicial (por ejemplo, capital)." : "Elija la cuenta de gasto o costo de la salida.");
      }
      if (counterId) {
        const [acc] = await tx.select().from(accounts).where(and(eq(accounts.id, counterId), eq(accounts.companyId, u.companyId)));
        if (!acc || !acc.postable || !acc.active) throw new InventoryError("La cuenta de contrapartida no es válida.");
        if (counterId === L.inv_inventario) throw new InventoryError("La contrapartida no puede ser la propia cuenta de inventarios.");
      }

      const groupId = randomUUID();
      const year = d.date.slice(0, 4);
      const num = `MV-${year}-${String(await nextSequence(tx, u.companyId, `MV-${year}`)).padStart(6, "0")}`;
      const rows: (typeof inventoryMovements.$inferInsert)[] = [];
      let totalValue = D(0);
      for (const l of d.lines) {
        const item = items.find((i) => i.id === l.itemId)!;
        const bal = await itemBalance(tx, item.id);
        if (bal.lastDate && d.date < bal.lastDate) throw new InventoryError(`${item.name}: ya tiene movimientos con fecha ${bal.lastDate}; no se pueden registrar con fecha anterior.`);
        const cost = l.unitCost === "" || l.unitCost === undefined ? undefined : D(l.unitCost);
        const unitCost = cost ?? (kind === "ajuste_entrada" && bal.qty.gt(0) ? bal.value.div(bal.qty) : undefined);
        const r = applyMovement(kind, { qty: bal.qty, value: bal.value }, D(l.quantity), unitCost);
        totalValue = totalValue.plus(r.total);
        rows.push({ companyId: u.companyId, itemId: item.id, groupId, number: num, date: d.date, kind, quantity: D(l.quantity).toFixed(4), unitCost: r.unitCost.toFixed(4), total: r.total.toFixed(2),
          balanceQty: r.newQty.toFixed(4), balanceValue: r.newValue.toFixed(2), documentId: doc?.id ?? null, concept: d.concept, createdBy: u.id });
      }

      if (kind === "entrada" && doc) {
        const expected = D(doc.baseGeneral).plus(doc.baseReducida).plus(doc.baseLujo).plus(doc.exento);
        if (totalValue.minus(expected).abs().gt(0.01)) throw new InventoryError(`El valor recibido (${totalValue.toFixed(2)}) debe coincidir con la base de la factura (${expected.toFixed(2)}).`);
      }
      let entryId: string | null = null;
      if (kind !== "entrada") {
        const inflow = isInflow(kind);
        const lines: LineInput[] = [
          { accountId: L.inv_inventario, [inflow ? "debit" : "credit"]: totalValue.toFixed(2), memo: num },
          { accountId: counterId, [inflow ? "credit" : "debit"]: totalValue.toFixed(2), memo: d.concept || num },
        ];
        const entry = await postEntry(tx, { companyId: u.companyId, userId: u.id, date: d.date, source: "INV", sourceRef: num, concept: `Inventario ${num}${d.concept ? `: ${d.concept}` : ""}`, lines });
        entryId = entry.id;
      }
      await tx.insert(inventoryMovements).values(rows.map((r) => ({ ...r, entryId })));
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "MOVIMIENTO_INVENTARIO", entity: "inventory_movements", entityId: groupId, detail: { number: num, kind, valor: totalValue.toFixed(2), lineas: rows.length } });
      return num;
    });
    revalidatePath("/inventario"); revalidatePath("/diario");
    return { ok: true, number };
  } catch (e) {
    if (e instanceof InventoryError || e instanceof AccountingError) return { ok: false, error: e.message };
    throw e;
  }
}

/** Solo se anula el movimiento más reciente de cada artículo: así la cadena de costos nunca queda inconsistente. */
export async function voidInventoryMovement(fd: FormData) {
  const u = await requireUser();
  const groupId = String(fd.get("groupId"));
  let error: string | null = null;
  if (!WRITERS.includes(u.role)) error = "Su rol no permite anular movimientos.";
  else {
    try {
      await db.transaction(async (tx) => {
        const moves = await tx.select().from(inventoryMovements).where(and(eq(inventoryMovements.groupId, groupId), eq(inventoryMovements.companyId, u.companyId), eq(inventoryMovements.voided, false)));
        if (moves.length === 0) throw new InventoryError("El movimiento no existe o ya está anulado.");
        await tx.select({ id: inventoryItems.id }).from(inventoryItems).where(inArray(inventoryItems.id, moves.map((m) => m.itemId))).for("update");
        for (const m of moves) {
          const bal = await itemBalance(tx, m.itemId);
          if (bal.lastId !== m.id) throw new InventoryError(`El artículo tiene movimientos posteriores a ${m.number}. Anule primero los más recientes.`);
        }
        const entryId = moves[0].entryId;
        if (entryId) {
          const [orig] = await tx.select({ status: journalEntries.status }).from(journalEntries).where(eq(journalEntries.id, entryId));
          if (orig?.status !== "anulado") await voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId, date: today() });
        }
        await tx.update(inventoryMovements).set({ voided: true }).where(eq(inventoryMovements.groupId, groupId));
        await audit(tx, { companyId: u.companyId, userId: u.id, action: "ANULAR", entity: "inventory_movements", entityId: groupId, detail: { number: moves[0].number } });
      });
    } catch (e) { if (e instanceof InventoryError || e instanceof AccountingError) error = e.message; else throw e; }
  }
  revalidatePath("/inventario");
  redirect(error ? `/inventario?error=${enc(error)}` : `/inventario?ok=${enc("Movimiento anulado con su asiento de reverso.")}`);
}
