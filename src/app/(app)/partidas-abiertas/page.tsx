import { desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import Link from "next/link";
import { db } from "@/db";
import { openItemCompensations, taxDocuments, thirdParties } from "@/db/schema";
import { voidCompensation } from "@/actions/compensations";
import CompensationForm from "@/components/CompensationForm";
import Notice from "@/components/Notice";
import { openCreditNotes, openDocuments } from "@/lib/treasury";
import { D, fmt, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

function OpenDocumentTable({ rows, kind }: { rows: Awaited<ReturnType<typeof openDocuments>>; kind: "compra" | "venta" }) {
  const age = (date: string) => Math.max(0, Math.floor((Date.parse(today()) - Date.parse(date)) / 86_400_000));
  return (
    <div className="scroll"><table>
      <thead><tr><th>Fecha</th><th>{kind === "compra" ? "Proveedor" : "Cliente"}</th><th>Documento</th><th className="n">Antiguedad</th><th className="n">Importe</th><th className="n">Pendiente</th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={6}>No hay partidas pendientes.</td></tr>}
        {rows.map((r) => <tr key={r.doc.id}>
          <td>{r.doc.date}</td><td>{r.partyName}</td><td>{r.doc.docType === "nota_debito" ? "ND" : "Factura"} {r.doc.number}</td>
          <td className="n">{age(r.doc.date)} dias</td><td className="n">{fmt(r.doc.payable)}</td><td className="n">{fmt(r.saldo)}</td>
        </tr>)}
      </tbody>
      <tfoot><tr><td colSpan={5}>Total pendiente</td><td className="n">{fmt(rows.reduce((s, r) => s.plus(r.saldo), D(0)))}</td></tr></tfoot>
    </table></div>
  );
}

function CreditNoteTable({ rows, kind }: { rows: Awaited<ReturnType<typeof openCreditNotes>>; kind: "compra" | "venta" }) {
  return (
    <div className="scroll"><table>
      <thead><tr><th>Fecha</th><th>{kind === "compra" ? "Proveedor" : "Cliente"}</th><th>Nota de credito</th><th className="n">Importe</th><th className="n">Disponible</th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={5}>No hay notas de credito disponibles.</td></tr>}
        {rows.map((r) => <tr key={r.doc.id}>
          <td>{r.doc.date}</td><td>{r.partyName}</td><td>NC {r.doc.number}</td><td className="n">{fmt(r.doc.payable)}</td><td className="n">{fmt(r.saldo)}</td>
        </tr>)}
      </tbody>
      <tfoot><tr><td colSpan={4}>Total disponible</td><td className="n">{fmt(rows.reduce((s, r) => s.plus(r.saldo), D(0)))}</td></tr></tfoot>
    </table></div>
  );
}

export default async function PartidasAbiertas({ searchParams }: { searchParams: Promise<{ tipo?: string; error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const [salesOpen, salesCredits, purchaseOpen, purchaseCredits] = await Promise.all([
    openDocuments(u.companyId, "venta"), openCreditNotes(u.companyId, "venta"),
    openDocuments(u.companyId, "compra"), openCreditNotes(u.companyId, "compra"),
  ]);
  const creditDoc = alias(taxDocuments, "credit_doc");
  const debitDoc = alias(taxDocuments, "debit_doc");
  const history = await db.select({ row: openItemCompensations, partyName: thirdParties.name, creditNumber: creditDoc.number, debitNumber: debitDoc.number })
    .from(openItemCompensations)
    .innerJoin(thirdParties, eq(thirdParties.id, openItemCompensations.partyId))
    .innerJoin(creditDoc, eq(creditDoc.id, openItemCompensations.creditDocumentId))
    .innerJoin(debitDoc, eq(debitDoc.id, openItemCompensations.debitDocumentId))
    .where(eq(openItemCompensations.companyId, u.companyId))
    .orderBy(desc(openItemCompensations.createdAt)).limit(100);

  const allOpen = [...salesOpen, ...purchaseOpen];
  const allCredits = [...salesCredits, ...purchaseCredits];
  const partyMap = new Map<string, { id: string; rif: string; name: string }>();
  for (const r of [...allOpen, ...allCredits]) partyMap.set(r.doc.partyId, { id: r.doc.partyId, rif: r.partyRif, name: r.partyName });
  const parties = [...partyMap.values()].sort((a, b) => a.name.localeCompare(b.name));
  const formDocs = (rows: typeof salesOpen) => rows.map((r) => ({ id: r.doc.id, partyId: r.doc.partyId, number: r.doc.number, date: r.doc.date, docType: r.doc.docType, payable: r.doc.payable, saldo: r.saldo.toFixed(2) }));
  const canWrite = WRITERS.includes(u.role);

  return (
    <>
      <h1>Partidas abiertas y compensaciones</h1>
      <p className="lead">Consulta de saldos por tercero y aplicacion de notas de credito contra facturas. Las compensaciones no generan movimientos bancarios y quedan contabilizadas y auditadas.</p>
      <Notice error={sp.error} ok={sp.ok} />

      <h2>Cuentas por cobrar</h2>
      <p className="muted">Facturas y notas de debito de clientes con saldo pendiente.</p>
      <OpenDocumentTable rows={salesOpen} kind="venta" />
      <h3>Creditos disponibles de clientes</h3>
      <CreditNoteTable rows={salesCredits} kind="venta" />
      {canWrite && <CompensationForm kind="venta" parties={parties} credits={formDocs(salesCredits)} documents={formDocs(salesOpen)} defaultDate={today()} />}

      <h2 style={{ marginTop: "2rem" }}>Cuentas por pagar</h2>
      <p className="muted">Facturas y notas de debito de proveedores con saldo pendiente.</p>
      <OpenDocumentTable rows={purchaseOpen} kind="compra" />
      <h3>Creditos disponibles de proveedores</h3>
      <CreditNoteTable rows={purchaseCredits} kind="compra" />
      {canWrite && <CompensationForm kind="compra" parties={parties} credits={formDocs(purchaseCredits)} documents={formDocs(purchaseOpen)} defaultDate={today()} />}

      <h2 style={{ marginTop: "2rem" }}>Historial de compensaciones</h2>
      <div className="scroll"><table>
        <thead><tr><th>Numero</th><th>Fecha</th><th>Operacion</th><th>Tercero</th><th>Nota de credito</th><th>Documento aplicado</th><th className="n">Monto</th><th>Estado</th><th>Asiento</th><th></th></tr></thead>
        <tbody>
          {history.length === 0 && <tr><td colSpan={10}>Aun no se han registrado compensaciones.</td></tr>}
          {history.map(({ row, partyName, creditNumber, debitNumber }) => <tr key={row.id} className={row.voided ? "void" : undefined}>
            <td>{row.number}</td><td>{row.date}</td><td>{row.kind === "compra" ? "Proveedor" : "Cliente"}</td><td>{partyName}</td><td>NC {creditNumber}</td><td>{debitNumber}</td><td className="n">{fmt(row.amount)}</td>
            <td>{row.voided ? <span className="tag red">Anulada</span> : <span className="tag">Activa</span>}</td><td><Link href={`/diario/${row.entryId}`}>Ver asiento</Link></td>
            <td>{canWrite && !row.voided && <form action={voidCompensation}><input type="hidden" name="id" value={row.id} /><button className="danger" type="submit">Anular</button></form>}</td>
          </tr>)}
        </tbody>
      </table></div>
    </>
  );
}
