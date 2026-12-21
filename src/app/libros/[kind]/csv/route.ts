import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { today } from "@/lib/money";
import { libroRows, sign, TIPO_LABEL } from "@/lib/tax/libro";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const s = await auth();
  if (!s?.user?.companyId) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { kind } = await params;
  if (kind !== "compra" && kind !== "venta") return NextResponse.json({ error: "Libro no válido" }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const anio = Number(q.get("anio")) || Number(today().slice(0, 4));
  const mes = Number(q.get("mes")) || Number(today().slice(5, 7));
  const rows = await libroRows(s.user.companyId, kind, anio, mes);

  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const n = (v: string, m: number) => (Number(v) * m).toFixed(2).replace(".", ",");
  const head = ["Fecha", "RIF", kind === "compra" ? "Proveedor" : "Cliente", "Tipo", "Numero", "Control", "Factura afectada", "Estado", "Total", "Exento",
    "Base general", "IVA general", "Base reducida", "IVA reducido", "Base lujo", "IVA lujo", "IVA retenido", "Comprobante IVA", "ISLR retenido", "Comprobante ISLR"];
  const lines = rows.map((r) => {
    const d = r.doc, m = sign(r) || 1;
    return [d.date, r.rif, r.name, TIPO_LABEL[d.docType], d.number, d.controlNumber, d.affectedNumber ?? "", d.voided ? "ANULADO" : "",
      n(d.total, m), n(d.exento, m), n(d.baseGeneral, m), n(d.ivaGeneral, m), n(d.baseReducida, m), n(d.ivaReducida, m), n(d.baseLujo, m), n(d.ivaLujo, m),
      n(d.ivaRetenido, m), d.ivaVoucher ?? "", n(d.islrRetenido, m), d.islrVoucher ?? ""].map(esc).join(";");
  });
  // BOM + punto y coma + coma decimal: abre bien en Excel con configuración regional de Venezuela.
  const body = "\uFEFF" + [head.map(esc).join(";"), ...lines].join("\r\n");
  return new NextResponse(body, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="libro-de-${kind === "compra" ? "compras" : "ventas"}-${anio}-${String(mes).padStart(2, "0")}.csv"`,
  } });
}
