import { and, eq } from "drizzle-orm";
import type { Tx } from "@/db";
import { accounts } from "@/db/schema";

type T = "activo" | "pasivo" | "patrimonio" | "ingreso" | "costo" | "gasto";

/** Plan de cuentas base (adaptable). Las cuentas de agrupación se detectan solas por su código. */
export const BASE_CHART: [string, string, T][] = [
  ["1", "Activo", "activo"],
  ["1.1", "Activo corriente", "activo"],
  ["1.1.01", "Caja", "activo"],
  ["1.1.02", "Bancos", "activo"],
  ["1.1.03", "Cuentas por cobrar clientes", "activo"],
  ["1.1.04", "IVA crédito fiscal", "activo"],
  ["1.1.05", "Retenciones de IVA que nos practicaron", "activo"],
  ["1.1.06", "Retenciones de ISLR a favor", "activo"],
  ["1.1.07", "Inventarios", "activo"],
  ["1.2", "Activo no corriente", "activo"],
  ["1.2.01", "Propiedad, planta y equipo", "activo"],
  ["1.2.02", "Depreciación acumulada", "activo"],
  ["2", "Pasivo", "pasivo"],
  ["2.1", "Pasivo corriente", "pasivo"],
  ["2.1.01", "Cuentas por pagar proveedores", "pasivo"],
  ["2.1.02", "IVA débito fiscal", "pasivo"],
  ["2.1.03", "Retenciones de IVA por enterar", "pasivo"],
  ["2.1.04", "Retenciones de ISLR por enterar", "pasivo"],
  ["2.1.05", "Sueldos y prestaciones por pagar", "pasivo"],
  ["2.1.06", "IGTF por pagar", "pasivo"],
  ["2.1.07", "Impuesto sobre la renta por pagar", "pasivo"],
  ["2.1.08", "Retenciones y aportes de nómina por pagar", "pasivo"],
  ["2.1.09", "Provisiones laborales por pagar", "pasivo"],
  ["2.2", "Pasivo no corriente", "pasivo"],
  ["2.2.01", "Préstamos a largo plazo", "pasivo"],
  ["3", "Patrimonio", "patrimonio"],
  ["3.1", "Capital y reservas", "patrimonio"],
  ["3.1.01", "Capital social", "patrimonio"],
  ["3.1.02", "Reservas", "patrimonio"],
  ["3.1.03", "Resultados acumulados", "patrimonio"],
  ["4", "Ingresos", "ingreso"],
  ["4.1", "Ingresos operacionales", "ingreso"],
  ["4.1.01", "Ventas", "ingreso"],
  ["4.1.02", "Otros ingresos", "ingreso"],
  ["4.1.03", "Ganancia por diferencial cambiario", "ingreso"],
  ["5", "Costos", "costo"],
  ["5.1", "Costo de ventas", "costo"],
  ["5.1.01", "Costo de mercancía vendida", "costo"],
  ["6", "Gastos", "gasto"],
  ["6.1", "Gastos operativos", "gasto"],
  ["6.1.01", "Sueldos y salarios", "gasto"],
  ["6.1.02", "Alquileres", "gasto"],
  ["6.1.03", "Servicios públicos", "gasto"],
  ["6.1.04", "Honorarios profesionales", "gasto"],
  ["6.1.05", "Gastos de oficina", "gasto"],
  ["6.1.06", "Mantenimiento y reparaciones", "gasto"],
  ["6.1.07", "Depreciación", "gasto"],
  ["6.1.08", "Pérdida por diferencial cambiario", "gasto"],
  ["6.1.09", "Comisiones bancarias e IGTF", "gasto"],
  ["6.1.10", "Aportes patronales (IVSS, paro forzoso, FAOV, INCES)", "gasto"],
  ["6.1.11", "Prestaciones sociales y beneficios laborales", "gasto"],
  ["6.1.12", "Mermas y ajustes de inventario", "gasto"],
];

export const parentCode = (code: string) => (code.includes(".") ? code.slice(0, code.lastIndexOf(".")) : null);

export async function seedChart(tx: Tx, companyId: string) {
  const codes = new Set(BASE_CHART.map(([c]) => c));
  const hasChildren = new Set(BASE_CHART.map(([c]) => parentCode(c)).filter(Boolean) as string[]);
  const idByCode = new Map<string, string>();
  for (const [code, name, type] of BASE_CHART) { // el orden ya garantiza que el padre se inserta antes
    const p = parentCode(code);
    const [row] = await tx.insert(accounts).values({
      companyId, code, name, type, parentId: p && codes.has(p) ? idByCode.get(p) : null, postable: !hasChildren.has(code),
    }).onConflictDoNothing().returning({ id: accounts.id });
    if (row) idByCode.set(code, row.id);
    else {
      const [ex] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.companyId, companyId), eq(accounts.code, code)));
      if (ex) idByCode.set(code, ex.id);
    }
  }
}
