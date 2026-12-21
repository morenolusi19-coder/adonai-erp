import Decimal from "decimal.js";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts } from "@/db/schema";
import { D } from "@/lib/money";
import { totalsByAccount } from "./reports";

type AT = "activo" | "pasivo" | "patrimonio" | "ingreso" | "costo" | "gasto";
const DEBIT: AT[] = ["activo", "costo", "gasto"];
type Acc = typeof accounts.$inferSelect;
type Totals = Awaited<ReturnType<typeof totalsByAccount>>;

export type Item =
  | { k: "title"; label: string }
  | { k: "row"; code: string; name: string; level: number; group: boolean; amounts: Decimal[] }
  | { k: "total"; label: string; amounts: Decimal[]; strong?: boolean }
  | { k: "check"; label: string; ok: boolean };
export type Statement = { title: string; subtitle: string; columns: string[]; items: Item[] };

const cmpCode = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? -1) - (y[i] ?? -1); if (d) return d; }
  return 0;
};

/** Suma de una sección del plan (por tipos de cuenta), con subtotales por cuenta de agrupación. Solo muestra lo que tiene saldo. */
function section(list: Acc[], cols: Totals[], types: AT[]) {
  const rel = list.filter((a) => types.includes(a.type)).sort((a, b) => cmpCode(a.code, b.code));
  const leaves = rel.filter((a) => a.postable);
  const own = (a: Acc, t: Totals) => {
    const x = t.get(a.id);
    if (!x) return D(0);
    const n = x.debit.minus(x.credit);
    return DEBIT.includes(a.type) ? n : n.negated();
  };
  const rows: Item[] = [];
  for (const a of rel) {
    const amounts = cols.map((t) => (a.postable ? own(a, t) : leaves.filter((l) => l.code.startsWith(a.code + ".")).reduce((s, l) => s.plus(own(l, t)), D(0))));
    if (amounts.every((x) => x.isZero())) continue;
    rows.push({ k: "row", code: a.code, name: a.name, level: a.code.split(".").length - 1, group: !a.postable, amounts });
  }
  const total = cols.map((t) => leaves.reduce((s, l) => s.plus(own(l, t)), D(0)));
  return { rows, total };
}

const sub = (a: Decimal[], b: Decimal[]) => a.map((x, i) => x.minus(b[i]));
const add = (a: Decimal[], b: Decimal[]) => a.map((x, i) => x.plus(b[i]));

/** Misma fecha un año antes (29 de febrero pasa a 28). */
export function shiftYear(d: string, by: number) {
  const y = Number(d.slice(0, 4)) + by, md = d.slice(5);
  return `${y}-${md === "02-29" ? "02-28" : md}`;
}

export async function resultsStatement(companyId: string, from: string, to: string, compare: boolean): Promise<Statement> {
  const list = await db.select().from(accounts).where(eq(accounts.companyId, companyId));
  const ranges = [[from, to], ...(compare ? [[shiftYear(from, -1), shiftYear(to, -1)]] : [])];
  const cols = await Promise.all(ranges.map(([f, t]) => totalsByAccount(companyId, f, t, { excludeClosing: true })));
  const I = section(list, cols, ["ingreso"]), C = section(list, cols, ["costo"]), G = section(list, cols, ["gasto"]);
  const gross = sub(I.total, C.total), net = sub(gross, G.total);
  return {
    title: "Estado de resultados", subtitle: `Del ${from} al ${to}`,
    columns: ranges.map(([f, t]) => `${f} a ${t}`),
    items: [
      { k: "title", label: "Ingresos" }, ...I.rows, { k: "total", label: "Total ingresos", amounts: I.total },
      { k: "title", label: "Costos" }, ...C.rows, { k: "total", label: "Total costos", amounts: C.total },
      { k: "total", label: "Utilidad bruta", amounts: gross, strong: true },
      { k: "title", label: "Gastos" }, ...G.rows, { k: "total", label: "Total gastos", amounts: G.total },
      { k: "total", label: "Utilidad o pérdida neta del período", amounts: net, strong: true },
    ],
  };
}

export async function balanceStatement(companyId: string, to: string, compare: boolean): Promise<Statement> {
  const list = await db.select().from(accounts).where(eq(accounts.companyId, companyId));
  const dates = [to, ...(compare ? [shiftYear(to, -1)] : [])];
  const cols = await Promise.all(dates.map((d) => totalsByAccount(companyId, "1900-01-01", d)));
  const A = section(list, cols, ["activo"]), P = section(list, cols, ["pasivo"]), E = section(list, cols, ["patrimonio"]);
  // Resultado de ejercicios aún sin cerrar: ingresos − costos − gastos acumulados (los cierres ya lo trasladaron a patrimonio).
  const result = sub(sub(section(list, cols, ["ingreso"]).total, section(list, cols, ["costo"]).total), section(list, cols, ["gasto"]).total);
  const equity = add(E.total, result);
  const pe = add(P.total, equity);
  return {
    title: "Balance general", subtitle: `Al ${to}`, columns: dates,
    items: [
      { k: "title", label: "Activo" }, ...A.rows, { k: "total", label: "Total activo", amounts: A.total, strong: true },
      { k: "title", label: "Pasivo" }, ...P.rows, { k: "total", label: "Total pasivo", amounts: P.total },
      { k: "title", label: "Patrimonio" }, ...E.rows,
      { k: "row", code: "", name: "Resultado del ejercicio (sin cerrar)", level: 1, group: false, amounts: result },
      { k: "total", label: "Total patrimonio", amounts: equity },
      { k: "total", label: "Total pasivo y patrimonio", amounts: pe, strong: true },
      { k: "check", label: "Activo = Pasivo + Patrimonio", ok: A.total.every((x, i) => x.equals(pe[i])) },
    ],
  };
}

export function statementCsv(s: Statement) {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const n = (d: Decimal) => d.toFixed(2).replace(".", ",");
  const out = [[s.title], [s.subtitle], ["Código", "Cuenta", ...s.columns]].map((r) => r.map(esc).join(";"));
  for (const i of s.items) {
    if (i.k === "title") out.push([esc(""), esc(i.label.toUpperCase())].join(";"));
    else if (i.k === "row") out.push([esc(i.code), esc("  ".repeat(i.level) + i.name), ...i.amounts.map(n)].join(";"));
    else if (i.k === "total") out.push([esc(""), esc(i.label), ...i.amounts.map(n)].join(";"));
  }
  return "\uFEFF" + out.join("\r\n");
}
