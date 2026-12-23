"use server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { journalEntries, openItemCompensations, paymentAllocations, payments, taxDocuments, thirdParties } from "@/db/schema";
import { AccountingError, audit, postEntry, voidEntry } from "@/lib/accounting/engine";
import { requireLinks } from "@/lib/accounting/links";
import { nextSequence } from "@/lib/accounting/sequence";
import { D, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

const payload = z.object({
  kind: z.enum(["compra", "venta"]),
  date: z.string().refine((v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const parsed = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
  }, "Fecha no valida."),
  creditDocumentId: z.string().uuid(),
  debitDocumentId: z.string().uuid(),
  amount: z.string().refine((v) => {
    try {
      const d = D(v.replace(",", "."));
      return d.isFinite() && !d.isNaN() && d.gt(0) && d.decimalPlaces() <= 2;
    } catch { return false; }
  }, "Monto no valido (mayor que cero y maximo 2 decimales)."),
});

type Result = { ok: true; number: string } | { ok: false; error: string };

/** Aplica una nota de credito a una factura/nota de debito del mismo tercero. */
export async function compensateOpenItems(raw: unknown): Promise<Result> {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) return { ok: false, error: "Su rol no permite compensar partidas abiertas." };
  const parsed = payload.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.creditDocumentId === d.debitDocumentId) return { ok: false, error: "Seleccione dos documentos distintos." };

  try {
    let number = "";
    await db.transaction(async (tx) => {
      // El bloqueo de ambas partidas evita que dos usuarios consuman el mismo saldo simultaneamente.
      const ids = [d.creditDocumentId, d.debitDocumentId];
      const docs = await tx.select().from(taxDocuments)
        .where(and(eq(taxDocuments.companyId, u.companyId), inArray(taxDocuments.id, ids))).for("update");
      if (docs.length !== 2) throw new AccountingError("Uno de los documentos no existe en esta empresa.");
      const credit = docs.find((x) => x.id === d.creditDocumentId)!;
      const debit = docs.find((x) => x.id === d.debitDocumentId)!;
      const [party] = await tx.select().from(thirdParties)
        .where(and(eq(thirdParties.id, credit.partyId), eq(thirdParties.companyId, u.companyId)));

      if (!party || debit.partyId !== credit.partyId) throw new AccountingError("Los documentos deben pertenecer al mismo tercero.");
      if (credit.kind !== d.kind || debit.kind !== d.kind) throw new AccountingError("Los documentos no corresponden al tipo de operacion seleccionado.");
      if (credit.docType !== "nota_credito") throw new AccountingError("El documento de credito debe ser una nota de credito.");
      if (debit.docType !== "factura" && debit.docType !== "nota_debito") throw new AccountingError("La partida de destino debe ser una factura o nota de debito.");
      if (credit.voided || debit.voided) throw new AccountingError("No se pueden compensar documentos anulados.");
      if (d.date < credit.date || d.date < debit.date) throw new AccountingError("La fecha de compensacion no puede ser anterior a los documentos aplicados.");
      if (D(credit.payable).lte(0) || D(debit.payable).lte(0)) throw new AccountingError("Los documentos no tienen un importe compensable.");

      const [paid] = await tx.select({ total: sql<string>`coalesce(sum(${paymentAllocations.amount}), 0)` })
        .from(paymentAllocations).innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
        .where(and(eq(payments.companyId, u.companyId), eq(payments.voided, false), eq(paymentAllocations.documentId, debit.id)));
      const [creditUsed] = await tx.select({ total: sql<string>`coalesce(sum(${openItemCompensations.amount}), 0)` })
        .from(openItemCompensations)
        .where(and(eq(openItemCompensations.companyId, u.companyId), eq(openItemCompensations.voided, false), eq(openItemCompensations.creditDocumentId, credit.id)));
      const [debitUsed] = await tx.select({ total: sql<string>`coalesce(sum(${openItemCompensations.amount}), 0)` })
        .from(openItemCompensations)
        .where(and(eq(openItemCompensations.companyId, u.companyId), eq(openItemCompensations.voided, false), eq(openItemCompensations.debitDocumentId, debit.id)));

      const availableCredit = D(credit.payable).minus(creditUsed?.total ?? 0);
      const openDebit = D(debit.payable).minus(paid?.total ?? 0).minus(debitUsed?.total ?? 0);
      const amount = D(d.amount.replace(",", "."));
      if (availableCredit.lte(0)) throw new AccountingError("La nota de credito ya no tiene saldo disponible.");
      if (openDebit.lte(0)) throw new AccountingError("La factura ya no tiene saldo pendiente.");
      if (amount.gt(availableCredit)) throw new AccountingError(`La nota de credito solo tiene ${availableCredit.toFixed(2)} disponible.`);
      if (amount.gt(openDebit)) throw new AccountingError(`La partida de destino solo tiene ${openDebit.toFixed(2)} pendiente.`);

      const linkKey = d.kind === "compra" ? "cxp" : "cxc";
      const links = await requireLinks(tx, u.companyId, [linkKey]);
      const year = d.date.slice(0, 4);
      number = `CO-${year}-${String(await nextSequence(tx, u.companyId, `CO-${year}`)).padStart(6, "0")}`;
      const amountText = amount.toFixed(2);
      const entry = await postEntry(tx, {
        companyId: u.companyId, userId: u.id, date: d.date, source: "COMP", sourceRef: number,
        concept: `Compensacion ${number}: NC ${credit.number} contra ${debit.number} - ${party.name}`,
        lines: [
          { accountId: links[linkKey], debit: amountText, memo: `Aplicacion de NC ${credit.number}` },
          { accountId: links[linkKey], credit: amountText, memo: `Aplicacion a ${debit.number}` },
        ],
      });
      const [row] = await tx.insert(openItemCompensations).values({
        companyId: u.companyId, number, date: d.date, kind: d.kind, partyId: party.id,
        creditDocumentId: credit.id, debitDocumentId: debit.id, amount: amountText, entryId: entry.id, createdBy: u.id,
      }).returning({ id: openItemCompensations.id });
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "COMPENSAR", entity: "open_item_compensations", entityId: row.id,
        detail: { number, creditDocument: credit.number, debitDocument: debit.number, amount: amountText, entry: entry.number } });
    });
    revalidatePath("/partidas-abiertas"); revalidatePath("/pagos"); revalidatePath("/diario");
    return { ok: true, number };
  } catch (e) {
    if (e instanceof AccountingError) return { ok: false, error: e.message };
    throw e;
  }
}

/** Revierte una compensacion sin borrar su historial ni el asiento original. */
export async function voidCompensation(formData: FormData) {
  const u = await requireUser();
  const id = String(formData.get("id") ?? "");
  let error: string | null = null;
  if (!WRITERS.includes(u.role)) error = "Su rol no permite anular compensaciones.";
  else {
    try {
      await db.transaction(async (tx) => {
        const [row] = await tx.select().from(openItemCompensations)
          .where(and(eq(openItemCompensations.id, id), eq(openItemCompensations.companyId, u.companyId))).for("update");
        if (!row) throw new AccountingError("La compensacion no existe.");
        if (row.voided) throw new AccountingError("La compensacion ya esta anulada.");
        const [entry] = await tx.select().from(journalEntries)
          .where(and(eq(journalEntries.id, row.entryId), eq(journalEntries.companyId, u.companyId)));
        if (!entry) throw new AccountingError("No se encontro el asiento de la compensacion.");
        if (entry.status !== "anulado") await voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId: entry.id, date: today() });
        await tx.update(openItemCompensations).set({ voided: true }).where(eq(openItemCompensations.id, row.id));
        await audit(tx, { companyId: u.companyId, userId: u.id, action: "ANULAR_COMPENSACION", entity: "open_item_compensations", entityId: row.id, detail: { number: row.number } });
      });
    } catch (e) {
      if (e instanceof AccountingError) error = e.message;
      else throw e;
    }
  }
  revalidatePath("/partidas-abiertas"); revalidatePath("/pagos"); revalidatePath("/diario");
  const suffix = error ? `error=${encodeURIComponent(error)}` : `ok=${encodeURIComponent("Compensacion anulada; los saldos de ambos documentos fueron restaurados.")}`;
  redirect(`/partidas-abiertas?${suffix}`);
}
