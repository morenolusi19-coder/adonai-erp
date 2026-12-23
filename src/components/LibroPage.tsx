import Link from "next/link";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { voidDocument } from "@/actions/documents";
import Notice from "@/components/Notice";
import { fmt, MESES, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";
import { libroRows } from "@/lib/tax/libro";
import { legalRows, legalSummary, TIPO_TRANSACCION } from "@/lib/tax/libro-legal";

type SP = { mes?: string; anio?: string; error?: string; ok?: string };
const dash = (d: { isZero: () => boolean } & Parameters<typeof fmt>[0] | null) => (d === null ? "" : fmt(d));

export default async function LibroPage({ kind, searchParams }: { kind: "compra" | "venta"; searchParams: Promise<SP> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const anio = Number(sp.anio) || Number(today().slice(0, 4));
  const mes = Math.min(12, Math.max(1, Number(sp.mes) || Number(today().slice(5, 7))));
  const [rows, [co]] = await Promise.all([libroRows(u.companyId, kind, anio, mes), db.select({ name: companies.name, rif: companies.rif }).from(companies).where(eq(companies.id, u.companyId))]);
  const legal = legalRows(rows);
  const sum = legalSummary(legal);
  const compra = kind === "compra";
  const base = compra ? "compras" : "ventas";

  return (
    <>
      <h1>Libro de {compra ? "compras" : "ventas"}</h1>
      <p className="lead">{co.name} · RIF {co.rif} · {MESES[mes - 1]} de {anio}. Estructura de columnas del libro legal; cada documento genera su asiento contable al registrarse.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <form className="filters" method="get">
        <label>Mes<select name="mes" defaultValue={mes}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
        <label>Año<input type="number" name="anio" defaultValue={anio} min={2000} max={2100} style={{ width: 100 }} /></label>
        <button className="ghost" type="submit">Ver</button>
        {WRITERS.includes(u.role) && <Link className="btn" href={`/${base}/nueva`}>Registrar {compra ? "compra" : "venta"}</Link>}
        <a className="btn" href={`/libros/${kind}/pdf?anio=${anio}&mes=${mes}`} target="_blank" rel="noreferrer" style={{ background: "var(--cover)" }}>PDF para imprimir</a>
        <a className="btn" href={`/libros/${kind}/csv?anio=${anio}&mes=${mes}`} style={{ background: "var(--cover)" }}>Descargar CSV</a>
      </form>
      <div className="scroll"><table style={{ minWidth: 1500 }}>
        <thead><tr>
          <th className="n">Op.</th><th>Fecha</th><th>RIF</th><th>{compra ? "Proveedor" : "Cliente"}</th><th>{compra ? "Comprobante IVA" : "Comprobante recibido"}</th>
          <th>N.º factura</th><th>N.º control</th><th>Nota débito</th><th>Nota crédito</th><th>Tipo</th><th>Factura afectada</th>
          <th className="n col-debe">Total incl. IVA</th><th className="n">{compra ? "Exento / sin crédito" : "No gravado / exento"}</th><th className="n">Base imponible</th><th className="n">%</th><th className="n">IVA</th>
          <th className="n col-debe">IVA retenido</th><th></th>
        </tr></thead>
        <tbody>
          {legal.length === 0 && <tr><td colSpan={18}>No hay documentos en {MESES[mes - 1]} de {anio}.</td></tr>}
          {legal.map((r, i) => (
            <tr key={`${r.docId}-${i}`} className={r.voided ? "void" : undefined}>
              <td className="n">{r.op ?? ""}</td><td>{r.first ? r.date : ""}</td><td className="mono">{r.first ? r.rif : ""}</td><td>{r.first ? r.name : ""}</td><td className="mono">{r.first ? r.voucher : ""}</td>
              <td>{r.first ? r.number : ""}</td><td>{r.first ? r.control : ""}</td><td>{r.first ? r.debitNote : ""}</td><td>{r.first ? r.creditNote : ""}</td>
              <td>{r.first ? <span title={TIPO_TRANSACCION[r.tipo]} className={r.voided ? "tag red" : "tag"}>{r.tipo}</span> : ""}</td><td>{r.first ? r.affected : ""}</td>
              <td className="n col-debe">{dash(r.total)}</td><td className="n">{dash(r.exempt)}</td><td className="n">{fmt(r.base)}</td><td className="n">{r.base.isZero() ? "" : fmt(r.pct)}</td><td className="n">{fmt(r.iva)}</td>
              <td className="n col-debe">{dash(r.retained)}</td>
              <td style={{ whiteSpace: "nowrap" }}>{r.first && <>
                {r.entryId && <Link href={`/diario/${r.entryId}`}>Asiento</Link>}
                {r.ivaVoucherPdf && <a href={`/comprobantes/${r.docId}/iva`} target="_blank" rel="noreferrer" style={{ marginLeft: ".5rem" }}>PDF IVA</a>}
                {r.islrVoucherPdf && <a href={`/comprobantes/${r.docId}/islr`} target="_blank" rel="noreferrer" style={{ marginLeft: ".5rem" }}>PDF ISLR</a>}
                {WRITERS.includes(u.role) && !r.voided && <form action={voidDocument} style={{ display: "inline", marginLeft: ".5rem" }}><input type="hidden" name="id" value={r.docId} /><button className="danger" type="submit">Anular</button></form>}
              </>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr>
          <td colSpan={11}>Totales del período</td>
          <td className="n col-debe">{fmt(sum.total)}</td><td className="n">{fmt(sum.exempt)}</td><td className="n">{fmt(sum.base)}</td><td></td><td className="n">{fmt(sum.iva)}</td><td className="n col-debe">{fmt(sum.retained)}</td><td></td>
        </tr></tfoot>
      </table></div>
      {sum.byPct.length > 0 && (
        <>
          <h2>Resumen por alícuota</h2>
          <div className="scroll"><table style={{ maxWidth: 460 }}>
            <thead><tr><th>Alícuota</th><th className="n">Base imponible</th><th className="n">Impuesto</th></tr></thead>
            <tbody>{sum.byPct.map(([pct, v]) => <tr key={pct}><td>{fmt(pct)} %</td><td className="n">{fmt(v.base)}</td><td className="n">{fmt(v.iva)}</td></tr>)}</tbody>
          </table></div>
        </>
      )}
      <p><small>Tipo de transacción: 01 registro · 03 anulación. Las notas de crédito restan y los anulados no suman. Verifique las columnas con su contador antes de imprimir el libro oficial.</small></p>
    </>
  );
}
