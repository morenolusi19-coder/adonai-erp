import { redirect } from "next/navigation";
import { and, asc, desc, eq, inArray, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { accounts, inventoryMovements, taxDocuments, thirdParties } from "@/db/schema";
import InventoryForm from "@/components/InventoryForm";
import { resolveLinks } from "@/lib/accounting/links";
import { stockList } from "@/lib/inventory";
import { D, fmt, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function MovimientoInventario() {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/inventario");
  const [stock, links] = await Promise.all([stockList(u.companyId), db.transaction((tx) => resolveLinks(tx, u.companyId))]);
  const received = await db.select({ d: inventoryMovements.documentId }).from(inventoryMovements).where(and(eq(inventoryMovements.companyId, u.companyId), eq(inventoryMovements.kind, "entrada"), eq(inventoryMovements.voided, false)));
  const receivedIds = received.map((r) => r.d!).filter(Boolean);
  const docs = (kind: "compra" | "venta") => db.select({ d: taxDocuments, p: thirdParties.name }).from(taxDocuments).innerJoin(thirdParties, eq(thirdParties.id, taxDocuments.partyId))
    .where(and(eq(taxDocuments.companyId, u.companyId), eq(taxDocuments.kind, kind), eq(taxDocuments.voided, false), inArray(taxDocuments.docType, ["factura", "nota_debito"]),
      ...(kind === "compra" && links.inv_inventario ? [eq(taxDocuments.accountId, links.inv_inventario)] : []), ...(kind === "compra" && receivedIds.length ? [notInArray(taxDocuments.id, receivedIds)] : [])))
    .orderBy(desc(taxDocuments.date)).limit(200);
  const [pur, sal] = await Promise.all([links.inv_inventario ? docs("compra") : Promise.resolve([]), docs("venta")]);
  const accs = await db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts).where(and(eq(accounts.companyId, u.companyId), eq(accounts.postable, true), eq(accounts.active, true))).orderBy(asc(accounts.code));
  const capital = accs.find((a) => a.code === "3.1.01")?.id ?? "";
  return (
    <>
      <h1>Registrar movimiento de inventario</h1>
      <p className="lead">Entradas por compra, salidas, inventario inicial y ajustes. Se valora al costo promedio ponderado y se contabiliza automáticamente.</p>
      <InventoryForm defaultDate={today()} adjustAccountId={links.inv_ajustes ?? ""} capitalAccountId={capital} accounts={accs.filter((a) => a.id !== links.inv_inventario)}
        items={stock.filter((s) => s.item.active).map((s) => ({ id: s.item.id, code: s.item.code, name: s.item.name, unit: s.item.unit, qty: s.qty.toFixed(4), avg: s.avg.toFixed(4) }))}
        purchases={pur.map(({ d, p }) => ({ id: d.id, label: `${d.date} · ${d.number} · ${p}`, expected: D(d.baseGeneral).plus(d.baseReducida).plus(d.baseLujo).plus(d.exento).toFixed(2) }))}
        sales={sal.map(({ d, p }) => ({ id: d.id, label: `${d.date} · ${d.number} · ${p} · ${fmt(d.total)}`, expected: "0" }))} />
    </>
  );
}
