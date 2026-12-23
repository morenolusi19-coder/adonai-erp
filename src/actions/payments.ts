"use server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import Decimal from "decimal.js";
import { db } from "@/db";
import { bankAccounts, fiscalParams, journalEntries, openItemCompensations, paymentAllocations, payments, taxDocuments, thirdParties } from "@/db/schema";
import { AccountingError, audit, postEntry, voidEntry, type LineInput } from "@/lib/accounting/engine";
import { requireLinks } from "@/lib/accounting/links";
import { nextSequence } from "@/lib/accounting/sequence";
import { D, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

const money2 = z.string().refine((v) => { const d = D(v || 0); return !d.isNaN() && d.gt(0) && d.decimalPlaces() <= 2; }, "Monto no válido.");
const schema = z.object({
  kind: z.enum(["pago", "cobro"]), date: z.string(), partyId: z.string().uuid(), bankAccountId: z.string().uuid("Elija la cuenta bancaria."),
  method: z.enum(["transferencia", "cheque", "efectivo", "divisas", "otro"]), reference: z.string().trim().max(60), concept: z.string().trim().max(200),
  allocations: z.array(z.object({ documentId: z.string().uuid(), amount: money2 })).min(1, "Aplique el monto al menos a un documento.").max(200),
});

type Result = { ok: true } | { ok: false; error: string };

export async function registerPayment(raw: unknown): Promise<Result> {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) return { ok: false, error: "Su rol no permite registrar pagos o cobros." };
  const p = schema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const d = p.data;
  const docKind = d.kind === "pago" ? "compra" : "venta";
  try {
    await db.transaction(async (tx) => {
      const [bank] = await tx.select().from(bankAccounts).where(and(eq(bankAccounts.id, d.bankAccountId), eq(bankAccounts.companyId, u.companyId)));
      if (!bank || !bank.active) throw new AccountingError("La cuenta bancaria no existe o está inactiva.");
      const [party] = await tx.select().from(thirdParties).where(and(eq(thirdParties.id, d.partyId), eq(thirdParties.companyId, u.companyId)));
      if (!party) throw new AccountingError("El tercero no existe.");

      const ids = d.allocations.map((a) => a.documentId);
      if (new Set(ids).size !== ids.length) throw new AccountingError("Un documento aparece repetido.");
      // Bloqueo de filas: dos pagos simultáneos no pueden sobre-aplicar el mismo documento.
      const docs = await tx.select().from(taxDocuments).where(and(eq(taxDocuments.companyId, u.companyId), inArray(taxDocuments.id, ids))).for("update");
      if (docs.length !== ids.length) throw new AccountingError("Uno de los documentos no existe.");
      const paid = await tx.select({ id: paymentAllocations.documentId, total: sql<string>`sum(${paymentAllocations.amount})` })
        .from(paymentAllocations).innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
        .where(and(eq(payments.companyId, u.companyId), inArray(paymentAllocations.documentId, ids), eq(payments.voided, false))).groupBy(paymentAllocations.documentId);
      const paidBy = new Map(paid.map((r) => [r.id, D(r.total)]));
      const compensated = await tx.select({ id: openItemCompensations.debitDocumentId, total: sql<string>`sum(${openItemCompensations.amount})` })
        .from(openItemCompensations)
        .where(and(eq(openItemCompensations.companyId, u.companyId), eq(openItemCompensations.voided, false), inArray(openItemCompensations.debitDocumentId, ids)))
        .groupBy(openItemCompensations.debitDocumentId);
      const compensatedBy = new Map(compensated.map((r) => [r.id, D(r.total)]));

      let total = new Decimal(0);
      for (const a of d.allocations) {
        const doc = docs.find((x) => x.id === a.documentId)!;
        if (doc.kind !== docKind || doc.partyId !== d.partyId) throw new AccountingError(`El documento ${doc.number} no corresponde a ${party.name}.`);
        if (doc.voided || doc.docType === "nota_credito") throw new AccountingError(`El documento ${doc.number} no admite pagos.`);
        const saldo = D(doc.payable).minus(paidBy.get(doc.id) ?? 0).minus(compensatedBy.get(doc.id) ?? 0);
        if (D(a.amount).gt(saldo)) throw new AccountingError(`El documento ${doc.number} solo tiene saldo de ${saldo.toFixed(2)}.`);
        total = total.plus(a.amount);
      }

      const [fp] = await tx.select().from(fiscalParams).where(eq(fiscalParams.companyId, u.companyId));
      const igtf = d.kind === "pago" && d.method === "divisas" ? total.times(fp?.igtf ?? 3).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : D(0);

      const L = await requireLinks(tx, u.companyId, d.kind === "pago" ? ["cxp", ...(igtf.gt(0) ? (["gasto_igtf"] as const) : [])] : ["cxc"]);
      const year = d.date.slice(0, 4), prefix = d.kind === "pago" ? "PG" : "CB";
      const number = `${prefix}-${year}-${String(await nextSequence(tx, u.companyId, `${prefix}-${year}`)).padStart(6, "0")}`;
      const memo = d.reference || number;
      const lines: LineInput[] = d.kind === "pago"
        ? [{ accountId: L.cxp, debit: total.toFixed(2), memo }, ...(igtf.gt(0) ? [{ accountId: L.gasto_igtf, debit: igtf.toFixed(2), memo: "IGTF pago en divisas" }] : []),
          { accountId: bank.accountId, credit: total.plus(igtf).toFixed(2), memo }]
        : [{ accountId: bank.accountId, debit: total.toFixed(2), memo }, { accountId: L.cxc, credit: total.toFixed(2), memo }];

      const entry = await postEntry(tx, {
        companyId: u.companyId, userId: u.id, date: d.date, source: "TES", sourceRef: number,
        concept: `${d.kind === "pago" ? "Pago a" : "Cobro de"} ${party.name}${d.reference ? ` (ref. ${d.reference})` : ""}`, lines,
      });
      const [pay] = await tx.insert(payments).values({
        companyId: u.companyId, kind: d.kind, number, date: d.date, partyId: d.partyId, bankAccountId: bank.id, method: d.method,
        reference: d.reference, concept: d.concept, amount: total.toFixed(2), igtf: igtf.toFixed(2), entryId: entry.id, createdBy: u.id,
      }).returning({ id: payments.id });
      await tx.insert(paymentAllocations).values(d.allocations.map((a) => ({ paymentId: pay.id, documentId: a.documentId, amount: D(a.amount).toFixed(2) })));
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "REGISTRAR", entity: "payments", entityId: pay.id, detail: { number, total: total.toFixed(2), entry: entry.number } });
    });
  } catch (e) {
    if (e instanceof AccountingError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/pagos"); revalidatePath("/bancos"); revalidatePath("/diario");
  return { ok: true };
}

export async function voidPayment(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("id"));
  let error: string | null = null;
  if (!WRITERS.includes(u.role)) error = "Su rol no permite anular pagos o cobros.";
  else {
    try {
      await db.transaction(async (tx) => {
        const [pay] = await tx.select().from(payments).where(and(eq(payments.id, id), eq(payments.companyId, u.companyId)));
        if (!pay) throw new AccountingError("El registro no existe.");
        if (pay.voided) throw new AccountingError("Ya está anulado.");
        if (!pay.entryId) throw new AccountingError("No tiene asiento asociado.");
        const [orig] = await tx.select({ status: journalEntries.status }).from(journalEntries).where(eq(journalEntries.id, pay.entryId));
        if (orig?.status !== "anulado") await voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId: pay.entryId, date: today() });
        await tx.update(payments).set({ voided: true }).where(eq(payments.id, pay.id));
        await audit(tx, { companyId: u.companyId, userId: u.id, action: "ANULAR", entity: "payments", entityId: pay.id, detail: { number: pay.number } });
      });
    } catch (e) { if (e instanceof AccountingError) error = e.message; else throw e; }
  }
  revalidatePath("/pagos");
  redirect(error ? `/pagos?error=${encodeURIComponent(error)}` : `/pagos?ok=${encodeURIComponent("Anulado con su asiento de reverso; los documentos vuelven a quedar pendientes.")}`);
}
