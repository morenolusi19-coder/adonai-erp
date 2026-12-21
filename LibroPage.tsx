import Link from "next/link";
import { voidDocument } from "@/actions/documents";
import Notice from "@/components/Notice";
import { fmt, fmtOrDash, MESES, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";
import { libroRows, libroTotals, sign, TIPO_LABEL } from "@/lib/tax/libro";

type SP = { mes?: string; anio?: string; error?: string; ok?: string };

export default async function LibroPage({ kind, searchParams }: { kind: "compra" | "venta"; searchParams: Promise<SP> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const anio = Number(sp.anio) || Number(today().slice(0, 4));
  const mes = Number(sp.mes) || Number(today().slice(5, 7));
  const rows = await libroRows(u.companyId, kind, anio, mes);
  const t = libroTotals(rows);
  const compra = kind === "compra";
  const base = compra ? "compras" : "ventas";

  return (
    <>
      <h1>Libro de {compra ? "compras" : "ventas"}</h1>
      <p className="lead">{compra ? "Facturas y notas de proveedores" : "Facturas y notas a clientes"} del mes, listas para el libro legal. Cada documento genera su asiento contable al registrarse.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <form className="filters" method="get">
        <label>Mes<select name="mes" defaultValue={mes}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
        <label>Año<input type="number" name="anio" defaultValue={anio} min={2000} max={2100} style={{ width: 100 }} /></label>
        <button className="ghost" type="submit">Ver</button>
        {WRITERS.includes(u.role) && <Link className="btn" href={`/${base}/nueva`}>Registrar {compra ? "compra" : "venta"}</Link>}
        <a className="btn" href={`/libros/${kind}/csv?anio=${anio}&mes=${mes}`} style={{ background: "var(--cover)" }}>Descargar CSV</a>
      </form>
      <div className="scroll"><table style={{ minWidth: 1500 }}>
        <thead><tr>
          <th>Fecha</th><th>RIF</th><th>{compra ? "Proveedor" : "Cliente"}</th><th>Tipo</th><th>Número</th><th>Control</th><th>Afectada</th>
          <th className="n col-debe">Total</th><th className="n">Exento</th><th className="n">Base general</th><th className="n">IVA general</th>
          <th className="n">Base reducida</th><th className="n">IVA reducido</th><th className="n">Base lujo</th><th className="n">IVA lujo</th>
          <th className="n col-debe">IVA retenido</th><th>Comprobante IVA</th><th className="n">ISLR retenido</th><th></th>
        </tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={19}>No hay documentos en {MESES[mes - 1]} de {anio}.</td></tr>}
          {rows.map((r) => {
            const s = sign(r) || 1, d = r.doc, v = (x: string) => fmtOrDash(Number(x) * s);
            return (
              <tr key={d.id} className={d.voided ? "void" : undefined}>
                <td>{d.date}</td><td className="mono">{r.rif}</td><td>{r.name}</td>
                <td>{TIPO_LABEL[d.docType]}{d.voided && <> <span className="tag red">Anulado</span></>}</td>
                <td>{d.number}</td><td>{d.controlNumber}</td><td>{d.affectedNumber}</td>
                <td className="n col-debe">{fmt(Number(d.total) * s)}</td><td className="n">{v(d.exento)}</td><td className="n">{v(d.baseGeneral)}</td><td className="n">{v(d.ivaGeneral)}</td>
                <td className="n">{v(d.baseReducida)}</td><td className="n">{v(d.ivaReducida)}</td><td className="n">{v(d.baseLujo)}</td><td className="n">{v(d.ivaLujo)}</td>
                <td className="n col-debe">{v(d.ivaRetenido)}</td><td className="mono">{d.ivaVoucher}</td><td className="n">{v(d.islrRetenido)}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {d.entryId && <Link href={`/diario/${d.entryId}`}>Asiento</Link>}
                  {d.ivaVoucher && <a href={`/comprobantes/${d.id}/iva`} target="_blank" rel="noreferrer" style={{ marginLeft: ".5rem" }}>PDF IVA</a>}
                  {d.islrVoucher && <a href={`/comprobantes/${d.id}/islr`} target="_blank" rel="noreferrer" style={{ marginLeft: ".5rem" }}>PDF ISLR</a>}
                  {WRITERS.includes(u.role) && !d.voided && (
                    <form action={voidDocument} style={{ display: "inline", marginLeft: ".5rem" }}><input type="hidden" name="id" value={d.id} /><button className="danger" type="submit">Anular</button></form>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot><tr>
          <td colSpan={7}>Totales del mes (las notas de crédito restan; los anulados no suman)</td>
          <td className="n col-debe">{fmt(t.total)}</td><td className="n">{fmt(t.exento)}</td><td className="n">{fmt(t.baseGeneral)}</td><td className="n">{fmt(t.ivaGeneral)}</td>
          <td className="n">{fmt(t.baseReducida)}</td><td className="n">{fmt(t.ivaReducida)}</td><td className="n">{fmt(t.baseLujo)}</td><td className="n">{fmt(t.ivaLujo)}</td>
          <td className="n col-debe">{fmt(t.ivaRetenido)}</td><td></td><td className="n">{fmt(t.islrRetenido)}</td><td></td>
        </tr></tfoot>
      </table></div>
    </>
  );
}
