import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { bankAccounts, payments, thirdParties } from "@/db/schema";
import { voidPayment } from "@/actions/payments";
import Notice from "@/components/Notice";
import { D, fmt, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";
import { openDocuments } from "@/lib/treasury";

export default async function Pagos({ searchParams }: { searchParams: Promise<{ tipo?: string; error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const kind = sp.tipo === "cobro" ? "cobro" : "pago";
  const [open, list] = await Promise.all([
    openDocuments(u.companyId, kind === "pago" ? "compra" : "venta"),
    db.select({ p: payments, party: thirdParties.name, bank: bankAccounts.name }).from(payments)
      .innerJoin(thirdParties, eq(thirdParties.id, payments.partyId)).innerJoin(bankAccounts, eq(bankAccounts.id, payments.bankAccountId))
      .where(eq(payments.companyId, u.companyId)).orderBy(desc(payments.date), desc(payments.number)).limit(100),
  ]);
  const shown = list.filter((r) => r.p.kind === kind);
  const totalOpen = open.reduce((s, r) => s.plus(r.saldo), D(0));
  const age = (d: string) => Math.max(0, Math.round((Date.parse(today()) - Date.parse(d)) / 86_400_000));
  const canWrite = WRITERS.includes(u.role);

  return (
    <>
      <h1>{kind === "pago" ? "Pagos y cuentas por pagar" : "Cobros y cuentas por cobrar"}</h1>
      <p className="lead">Saldos pendientes por documento y registro de {kind === "pago" ? "pagos a proveedores" : "cobros a clientes"}.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <p style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}>
        <Link className="btn" href={`/pagos?tipo=${kind === "pago" ? "cobro" : "pago"}`} style={{ background: "var(--cover)" }}>Ver {kind === "pago" ? "cobros" : "pagos"}</Link>
        {canWrite && <Link className="btn" href={`/pagos/nuevo?tipo=${kind}`}>{kind === "pago" ? "Registrar pago" : "Registrar cobro"}</Link>}
      </p>
      <h2 style={{ marginTop: "1rem" }}>Pendiente {kind === "pago" ? "por pagar" : "por cobrar"}</h2>
      <div className="scroll"><table>
        <thead><tr><th>Fecha</th><th>{kind === "pago" ? "Proveedor" : "Cliente"}</th><th>Documento</th><th className="n">Días</th><th className="n">Neto</th><th className="n">Saldo</th></tr></thead>
        <tbody>
          {open.length === 0 && <tr><td colSpan={6}>No hay saldos pendientes.</td></tr>}
          {open.map((r) => (
            <tr key={r.doc.id}><td>{r.doc.date}</td><td>{r.partyName}</td><td>{r.doc.docType === "nota_debito" ? "ND" : "Factura"} {r.doc.number}</td>
              <td className="n">{age(r.doc.date)}</td><td className="n">{fmt(r.doc.payable)}</td><td className="n">{fmt(r.saldo)}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={5}>Total pendiente</td><td className="n">{fmt(totalOpen)}</td></tr></tfoot>
      </table></div>

      <h2>{kind === "pago" ? "Pagos registrados" : "Cobros registrados"}</h2>
      <div className="scroll"><table>
        <thead><tr><th>Número</th><th>Fecha</th><th>{kind === "pago" ? "Proveedor" : "Cliente"}</th><th>Banco</th><th>Forma</th><th>Referencia</th><th className="n">Monto</th><th className="n">IGTF</th><th></th></tr></thead>
        <tbody>
          {shown.length === 0 && <tr><td colSpan={9}>Aún no hay registros.</td></tr>}
          {shown.map((r) => (
            <tr key={r.p.id} className={r.p.voided ? "void" : undefined}>
              <td>{r.p.entryId ? <Link href={`/diario/${r.p.entryId}`}>{r.p.number}</Link> : r.p.number}{r.p.voided && <> <span className="tag red">Anulado</span></>}</td>
              <td>{r.p.date}</td><td>{r.party}</td><td>{r.bank}</td><td>{r.p.method}</td><td>{r.p.reference}</td>
              <td className="n">{fmt(r.p.amount)}</td><td className="n">{D(r.p.igtf).isZero() ? "" : fmt(r.p.igtf)}</td>
              <td>{canWrite && !r.p.voided && <form action={voidPayment}><input type="hidden" name="id" value={r.p.id} /><button className="danger" type="submit">Anular</button></form>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
