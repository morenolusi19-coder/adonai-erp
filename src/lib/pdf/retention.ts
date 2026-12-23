import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { LOGO_PNG_BASE64, LOGO_RATIO } from "./logo";

export type RetentionData = {
  tipo: "iva" | "islr";
  voucher: string;
  issueDate: string;
  period: string;
  agent: { name: string; rif: string; address: string };
  subject: { name: string; rif: string; address: string; email?: string };
  doc: { type: string; date: string; number: string; control: string; affected: string; total: number; exento: number; base: number; iva: number; ivaPct: number; ivaRet: number; islrPct: number; islrBase: number; sustraendo: number; islrRet: number; concept: string };
};

const nf = new Intl.NumberFormat("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const INK = rgb(0.11, 0.14, 0.13), MUTED = rgb(0.36, 0.42, 0.39), RULE = rgb(0.55, 0.59, 0.57);

/** Comprobante de retención en PDF (A4 horizontal). Solo usa fuentes estándar: no depende de archivos del servidor. */
export async function retentionPdf(d: RetentionData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([842, 595]);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 842, M = 40, OFF = -36; // el contenido baja 36 pt para dejar espacio al logo
  const logo = await pdf.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));
  const logoH = 40, logoW = logoH / LOGO_RATIO;
  page.drawImage(logo, { x: M, y: 595 - 22 - logoH, width: logoW, height: logoH });

  const fit = (s: string, f: PDFFont, size: number, max: number) => {
    let t = s; while (t.length > 1 && f.widthOfTextAtSize(t, size) > max) t = t.slice(0, -1);
    return t.length < s.length ? t.slice(0, -1) + "…" : t;
  };
  const text = (p: PDFPage, s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; max?: number; right?: boolean; fixed?: boolean } = {}) => {
    y = o.fixed ? y : y + OFF;
    const f = o.bold ? bold : reg, size = o.size ?? 9;
    const t = o.max ? fit(s, f, size, o.max) : s;
    p.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y, size, font: f, color: o.color ?? INK });
  };
  const line = (y: number, x1 = M, x2 = W - M, t = 0.5) => page.drawLine({ start: { x: x1, y: y + OFF }, end: { x: x2, y: y + OFF }, thickness: t, color: RULE });

  const iva = d.tipo === "iva";
  text(page, iva ? "COMPROBANTE DE RETENCIÓN DEL IMPUESTO AL VALOR AGREGADO" : "COMPROBANTE DE RETENCIÓN DEL IMPUESTO SOBRE LA RENTA", M, 548, { size: 14, bold: true });
  text(page, "Documento generado por el sistema. Verifique el formato vigente con su asesor tributario.", M, 532, { size: 8, color: MUTED });
  text(page, "Nº de comprobante", W - M, 556, { size: 8, color: MUTED, right: true, fixed: true });
  text(page, d.voucher, W - M, 541, { size: 12, bold: true, right: true, fixed: true });
  text(page, `Fecha de emisión: ${d.issueDate}`, W - M, 526, { size: 9, right: true, fixed: true });
  text(page, `Fecha de entrega: ${d.issueDate}`, W - M, 514, { size: 9, right: true, fixed: true });
  text(page, `Período de imposición: ${d.period}`, W - M, 502, { size: 9, right: true, fixed: true });
  line(510, M, W - M, 1.2);

  const box = (x: number, title: string, p: { name: string; rif: string; address: string; email?: string }) => {
    text(page, title, x, 492, { size: 8, color: MUTED });
    text(page, p.name, x, 477, { size: 10, bold: true, max: 360 });
    text(page, `RIF: ${p.rif}`, x, 463, { size: 9 });
    text(page, p.address || "—", x, 450, { size: 8, color: MUTED, max: 360 });
    if (p.email) text(page, `Correo: ${p.email}`, x, 439, { size: 8, color: MUTED, max: 360 });
  };
  box(M, "AGENTE DE RETENCIÓN", d.agent);
  box(W / 2 + 10, iva ? "SUJETO RETENIDO" : "BENEFICIARIO DEL PAGO", d.subject);
  line(432);

  const cols: [string, number, boolean][] = iva
    ? [["Fecha", 62, false], ["Tipo", 82, false], ["Nº documento", 80, false], ["Nº control", 80, false], ["Doc. afectado", 78, false], ["Total c/IVA", 80, true], ["Exento", 74, true], ["Base imponible", 80, true], ["Alíc. %", 46, true], ["IVA causado", 72, true], ["IVA retenido", 68, true]]
    : [["Fecha", 62, false], ["Tipo", 90, false], ["Nº documento", 90, false], ["Nº control", 84, false], ["Concepto", 170, false], ["Base de retención", 90, true], ["Ret. %", 46, true], ["Sustraendo", 70, true], ["ISLR retenido", 80, true]];
  const scale = (W - 2 * M) / cols.reduce((s, c) => s + c[1], 0);
  let x = M; const xs = cols.map((c) => { const cx = x; x += c[1] * scale; return cx; });
  const widths = cols.map((c) => c[1] * scale);
  page.drawRectangle({ x: M, y: 392 + OFF, width: W - 2 * M, height: 30, color: rgb(0.93, 0.95, 0.94) });
  cols.forEach((c, i) => text(page, c[0], c[2] ? xs[i] + widths[i] - 4 : xs[i] + 4, 402, { size: 7.5, bold: true, right: c[2], max: widths[i] - 8 }));
  const r = d.doc;
  const vals: string[] = iva
    ? [r.date, r.type, r.number, r.control, r.affected || "—", nf.format(r.total), nf.format(r.exento), nf.format(r.base), nf.format(r.ivaPct), nf.format(r.iva), nf.format(r.ivaRet)]
    : [r.date, r.type, r.number, r.control, r.concept || "—", nf.format(r.islrBase), nf.format(r.islrPct), nf.format(r.sustraendo), nf.format(r.islrRet)];
  vals.forEach((v, i) => text(page, v, cols[i][2] ? xs[i] + widths[i] - 4 : xs[i] + 4, 374, { size: 8.5, right: cols[i][2], max: widths[i] - 8 }));
  line(364); line(344, M, W - M, 1);
  const total = iva ? r.ivaRet : r.islrRet;
  text(page, iva ? "Total IVA retenido (Bs.)" : "Total ISLR retenido (Bs.)", W - M - 150, 328, { size: 9, bold: true, right: true });
  text(page, nf.format(total), W - M, 328, { size: 11, bold: true, right: true });
  page.drawLine({ start: { x: W - M - 120, y: 322 + OFF }, end: { x: W - M, y: 322 + OFF }, thickness: 0.6, color: INK });
  page.drawLine({ start: { x: W - M - 120, y: 319 + OFF }, end: { x: W - M, y: 319 + OFF }, thickness: 0.6, color: INK });

  line(110, M, M + 240); text(page, "Firma y sello del agente de retención", M, 98, { size: 8, color: MUTED });
  line(110, W - M - 240, W - M); text(page, iva ? "Recibido por el sujeto retenido" : "Recibido por el beneficiario", W - M - 240, 98, { size: 8, color: MUTED });
  return pdf.save();
}
