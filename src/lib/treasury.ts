import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { openItemCompensations, paymentAllocations, payments, taxDocuments, thirdParties } from "@/db/schema";
import { D } from "@/lib/money";

/** Facturas y notas de debito con saldo pendiente, despues de pagos y compensaciones. */
export async function openDocuments(companyId: string, kind: "compra" | "venta") {
  const docs = await db.select({ doc: taxDocuments, partyName: thirdParties.name, partyRif: thirdParties.rif })
    .from(taxDocuments).innerJoin(thirdParties, eq(thirdParties.id, taxDocuments.partyId))
    .where(and(eq(taxDocuments.companyId, companyId), eq(taxDocuments.kind, kind), eq(taxDocuments.voided, false),
      inArray(taxDocuments.docType, ["factura", "nota_debito"])));
  const ids = docs.map((r) => r.doc.id);
  if (!ids.length) return [];

  const [paid, compensated] = await Promise.all([
    db.select({ id: paymentAllocations.documentId, total: sql<string>`sum(${paymentAllocations.amount})` })
      .from(paymentAllocations).innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
      .where(and(eq(payments.companyId, companyId), eq(payments.voided, false), inArray(paymentAllocations.documentId, ids)))
      .groupBy(paymentAllocations.documentId),
    db.select({ id: openItemCompensations.debitDocumentId, total: sql<string>`sum(${openItemCompensations.amount})` })
      .from(openItemCompensations)
      .where(and(eq(openItemCompensations.companyId, companyId), eq(openItemCompensations.voided, false), inArray(openItemCompensations.debitDocumentId, ids)))
      .groupBy(openItemCompensations.debitDocumentId),
  ]);
  const paidBy = new Map(paid.map((p) => [p.id, D(p.total)]));
  const compensatedBy = new Map(compensated.map((p) => [p.id, D(p.total)]));
  return docs
    .map((r) => ({ ...r, saldo: D(r.doc.payable).minus(paidBy.get(r.doc.id) ?? 0).minus(compensatedBy.get(r.doc.id) ?? 0) }))
    .filter((r) => r.saldo.gt(0))
    .sort((a, b) => a.doc.date.localeCompare(b.doc.date));
}

/** Notas de credito con saldo acreedor disponible para compensar. */
export async function openCreditNotes(companyId: string, kind: "compra" | "venta") {
  const docs = await db.select({ doc: taxDocuments, partyName: thirdParties.name, partyRif: thirdParties.rif })
    .from(taxDocuments).innerJoin(thirdParties, eq(thirdParties.id, taxDocuments.partyId))
    .where(and(eq(taxDocuments.companyId, companyId), eq(taxDocuments.kind, kind), eq(taxDocuments.docType, "nota_credito"), eq(taxDocuments.voided, false)));
  const ids = docs.map((r) => r.doc.id);
  if (!ids.length) return [];
  const used = await db.select({ id: openItemCompensations.creditDocumentId, total: sql<string>`sum(${openItemCompensations.amount})` })
    .from(openItemCompensations)
    .where(and(eq(openItemCompensations.companyId, companyId), eq(openItemCompensations.voided, false), inArray(openItemCompensations.creditDocumentId, ids)))
    .groupBy(openItemCompensations.creditDocumentId);
  const usedBy = new Map(used.map((r) => [r.id, D(r.total)]));
  return docs
    .map((r) => ({ ...r, saldo: D(r.doc.payable).minus(usedBy.get(r.doc.id) ?? 0) }))
    .filter((r) => r.saldo.gt(0))
    .sort((a, b) => a.doc.date.localeCompare(b.doc.date));
}
