import { and, asc, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { accounts, companies, fiscalParams, thirdParties } from "@/db/schema";
import { requireUser, WRITERS } from "@/lib/session";
import type { Rates } from "./calc";

export async function loadFormData(kind: "compra" | "venta") {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect(kind === "compra" ? "/compras" : "/ventas");
  const [co] = await db.select({ t: companies.taxpayerType }).from(companies).where(eq(companies.id, u.companyId));
  const [fp] = await db.select().from(fiscalParams).where(eq(fiscalParams.companyId, u.companyId));
  const parties = (await db.select().from(thirdParties).where(and(eq(thirdParties.companyId, u.companyId),
    inArray(thirdParties.category, kind === "compra" ? ["proveedor", "ambos"] : ["cliente", "ambos"]))).orderBy(asc(thirdParties.name)))
    .map((p) => ({ id: p.id, rif: p.rif, name: p.name, retIvaPct: p.retIvaPct, retIslrPct: Number(p.retIslrPct), personType: p.personType }));
  const accs = await db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts).where(and(
    eq(accounts.companyId, u.companyId), eq(accounts.postable, true), eq(accounts.active, true),
    inArray(accounts.type, kind === "compra" ? ["gasto", "costo", "activo"] : ["ingreso"]))).orderBy(asc(accounts.code));
  const rates: Rates = {
    general: Number(fp?.ivaGeneral ?? 16), reducida: Number(fp?.ivaReducida ?? 8), lujo: Number(fp?.ivaLujo ?? 15),
    igtf: Number(fp?.igtf ?? 3), ut: Number(fp?.utValue ?? 0), sustraendoFactor: Number(fp?.sustraendoFactor ?? 83.3334),
  };
  return { parties, accounts: accs, rates, taxpayerType: co.t };
}
