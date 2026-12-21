import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { paymentAllocations, payments, taxDocuments, thirdParties } from "@/db/schema";
import { D } from "@/lib/money";

/** Documentos con saldo pendiente (facturas y notas de débito no anuladas). */
export async function openDocuments(companyId: string, kind: "compra" | "venta") {
  const docs = await db.select({ doc: taxDocuments, partyName: thirdParties.name, partyRif: thirdParties.rif })
    .from(taxDocuments).innerJoin(thirdParties, eq(thirdParties.id, taxDocuments.partyId))
    .where(and(eq(taxDocuments.companyId, companyId), eq(taxDocuments.kind, kind), eq(taxDocuments.voided, false),
      inArray(taxDocuments.docType, ["factura", "nota_debito"])));
  const paid = await db.select({ id: paymentAllocations.documentId, total: sql<string>`sum(${paymentAllocations.amount})` })
    .from(paymentAllocations).innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
    .where(and(eq(payments.companyId, companyId), eq(payments.voided, false))).groupBy(paymentAllocations.documentId);
  const paidBy = new Map(paid.map((p) => [p.id, D(p.total)]));
  return docs
    .map((r) => ({ ...r, saldo: D(r.doc.payable).minus(paidBy.get(r.doc.id) ?? 0) }))
    .filter((r) => r.saldo.gt(0))
    .sort((a, b) => a.doc.date.localeCompare(b.doc.date));
}
