"use server";
import { and, eq, or } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, type Tx } from "@/db";
import { accounts, companies, fiscalParams, inventoryMovements, journalEntries, openItemCompensations, paymentAllocations, payments, taxDocuments, thirdParties } from "@/db/schema";
import { AccountingError, audit, postEntry, voidEntry, type LineInput } from "@/lib/accounting/engine";
import { requireLinks } from "@/lib/accounting/links";
import { issueVoucher, type VoucherMode } from "@/lib/tax/vouchers";
import { D, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";
import { computeDoc, type DocCalc, type Rates } from "@/lib/tax/calc";
import { TIPO_LABEL } from "@/lib/tax/libro";

const amount = z.string().default("0").refine((v) => { const d = D(v || 0); return !d.isNaN() && !d.isNegative() && d.decimalPlaces() <= 2; }, "Monto no válido (máximo 2 decimales).");

const schema = z.object({
  kind: z.enum(["compra", "venta"]),
  docType: z.enum(["factura", "nota_credito", "nota_debito"]),
  date: z.string(),
  partyId: z.string().uuid(),
  number: z.string().trim().min(1, "Indique el número del documento.").max(40),
  controlNumber: z.string().trim().min(1, "Indique el número de control.").max(40),
  affectedNumber: z.string().trim().max(40).optional(),
  accountId: z.string().uuid(),
  concept: z.string().trim().max(200).default(""),
  baseGeneral: amount, baseReducida: amount, baseLujo: amount, exento: amount, foreignPaid: amount,
  ivaRetPct: z.coerce.number().refine((v) => [0, 75, 100].includes(v), "La retención de IVA es 0, 75 o 100."),
  islrPct: z.coerce.number().min(0).max(100),
  applySustraendo: z.boolean().default(false),
  clientVoucher: z.string().trim().max(40).optional(),
});

type Result = { ok: true; kind: "compra" | "venta"; date: string } | { ok: false; error: string };

/** Debe/haber del documento según su naturaleza; la nota de crédito invierte el asiento. */
function buildLines(kind: "compra" | "venta", docType: string, c: DocCalc, accountId: string, L: Record<string, string>, memo: string): LineInput[] {
  const f = (d: DocCalc["iva"]) => d.toFixed(2);
  const lines: { accountId: string; debit?: string; credit?: string }[] = [];
  const add = (acc: string, side: "debit" | "credit", v: DocCalc["iva"]) => { if (v.gt(0)) lines.push({ accountId: acc, [side]: f(v) }); };
  if (kind === "compra") {
    add(accountId, "debit", c.bases); add(L.iva_credito, "debit", c.iva);
    add(L.cxp, "credit", c.payable); add(L.ret_iva_por_enterar, "credit", c.ivaRet); add(L.ret_islr_por_enterar, "credit", c.islrRet);
  } else {
    add(L.cxc, "debit", c.payable); add(L.ret_iva_sufrida, "debit", c.ivaRet); add(L.ret_islr_sufrida, "debit", c.islrRet);
    add(accountId, "credit", c.bases); add(L.iva_debito, "credit", c.iva); add(L.igtf_por_pagar, "credit", c.igtf);
  }
  return lines.map((l) => (docType === "nota_credito" ? { accountId: l.accountId, debit: l.credit, credit: l.debit, memo } : { ...l, memo }));
}

async function loadRates(tx: Tx, companyId: string): Promise<Rates> {
  const [fp] = await tx.select().from(fiscalParams).where(eq(fiscalParams.companyId, companyId));
  return {
    general: Number(fp?.ivaGeneral ?? 16), reducida: Number(fp?.ivaReducida ?? 8), lujo: Number(fp?.ivaLujo ?? 15),
    igtf: Number(fp?.igtf ?? 3), ut: Number(fp?.utValue ?? 0), sustraendoFactor: Number(fp?.sustraendoFactor ?? 83.3334),
  };
}

export async function registerDocument(raw: unknown): Promise<Result> {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) return { ok: false, error: "Su rol no permite registrar documentos." };
  const p = schema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const d = p.data;
  if (d.docType !== "factura" && !d.affectedNumber) return { ok: false, error: "Indique el número de la factura afectada." };

  try {
    await db.transaction(async (tx) => {
      const [company] = await tx.select().from(companies).where(eq(companies.id, u.companyId));
      const [party] = await tx.select().from(thirdParties).where(and(eq(thirdParties.id, d.partyId), eq(thirdParties.companyId, u.companyId)));
      if (!party) throw new AccountingError("El tercero no existe.");
      const okCat = d.kind === "compra" ? party.category !== "cliente" : party.category !== "proveedor";
      if (!okCat) throw new AccountingError(`${party.name} no está registrado como ${d.kind === "compra" ? "proveedor" : "cliente"}.`);

      const [acc] = await tx.select().from(accounts).where(and(eq(accounts.id, d.accountId), eq(accounts.companyId, u.companyId)));
      const accTypes = d.kind === "compra" ? ["gasto", "costo", "activo"] : ["ingreso"];
      if (!acc || !acc.postable || !acc.active || !accTypes.includes(acc.type)) {
        throw new AccountingError(d.kind === "compra" ? "Elija una cuenta de gasto, costo o activo que acepte movimientos." : "Elija una cuenta de ingreso que acepte movimientos.");
      }

      const [dup] = await tx.select({ id: taxDocuments.id }).from(taxDocuments).where(and(
        eq(taxDocuments.companyId, u.companyId), eq(taxDocuments.kind, d.kind), eq(taxDocuments.docType, d.docType),
        eq(taxDocuments.partyId, d.partyId), eq(taxDocuments.number, d.number)));
      if (dup) throw new AccountingError(`Ya existe el documento ${d.number} de ${party.name}.`);

      const rates = await loadRates(tx, u.companyId);
      const c = computeDoc(d.kind, { ...d }, rates);
      if (c.bases.lte(0)) throw new AccountingError("El documento no tiene montos.");
      if (d.kind === "compra" && d.ivaRetPct > 0 && company.taxpayerType !== "especial") {
        throw new AccountingError("Solo los contribuyentes especiales (agentes de retención) retienen IVA. Revise el tipo de contribuyente en Configuración.");
      }
      if (c.ivaRet.gt(c.iva)) throw new AccountingError("La retención de IVA no puede superar el IVA.");

      const L = await requireLinks(tx, u.companyId, d.kind === "compra"
        ? ["cxp", "iva_credito", "ret_iva_por_enterar", "ret_islr_por_enterar"]
        : ["cxc", "iva_debito", "ret_iva_sufrida", "ret_islr_sufrida", "igtf_por_pagar"]);

      // Comprobantes de retención (solo cuando la empresa retiene, es decir, en compras).
      let ivaVoucher: string | null = null, islrVoucher: string | null = null;
      const [fpv] = await tx.select({ m: fiscalParams.voucherSeqMode }).from(fiscalParams).where(eq(fiscalParams.companyId, u.companyId));
      const mode: VoucherMode = fpv?.m === "mensual" ? "mensual" : "continuo";
      if (d.kind === "compra" && c.ivaRet.gt(0)) ivaVoucher = await issueVoucher(tx, u.companyId, "iva", d.date, mode);
      if (d.kind === "compra" && c.islrRet.gt(0)) islrVoucher = await issueVoucher(tx, u.companyId, "islr", d.date, mode);
      // En ventas, el comprobante de IVA lo emite el cliente: se guarda el número que nos entregó.
      if (d.kind === "venta" && d.clientVoucher) ivaVoucher = d.clientVoucher;

      const label = `${TIPO_LABEL[d.docType]} ${d.kind === "compra" ? "de compra" : "de venta"} ${d.number}`;
      const entry = await postEntry(tx, {
        companyId: u.companyId, userId: u.id, date: d.date, source: d.kind === "compra" ? "CP" : "CV", sourceRef: d.number,
        concept: `${label} - ${party.name}`, lines: buildLines(d.kind, d.docType, c, d.accountId, L, d.concept || label),
      });

      const fx = (v: DocCalc["iva"]) => v.toFixed(2);
      const [doc] = await tx.insert(taxDocuments).values({
        companyId: u.companyId, kind: d.kind, docType: d.docType, date: d.date, partyId: d.partyId, number: d.number,
        controlNumber: d.controlNumber, affectedNumber: d.affectedNumber || null, accountId: d.accountId, concept: d.concept,
        baseGeneral: fx(c.bg), baseReducida: fx(c.br), baseLujo: fx(c.bl), exento: fx(c.ex),
        ivaGeneral: fx(c.ivaG), ivaReducida: fx(c.ivaR), ivaLujo: fx(c.ivaL),
        ivaRetPct: d.ivaRetPct, ivaRetenido: fx(c.ivaRet), islrRetPct: String(d.islrPct), islrRetenido: fx(c.islrRet), islrSustraendo: fx(c.islrRet.gt(0) ? c.sustraendo : D(0)),
        igtf: fx(c.igtf), total: fx(c.total), payable: fx(c.payable), ivaVoucher, islrVoucher, entryId: entry.id, createdBy: u.id,
      }).returning({ id: taxDocuments.id });
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "REGISTRAR", entity: "tax_documents", entityId: doc.id, detail: { kind: d.kind, number: d.number, entry: entry.number } });
    });
  } catch (err) {
    if (err instanceof AccountingError) return { ok: false, error: err.message };
    throw err;
  }
  revalidatePath(d.kind === "compra" ? "/compras" : "/ventas");
  revalidatePath("/diario");
  return { ok: true, kind: d.kind, date: d.date };
}

export async function voidDocument(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("id"));
  let kind: "compra" | "venta" = "compra";
  let error: string | null = null;
  if (!WRITERS.includes(u.role)) error = "Su rol no permite anular documentos.";
  else {
    try {
      await db.transaction(async (tx) => {
        const [doc] = await tx.select().from(taxDocuments).where(and(eq(taxDocuments.id, id), eq(taxDocuments.companyId, u.companyId))).for("update");
        if (!doc) throw new AccountingError("El documento no existe.");
        kind = doc.kind;
        if (doc.voided) throw new AccountingError("El documento ya está anulado.");
        if (!doc.entryId) throw new AccountingError("El documento no tiene asiento asociado.");
        const [allocation] = await tx.select({ id: paymentAllocations.id }).from(paymentAllocations)
          .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
          .where(and(eq(paymentAllocations.documentId, doc.id), eq(payments.companyId, u.companyId), eq(payments.voided, false))).limit(1);
        if (allocation) throw new AccountingError("El documento tiene pagos o cobros aplicados. Anule primero esos registros en Pagos y cobros.");
        const [compensation] = await tx.select({ id: openItemCompensations.id }).from(openItemCompensations)
          .where(and(eq(openItemCompensations.companyId, u.companyId), eq(openItemCompensations.voided, false),
            or(eq(openItemCompensations.creditDocumentId, doc.id), eq(openItemCompensations.debitDocumentId, doc.id)))).limit(1);
        if (compensation) throw new AccountingError("El documento participa en una compensacion activa. Anule primero la compensacion en Partidas abiertas.");
        const [inv] = await tx.select({ n: inventoryMovements.number }).from(inventoryMovements).where(and(eq(inventoryMovements.documentId, doc.id), eq(inventoryMovements.voided, false))).limit(1);
        if (inv) throw new AccountingError(`El documento tiene el movimiento de inventario ${inv.n}. Anúlelo primero en Inventario.`);
        const [orig] = await tx.select({ status: journalEntries.status }).from(journalEntries).where(eq(journalEntries.id, doc.entryId));
        if (orig?.status !== "anulado") await voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId: doc.entryId, date: today() });
        await tx.update(taxDocuments).set({ voided: true }).where(eq(taxDocuments.id, doc.id));
        await audit(tx, { companyId: u.companyId, userId: u.id, action: "ANULAR", entity: "tax_documents", entityId: doc.id, detail: { number: doc.number } });
      });
    } catch (err) { if (err instanceof AccountingError) error = err.message; else throw err; }
  }
  const base = kind === "compra" ? "/compras" : "/ventas";
  revalidatePath(base);
  redirect(error ? `${base}?error=${encodeURIComponent(error)}` : `${base}?ok=${encodeURIComponent("Documento anulado con su asiento de reverso.")}`);
}
