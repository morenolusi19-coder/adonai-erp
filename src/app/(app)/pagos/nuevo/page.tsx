import { redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { bankAccounts, fiscalParams, thirdParties } from "@/db/schema";
import PaymentForm from "@/components/PaymentForm";
import { today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";
import { openDocuments } from "@/lib/treasury";

export default async function NuevoPago({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/pagos");
  const kind = (await searchParams).tipo === "cobro" ? "cobro" : "pago";
  const docKind = kind === "pago" ? "compra" : "venta";
  const [banks, open, [fp]] = await Promise.all([
    db.select({ id: bankAccounts.id, name: bankAccounts.name }).from(bankAccounts).where(and(eq(bankAccounts.companyId, u.companyId), eq(bankAccounts.active, true))).orderBy(asc(bankAccounts.name)),
    openDocuments(u.companyId, docKind),
    db.select().from(fiscalParams).where(eq(fiscalParams.companyId, u.companyId)),
  ]);
  const partyIds = [...new Set(open.map((o) => o.doc.partyId))];
  const parties = partyIds.length ? await db.select({ id: thirdParties.id, rif: thirdParties.rif, name: thirdParties.name }).from(thirdParties).where(inArray(thirdParties.id, partyIds)).orderBy(asc(thirdParties.name)) : [];

  return (
    <>
      <h1>{kind === "pago" ? "Pagar a proveedor" : "Cobrar a cliente"}</h1>
      <p className="lead">Aplique el monto a una o varias facturas. Se genera el asiento y los documentos bajan su saldo. {banks.length === 0 && "Primero cree una cuenta bancaria en Bancos."}</p>
      <PaymentForm kind={kind} parties={parties} banks={banks} defaultDate={today()} igtfPct={Number(fp?.igtf ?? 3)}
        open={open.map((o) => ({ id: o.doc.id, partyId: o.doc.partyId, number: o.doc.number, date: o.doc.date, docType: o.doc.docType, payable: o.doc.payable, saldo: o.saldo.toFixed(2) }))} />
    </>
  );
}
