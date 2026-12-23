import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { LOGO_PNG_BASE64, LOGO_RATIO } from "./logo";

const nf = new Intl.NumberFormat("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const INK = rgb(0.1, 0.12, 0.12), MUTED = rgb(0.38, 0.42, 0.4), RULE = rgb(0.6, 0.63, 0.62), SHADE = rgb(0.92, 0.94, 0.93);

export type PayslipData = {
  company: { name: string; rif: string; address: string };
  employee: { name: string; idNumber: string; position: string; hireDate: string; monthlySalary: number };
  run: { number: string; kind: string; periodStart: string; periodEnd: string; paymentDate: string };
  line: { nominalDays: number; mondays: number; salary: number; salaryBonus: number; nonSalaryBonus: number; gross: number; ivssWorker: number; rpeWorker: number; faovWorker: number; islrWorker: number; deductions: number; net: number };
};

/** Recibos de pago de sueldo (uno por página, tamaño carta). */
export async function payslipPdf(list: PayslipData[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));
  const W = 612, H = 792, M = 42;
  const fit = (s: string, f: PDFFont, size: number, max: number) => { let t = s; while (t.length > 1 && f.widthOfTextAtSize(t, size) > max) t = t.slice(0, -1); return t.length < s.length ? t.slice(0, -1) + "…" : t; };

  for (const d of list) {
    const p = pdf.addPage([W, H]);
    const put = (s: string, x: number, y: number, o: { size?: number; bold?: boolean; right?: boolean; max?: number; color?: ReturnType<typeof rgb> } = {}) => {
      const f = o.bold ? bold : reg, size = o.size ?? 9, t = o.max ? fit(s, f, size, o.max) : s;
      p.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y, size, font: f, color: o.color ?? INK });
    };
    const rule = (y: number, t = 0.5) => p.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: t, color: RULE });
    const lh = 36; p.drawImage(logo, { x: M, y: H - M - lh, width: lh / LOGO_RATIO, height: lh });
    put("RECIBO DE PAGO", W - M, H - M - 8, { size: 15, bold: true, right: true });
    put(`Nómina ${d.run.number}`, W - M, H - M - 22, { size: 9, right: true, color: MUTED });
    put(d.company.name, M, H - M - 54, { size: 10, bold: true, max: 360 });
    put(`RIF ${d.company.rif}${d.company.address ? " · " + d.company.address : ""}`, M, H - M - 66, { size: 8, color: MUTED, max: W - 2 * M });
    rule(H - M - 76, 1);

    let y = H - M - 96;
    const pair = (label: string, value: string, x: number, yy: number) => { put(label, x, yy, { size: 7.5, color: MUTED }); put(value, x, yy - 11, { size: 9.5, bold: true, max: 240 }); };
    pair("Trabajador", d.employee.name, M, y); pair("Cédula", d.employee.idNumber, 330, y); pair("Cargo", d.employee.position || "—", 450, y);
    y -= 32;
    pair("Período", `${d.run.periodStart} al ${d.run.periodEnd} (${d.run.kind})`, M, y); pair("Fecha de pago", d.run.paymentDate, 330, y); pair("Fecha de ingreso", d.employee.hireDate, 450, y);
    y -= 32;
    pair("Salario mensual", nf.format(d.employee.monthlySalary), M, y); pair("Días del período", String(d.line.nominalDays), 330, y);
    rule(y - 14);

    const section = (title: string, rows: [string, number][], total: [string, number], top: number) => {
      p.drawRectangle({ x: M, y: top - 4, width: W - 2 * M, height: 16, color: SHADE });
      put(title, M + 6, top, { size: 8.5, bold: true }); put("Monto (Bs.)", W - M - 6, top, { size: 8.5, bold: true, right: true });
      let yy = top - 18;
      for (const [label, v] of rows) { if (v === 0) continue; put(label, M + 6, yy, { size: 9, max: 380 }); put(nf.format(v), W - M - 6, yy, { size: 9, right: true }); yy -= 14; }
      rule(yy + 8); yy -= 6;
      put(total[0], M + 6, yy, { size: 9.5, bold: true }); put(nf.format(total[1]), W - M - 6, yy, { size: 9.5, bold: true, right: true });
      return yy - 22;
    };
    y = section("ASIGNACIONES", [["Sueldo del período", d.line.salary], ["Bono salarial", d.line.salaryBonus], ["Bono no salarial", d.line.nonSalaryBonus]], ["Total asignaciones", d.line.gross], y - 40);
    y = section("DEDUCCIONES", [[`Seguro social obligatorio (IVSS)${d.line.mondays ? ` · ${d.line.mondays} lunes` : ""}`, d.line.ivssWorker], ["Régimen prestacional de empleo (paro forzoso)", d.line.rpeWorker], ["Ley del Régimen Prestacional de Vivienda y Hábitat (FAOV)", d.line.faovWorker], ["Impuesto sobre la renta", d.line.islrWorker]], ["Total deducciones", d.line.deductions], y);

    p.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 26, color: SHADE });
    put("NETO A PAGAR", M + 6, y + 2, { size: 11, bold: true }); put(nf.format(d.line.net), W - M - 6, y + 2, { size: 12, bold: true, right: true });
    p.drawLine({ start: { x: W - M - 120, y: y - 9 }, end: { x: W - M - 6, y: y - 9 }, thickness: 0.6, color: INK });
    p.drawLine({ start: { x: W - M - 120, y: y - 11.5 }, end: { x: W - M - 6, y: y - 11.5 }, thickness: 0.6, color: INK });

    p.drawLine({ start: { x: M, y: 130 }, end: { x: M + 200, y: 130 }, thickness: 0.5, color: RULE });
    put("Recibí conforme (firma y fecha)", M, 118, { size: 8, color: MUTED });
    put("Recibo generado por el sistema. Conserve este comprobante.", W / 2, 70, { size: 7.5, color: MUTED });
  }
  return pdf.save();
}
