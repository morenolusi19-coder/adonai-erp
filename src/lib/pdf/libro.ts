import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { LOGO_PNG_BASE64, LOGO_RATIO } from "./logo";
import { legalSummary, type LegalRow } from "@/lib/tax/libro-legal";
import { MESES } from "@/lib/money";
import type Decimal from "decimal.js";

const nf = new Intl.NumberFormat("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const INK = rgb(0.1, 0.12, 0.12), MUTED = rgb(0.38, 0.42, 0.4), RULE = rgb(0.6, 0.63, 0.62), SHADE = rgb(0.92, 0.94, 0.93);

type Col = { h: string; w: number; right?: boolean; get: (r: LegalRow) => string };
const n = (v: Decimal | null) => (v === null ? "" : nf.format(v.toNumber()));

function columns(kind: "compra" | "venta"): Col[] {
  const compra = kind === "compra";
  return [
    { h: "Op.", w: 22, get: (r) => (r.op === null ? "" : String(r.op)) },
    { h: "Fecha", w: 44, get: (r) => (r.first ? r.date.split("-").reverse().join("/") : "") },
    { h: "RIF", w: 56, get: (r) => (r.first ? r.rif : "") },
    { h: compra ? "Nombre o razón social del proveedor" : "Nombre o razón social del cliente", w: 118, get: (r) => (r.first ? r.name : "") },
    { h: compra ? "N.º comprobante retención IVA" : "N.º comprobante retención recibido", w: 66, get: (r) => (r.first ? r.voucher : "") },
    { h: "N.º factura", w: 48, get: (r) => (r.first ? r.number : "") },
    { h: "N.º control", w: 48, get: (r) => (r.first ? r.control : "") },
    { h: "N.º nota débito", w: 38, get: (r) => (r.first ? r.debitNote : "") },
    { h: "N.º nota crédito", w: 38, get: (r) => (r.first ? r.creditNote : "") },
    { h: "Tipo trans.", w: 24, get: (r) => (r.first ? r.tipo : "") },
    { h: "N.º factura afectada", w: 44, get: (r) => (r.first ? r.affected : "") },
    { h: compra ? "Total compras incl. IVA" : "Total ventas incl. IVA", w: 58, right: true, get: (r) => n(r.total) },
    { h: compra ? "Compras exentas o sin derecho a crédito" : "Ventas no gravadas o exentas", w: 52, right: true, get: (r) => n(r.exempt) },
    { h: "Base imponible", w: 56, right: true, get: (r) => n(r.base) },
    { h: "% Alícuota", w: 28, right: true, get: (r) => (r.base.isZero() ? "" : nf.format(r.pct.toNumber())) },
    { h: "Impuesto IVA", w: 50, right: true, get: (r) => n(r.iva) },
    { h: compra ? "IVA retenido por el comprador" : "IVA retenido por el cliente", w: 54, right: true, get: (r) => n(r.retained) },
  ];
}

export type LibroPdfInput = {
  kind: "compra" | "venta"; company: { name: string; rif: string; address: string };
  year: number; month: number; rows: LegalRow[]; folioStart?: number;
};

/** Libro de compras o ventas listo para imprimir: papel oficio horizontal, encabezado con datos del contribuyente y folio por página. */
export async function libroPdf(inp: LibroPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));
  const W = 936, H = 612, M = 24, ROW = 12.5, HEAD = 112, FOOT = 40;
  const cols = columns(inp.kind);
  const scale = (W - 2 * M) / cols.reduce((s, c) => s + c.w, 0);
  const xs: number[] = []; let acc = M; for (const c of cols) { xs.push(acc); acc += c.w * scale; }
  const ws = cols.map((c) => c.w * scale);
  const title = inp.kind === "compra" ? "LIBRO DE COMPRAS" : "LIBRO DE VENTAS";
  const folio0 = inp.folioStart ?? 1;

  const fit = (s: string, f: PDFFont, size: number, max: number) => { let t = s; while (t.length > 1 && f.widthOfTextAtSize(t, size) > max) t = t.slice(0, -1); return t.length < s.length ? t.slice(0, -1) + "…" : t; };
  const put = (p: PDFPage, s: string, x: number, y: number, o: { size?: number; bold?: boolean; right?: boolean; max?: number; color?: ReturnType<typeof rgb> } = {}) => {
    const f = o.bold ? bold : reg, size = o.size ?? 6.5, t = o.max ? fit(s, f, size, o.max) : s;
    p.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y, size, font: f, color: o.color ?? INK });
  };

  const newPage = (idx: number) => {
    const p = pdf.addPage([W, H]);
    const lh = 26; p.drawImage(logo, { x: M, y: H - M - lh + 4, width: lh / LOGO_RATIO, height: lh });
    put(p, title, W / 2, H - M - 4, { size: 13, bold: true, right: false, max: 300 });
    put(p, `Período: ${MESES[inp.month - 1]} de ${inp.year}`, W / 2, H - M - 18, { size: 9 });
    put(p, `Folio N.º ${folio0 + idx}`, W - M, H - M - 4, { size: 9, bold: true, right: true });
    put(p, `Contribuyente: ${inp.company.name}`, M, H - M - 44, { size: 8, bold: true, max: 500 });
    put(p, `RIF: ${inp.company.rif}`, M, H - M - 55, { size: 8 });
    put(p, `Domicilio fiscal: ${inp.company.address || "—"}`, M, H - M - 66, { size: 7.5, color: MUTED, max: 700 });
    const top = H - HEAD;
    p.drawRectangle({ x: M, y: top - 26, width: W - 2 * M, height: 30, color: SHADE });
    cols.forEach((c, i) => {
      // encabezados de hasta tres líneas
      const words = c.h.split(" "); const lines: string[] = []; let cur = "";
      for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (bold.widthOfTextAtSize(t, 5.6) > ws[i] - 4 && cur) { lines.push(cur); cur = w; } else cur = t; }
      lines.push(cur);
      lines.slice(0, 4).forEach((l, k) => put(p, l, c.right ? xs[i] + ws[i] - 2 : xs[i] + 2, top - 3 - k * 6.4, { size: 5.6, bold: true, right: c.right, max: ws[i] - 3 }));
    });
    p.drawLine({ start: { x: M, y: top - 28 }, end: { x: W - M, y: top - 28 }, thickness: 0.8, color: INK });
    return { p, y: top - 28 - ROW + 3 };
  };

  const perPage = Math.floor((H - HEAD - 30 - FOOT) / ROW);
  let page = newPage(0), pageIdx = 0, inPage = 0;
  const next = () => { pageIdx++; inPage = 0; page = newPage(pageIdx); };

  for (const r of inp.rows) {
    if (inPage >= perPage) next();
    const { p } = page; const y = page.y - inPage * ROW;
    if (r.voided) p.drawRectangle({ x: M, y: y - 2.5, width: W - 2 * M, height: ROW, color: rgb(0.97, 0.93, 0.93) });
    cols.forEach((c, i) => put(p, c.get(r), c.right ? xs[i] + ws[i] - 2 : xs[i] + 2, y, { size: 6.2, right: c.right, max: ws[i] - 3, color: r.voided ? MUTED : INK }));
    p.drawLine({ start: { x: M, y: y - 3 }, end: { x: W - M, y: y - 3 }, thickness: 0.25, color: RULE });
    inPage++;
  }
  if (inp.rows.length === 0) put(page.p, "No hay operaciones en este período.", M + 4, page.y, { size: 8, color: MUTED });

  // Totales y resumen (al final del último folio)
  const sum = legalSummary(inp.rows);
  if (inPage + 8 > perPage) next();
  const { p } = page; let y = page.y - (inPage + 1) * ROW;
  p.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.9, color: INK });
  put(p, "TOTALES DEL PERÍODO", M + 2, y, { size: 7, bold: true });
  const tot: Record<number, string> = { 11: nf.format(sum.total.toNumber()), 12: nf.format(sum.exempt.toNumber()), 13: nf.format(sum.base.toNumber()), 15: nf.format(sum.iva.toNumber()), 16: nf.format(sum.retained.toNumber()) };
  Object.entries(tot).forEach(([i, v]) => put(p, v, xs[+i] + ws[+i] - 2, y, { size: 7, bold: true, right: true }));
  p.drawLine({ start: { x: xs[11], y: y - 3 }, end: { x: W - M, y: y - 3 }, thickness: 0.6, color: INK });
  p.drawLine({ start: { x: xs[11], y: y - 5.5 }, end: { x: W - M, y: y - 5.5 }, thickness: 0.6, color: INK });

  y -= 26;
  put(p, "RESUMEN DE LA BASE IMPONIBLE E IMPUESTO POR ALÍCUOTA", M + 2, y, { size: 7, bold: true });
  y -= 11;
  put(p, "Alícuota", M + 2, y, { size: 6.5, color: MUTED }); put(p, "Base imponible", M + 150, y, { size: 6.5, color: MUTED, right: true }); put(p, "Impuesto", M + 240, y, { size: 6.5, color: MUTED, right: true });
  for (const [pct, v] of sum.byPct) {
    y -= 10;
    put(p, `${nf.format(Number(pct))} %`, M + 2, y, { size: 7 }); put(p, nf.format(v.base.toNumber()), M + 150, y, { size: 7, right: true }); put(p, nf.format(v.iva.toNumber()), M + 240, y, { size: 7, right: true });
  }
  y -= 14;
  put(p, "Las notas de crédito restan y los documentos anulados no suman. Documento generado por el sistema a partir de los registros contables.", M + 2, y, { size: 6, color: MUTED });
  return pdf.save();
}
