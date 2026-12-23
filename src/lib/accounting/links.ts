import { and, eq } from "drizzle-orm";
import type { Tx } from "@/db";
import { accountSettings, accounts } from "@/db/schema";
import { AccountingError } from "./engine";

/** Cuentas de enlace: clave → [nombre visible, código por defecto del plan base]. */
export const LINKS = {
  cxp: ["Cuentas por pagar proveedores", "2.1.01"],
  cxc: ["Cuentas por cobrar clientes", "1.1.03"],
  iva_credito: ["IVA crédito fiscal", "1.1.04"],
  iva_debito: ["IVA débito fiscal", "2.1.02"],
  ret_iva_por_enterar: ["Retenciones de IVA por enterar", "2.1.03"],
  ret_islr_por_enterar: ["Retenciones de ISLR por enterar", "2.1.04"],
  ret_iva_sufrida: ["Retenciones de IVA que nos practicaron", "1.1.05"],
  ret_islr_sufrida: ["Retenciones de ISLR a favor", "1.1.06"],
  igtf_por_pagar: ["IGTF por pagar", "2.1.06"],
  resultados_acumulados: ["Resultados acumulados (destino del cierre)", "3.1.03"],
  nomina_gasto_sueldos: ["Nómina: gasto de sueldos y bonos", "6.1.01"],
  nomina_gasto_aportes: ["Nómina: gasto de aportes patronales", "6.1.10"],
  nomina_por_pagar: ["Nómina: sueldos netos por pagar", "2.1.05"],
  nomina_retenciones: ["Nómina: retenciones y aportes por pagar (IVSS, RPE, FAOV, INCES)", "2.1.08"],
  nomina_gasto_provision: ["Nómina: gasto de prestaciones y beneficios", "6.1.11"],
  nomina_provision: ["Nómina: provisiones laborales por pagar", "2.1.09"],
  inv_inventario: ["Inventario: cuenta de inventarios", "1.1.07"],
  inv_costo_ventas: ["Inventario: costo de mercancía vendida", "5.1.01"],
  inv_ajustes: ["Inventario: mermas y ajustes", "6.1.12"],
  gasto_igtf: ["Gasto por IGTF en pagos en divisas", "6.1.09"],
} as const;
export type LinkKey = keyof typeof LINKS;

/** Resuelve cada enlace: primero lo configurado; si falta, la cuenta con el código por defecto. */
export async function resolveLinks(tx: Tx, companyId: string) {
  const saved = await tx.select().from(accountSettings).where(eq(accountSettings.companyId, companyId));
  const out = {} as Record<LinkKey, string | null>;
  for (const key of Object.keys(LINKS) as LinkKey[]) {
    const s = saved.find((r) => r.key === key);
    if (s) { out[key] = s.accountId; continue; }
    const [a] = await tx.select({ id: accounts.id }).from(accounts)
      .where(and(eq(accounts.companyId, companyId), eq(accounts.code, LINKS[key][1])));
    out[key] = a?.id ?? null;
  }
  return out;
}

export async function requireLinks(tx: Tx, companyId: string, keys: LinkKey[]) {
  const all = await resolveLinks(tx, companyId);
  for (const k of keys) {
    if (!all[k]) throw new AccountingError(`Falta configurar la cuenta de enlace «${LINKS[k][0]}» en Configuración.`);
  }
  return all as Record<LinkKey, string>;
}
