import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { db } from "@/db";
import { companies, taxDocuments, thirdParties } from "@/db/schema";
import { retentionPdf } from "@/lib/pdf/retention";
import { TIPO_LABEL } from "@/lib/tax/libro";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string; tipo: string }> }) {
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { id, tipo } = await params;
  if ((tipo !== "iva" && tipo !== "islr") || !/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });

  const [r] = await db.select({ d: taxDocuments, p: thirdParties }).from(taxDocuments)
    .innerJoin(thirdParties, eq(thirdParties.id, taxDocuments.partyId))
    .where(and(eq(taxDocuments.id, id), eq(taxDocuments.companyId, u.companyId)));
  const voucher = tipo === "iva" ? r?.d.ivaVoucher : r?.d.islrVoucher;
  if (!r || !voucher || r.d.kind !== "compra") return NextResponse.json({ error: "Este documento no tiene comprobante de retención." }, { status: 404 });
  const [co] = await db.select().from(companies).where(eq(companies.id, u.companyId));
  const d = r.d, n = Number;
  const bases = n(d.baseGeneral) + n(d.baseReducida) + n(d.baseLujo) + n(d.exento);
  const iva = n(d.ivaGeneral) + n(d.ivaReducida) + n(d.ivaLujo);
  const taxable = n(d.baseGeneral) + n(d.baseReducida) + n(d.baseLujo);

  const pdf = await retentionPdf({
    tipo, voucher, issueDate: d.createdAt.toISOString().slice(0, 10), period: d.date.slice(0, 7),
    agent: { name: co.name, rif: co.rif, address: co.address }, subject: { name: r.p.name, rif: r.p.rif, address: r.p.address, email: r.p.email },
    doc: {
      type: TIPO_LABEL[d.docType], date: d.date, number: d.number, control: d.controlNumber, affected: d.affectedNumber ?? "",
      total: n(d.total), exento: n(d.exento), base: taxable, iva, ivaPct: taxable > 0 ? Math.round((iva / taxable) * 10000) / 100 : 0, ivaRet: n(d.ivaRetenido),
      islrPct: n(d.islrRetPct), islrBase: bases, sustraendo: n(d.islrSustraendo), islrRet: n(d.islrRetenido), concept: d.concept,
    },
  });
  return new NextResponse(Buffer.from(pdf), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="retencion-${tipo}-${voucher}.pdf"`,
  } });
}
