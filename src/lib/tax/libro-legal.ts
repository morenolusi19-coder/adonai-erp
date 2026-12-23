import Decimal from "decimal.js";
import { D } from "@/lib/money";
import type { LibroRow } from "./libro";

/**
 * Libros de compras y de ventas en la estructura de columnas habitual del SENIAT (Reglamento de la Ley de IVA):
 * Nº de operación, fecha, RIF, nombre, comprobante de retención, factura, control, nota de débito, nota de crédito,
 * tipo de transacción, factura afectada, total incluyendo IVA, exento / sin derecho a crédito, base imponible,
 * % de alícuota, impuesto, IVA retenido.
 * Un documento con varias alícuotas ocupa una fila por alícuota (los totales van en la primera).
 * Tipo de transacción: 01 = registro, 03 = anulación. Las notas de crédito se muestran en negativo.
 */
export type LegalRow = {
  first: boolean; docId: string; entryId: string | null; voided: boolean;
  op: number | null; date: string; rif: string; name: string; voucher: string;
  number: string; control: string; debitNote: string; creditNote: string; tipo: string; affected: string;
  total: Decimal | null; exempt: Decimal | null; base: Decimal; pct: Decimal; iva: Decimal; retained: Decimal | null;
  ivaVoucherPdf: boolean; islrVoucherPdf: boolean; kind: "compra" | "venta";
};

export function legalRows(rows: LibroRow[]): LegalRow[] {
  const out: LegalRow[] = [];
  let op = 0;
  for (const r of rows) {
    const d = r.doc;
    op++;
    const s = d.voided ? 0 : d.docType === "nota_credito" ? -1 : 1;
    const m = (v: string) => D(v).times(s).plus(0); // evita -0
    const parts: [string, string][] = ([[d.baseGeneral, d.ivaGeneral], [d.baseReducida, d.ivaReducida], [d.baseLujo, d.ivaLujo]] as [string, string][]).filter(([b]) => D(b).gt(0));
    const common = {
      docId: d.id, entryId: d.entryId, voided: d.voided, date: d.date, rif: r.rif, name: r.name, voucher: d.ivaVoucher ?? "",
      number: d.docType === "factura" ? d.number : "", control: d.controlNumber,
      debitNote: d.docType === "nota_debito" ? d.number : "", creditNote: d.docType === "nota_credito" ? d.number : "",
      tipo: d.voided ? "03" : "01", affected: d.affectedNumber ?? "", kind: d.kind,
      ivaVoucherPdf: d.kind === "compra" && !!d.ivaVoucher, islrVoucherPdf: d.kind === "compra" && !!d.islrVoucher,
    };
    const list: [string, string][] = parts.length ? parts : [["0", "0"]];
    list.forEach(([b, i], idx) => {
      const base = m(b), iva = m(i);
      out.push({
        ...common, first: idx === 0, op: idx === 0 ? op : null,
        total: idx === 0 ? m(d.total) : null, exempt: idx === 0 ? m(d.exento) : null, base, iva,
        pct: base.isZero() ? D(0) : iva.div(base).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
        retained: idx === 0 ? m(d.ivaRetenido) : null,
      });
    });
  }
  return out;
}

/** Resumen del período para el pie del libro (los anulados no suman; las notas de crédito restan). */
export function legalSummary(rows: LegalRow[]) {
  const byPct = new Map<string, { base: Decimal; iva: Decimal }>();
  let total = D(0), exempt = D(0), retained = D(0), iva = D(0), base = D(0);
  for (const r of rows) {
    total = total.plus(r.total ?? 0); exempt = exempt.plus(r.exempt ?? 0); retained = retained.plus(r.retained ?? 0);
    iva = iva.plus(r.iva); base = base.plus(r.base);
    if (!r.base.isZero() || !r.iva.isZero()) {
      const k = r.pct.toFixed(2), x = byPct.get(k) ?? { base: D(0), iva: D(0) };
      byPct.set(k, { base: x.base.plus(r.base), iva: x.iva.plus(r.iva) });
    }
  }
  return { total, exempt, base, iva, retained, byPct: [...byPct.entries()].sort((a, b) => Number(a[0]) - Number(b[0])) };
}

export const TIPO_TRANSACCION: Record<string, string> = { "01": "Registro", "02": "Complemento", "03": "Anulación", "04": "Ajuste" };
