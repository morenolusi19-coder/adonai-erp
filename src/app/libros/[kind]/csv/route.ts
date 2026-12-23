import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { today } from "@/lib/money";
import { libroRows } from "@/lib/tax/libro";
import { legalRows } from "@/lib/tax/libro-legal";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { kind } = await params;
  if (kind !== "compra" && kind !== "venta") return NextResponse.json({ error: "Libro no válido" }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const anio = Number(q.get("anio")) || Number(today().slice(0, 4));
  const mes = Number(q.get("mes")) || Number(today().slice(5, 7));
  if (mes < 1 || mes > 12 || anio < 2000 || anio > 2100) return NextResponse.json({ error: "Período no válido" }, { status: 400 });
  const rows = legalRows(await libroRows(u.companyId, kind, anio, mes));
  const compra = kind === "compra";

  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const n = (d: { toFixed: (x: number) => string } | null) => (d === null ? "" : d.toFixed(2).replace(".", ","));
  const head = ["Nº operación", "Fecha", "RIF", compra ? "Nombre o razón social del proveedor" : "Nombre o razón social del cliente",
    compra ? "Nº comprobante retención IVA" : "Nº comprobante retención recibido", "Nº factura", "Nº control", "Nº nota débito", "Nº nota crédito",
    "Tipo de transacción", "Nº factura afectada", compra ? "Total compras incluyendo IVA" : "Total ventas incluyendo IVA",
    compra ? "Compras exentas o sin derecho a crédito fiscal" : "Ventas no gravadas o exentas", "Base imponible", "% Alícuota", "Impuesto IVA",
    compra ? "IVA retenido por el comprador" : "IVA retenido por el cliente"];
  const lines = rows.map((r) => [r.op ?? "", r.first ? r.date.split("-").reverse().join("/") : "", r.first ? r.rif : "", r.first ? r.name : "", r.first ? r.voucher : "",
    r.first ? r.number : "", r.first ? r.control : "", r.first ? r.debitNote : "", r.first ? r.creditNote : "", r.first ? r.tipo : "", r.first ? r.affected : "",
    n(r.total), n(r.exempt), n(r.base), r.base.isZero() ? "" : n(r.pct), n(r.iva), n(r.retained)].map(esc).join(";"));
  // BOM + punto y coma + coma decimal: abre bien en Excel con configuración regional de Venezuela.
  return new NextResponse("\uFEFF" + [head.map(esc).join(";"), ...lines].join("\r\n"), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="libro-de-${compra ? "compras" : "ventas"}-${anio}-${String(mes).padStart(2, "0")}.csv"`,
  } });
}
