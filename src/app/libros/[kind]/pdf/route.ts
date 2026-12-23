import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { getSessionUser } from "@/lib/session";
import { today } from "@/lib/money";
import { libroRows } from "@/lib/tax/libro";
import { legalRows } from "@/lib/tax/libro-legal";
import { libroPdf } from "@/lib/pdf/libro";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { kind } = await params;
  if (kind !== "compra" && kind !== "venta") return NextResponse.json({ error: "Libro no válido" }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const year = Number(q.get("anio")) || Number(today().slice(0, 4)), month = Number(q.get("mes")) || Number(today().slice(5, 7));
  const folio = Math.max(1, Math.min(9999, Number(q.get("folio")) || 1));
  if (month < 1 || month > 12 || year < 2000 || year > 2100) return NextResponse.json({ error: "Período no válido" }, { status: 400 });
  const [co] = await db.select().from(companies).where(eq(companies.id, u.companyId));
  const rows = legalRows(await libroRows(u.companyId, kind, year, month));
  const pdf = await libroPdf({ kind, company: { name: co.name, rif: co.rif, address: co.address }, year, month, rows, folioStart: folio });
  return new NextResponse(Buffer.from(pdf), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="libro-de-${kind === "compra" ? "compras" : "ventas"}-${year}-${String(month).padStart(2, "0")}.pdf"`,
  } });
}
