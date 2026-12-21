import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { taxDocuments, thirdParties } from "@/db/schema";
import { D } from "@/lib/money";

export type LibroRow = Awaited<ReturnType<typeof libroRows>>[number];

export async function libroRows(companyId: string, kind: "compra" | "venta", year: number, month: number) {
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const to = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return db.select({ doc: taxDocuments, rif: thirdParties.rif, name: thirdParties.name })
    .from(taxDocuments).innerJoin(thirdParties, eq(thirdParties.id, taxDocuments.partyId))
    .where(and(eq(taxDocuments.companyId, companyId), eq(taxDocuments.kind, kind), gte(taxDocuments.date, from), lte(taxDocuments.date, to)))
    .orderBy(asc(taxDocuments.date), asc(taxDocuments.createdAt));
}

/** Las notas de crédito restan; los documentos anulados no suman. */
export const sign = (r: LibroRow) => (r.doc.voided ? 0 : r.doc.docType === "nota_credito" ? -1 : 1);

const COLS = ["total", "exento", "baseGeneral", "ivaGeneral", "baseReducida", "ivaReducida", "baseLujo", "ivaLujo", "ivaRetenido", "islrRetenido"] as const;
export type Col = (typeof COLS)[number];
export const LIBRO_COLS = COLS;

export function libroTotals(rows: LibroRow[]) {
  const t = Object.fromEntries(COLS.map((c) => [c, D(0)])) as Record<Col, ReturnType<typeof D>>;
  for (const r of rows) for (const c of COLS) t[c] = t[c].plus(D(r.doc[c]).times(sign(r)));
  return t;
}

export const TIPO_LABEL = { factura: "Factura", nota_credito: "Nota de crédito", nota_debito: "Nota de débito" } as const;
