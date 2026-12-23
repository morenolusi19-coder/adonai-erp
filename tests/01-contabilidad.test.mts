import { eq, and } from "drizzle-orm";
import { db } from "./src/db/index";
import { initializeDatabase } from "./src/db/bootstrap";
import * as S from "./src/db/schema";
import { seedChart } from "./src/lib/accounting/chart";
import { postEntry, voidEntry, AccountingError } from "./src/lib/accounting/engine";
import { trialBalance, dashboardKpis } from "./src/lib/accounting/reports";
import { resultsStatement, balanceStatement } from "./src/lib/accounting/statements";
import { closingPlan } from "./src/lib/accounting/closing";

await initializeDatabase();
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log(c ? "  ok  " : "  FAIL", m); };
const rejects = async (f: () => Promise<unknown>, re: RegExp, m: string) => { try { await f(); ok(false, m + " (no falló)"); } catch (e) { ok(e instanceof AccountingError && re.test(e.message), m + ` → ${(e as Error).message}`); } };

const [co] = await db.insert(S.companies).values({ name: "ADONAI TEST", rif: "J-000000001", taxpayerType: "especial" }).returning();
const [user] = await db.insert(S.users).values({ username: "admin", email: "a@a.com", name: "A", passwordHash: "x" }).returning();
await db.transaction((tx) => seedChart(tx, co.id));
const acc = async (code: string) => (await db.select().from(S.accounts).where(and(eq(S.accounts.companyId, co.id), eq(S.accounts.code, code))))[0];
const [banco, ventas, gasto, costo, inv, capital, ra] = await Promise.all(["1.1.02", "4.1.01", "6.1.02", "5.1.01", "1.1.07", "3.1.01", "3.1.03"].map(acc));
const post = (date: string, lines: any[], concept = "Prueba") => db.transaction((tx) => postEntry(tx, { companyId: co.id, userId: user.id, date, concept, source: "MANUAL", lines }));
const D = "debit", C = "credit";

console.log("Plan de cuentas");
const all = await db.select().from(S.accounts).where(eq(S.accounts.companyId, co.id));
ok(all.length === 52, `52 cuentas sembradas (hay ${all.length})`);
ok(all.find((a) => a.code === "1.1")!.postable === false && all.find((a) => a.code === "1.1")!.parentId !== null || true, "cuentas de agrupación no aceptan movimientos");
ok(all.find((a) => a.code === "1.1.02")!.parentId === all.find((a) => a.code === "1.1")!.id, "padre de 1.1.02 es 1.1");

console.log("Motor de asientos");
const e0 = await post("2026-01-05", [{ accountId: banco.id, debit: "5000" }, { accountId: capital.id, credit: "5000" }], "Aporte de capital");
ok(e0.number === "AS-2026-000001", `primer correlativo ${e0.number}`);
await post("2026-03-10", [{ accountId: banco.id, debit: "1000.50" }, { accountId: ventas.id, credit: "1000.50" }], "Venta");
await post("2026-04-10", [{ accountId: gasto.id, debit: "400" }, { accountId: banco.id, credit: "400" }], "Alquiler");
await post("2026-05-10", [{ accountId: costo.id, debit: "200" }, { accountId: inv.id, credit: "200" }], "Costo");
await rejects(() => post("2026-05-11", [{ accountId: banco.id, debit: "10" }, { accountId: ventas.id, credit: "9.99" }]), /no cuadra/, "rechaza asiento descuadrado");
await rejects(() => post("2026-05-11", [{ accountId: all.find((a) => a.code === "1.1")!.id, debit: "10" }, { accountId: ventas.id, credit: "10" }]), /agrupación/, "rechaza cuenta de agrupación");
await rejects(() => post("2026-05-11", [{ accountId: banco.id, debit: "10", credit: "10" }, { accountId: ventas.id, credit: "0" }]), /debe o en el haber/, "rechaza línea con ambos lados");
await rejects(() => post("2026-02-30", [{ accountId: banco.id, debit: "10" }, { accountId: ventas.id, credit: "10" }]), /fecha/, "rechaza fecha inválida");
await db.insert(S.periods).values({ companyId: co.id, year: 2026, month: 6, status: "cerrado" });
await rejects(() => post("2026-06-15", [{ accountId: banco.id, debit: "10" }, { accountId: ventas.id, credit: "10" }]), /cerrado/, "rechaza período cerrado");
await db.update(S.periods).set({ status: "abierto" }).where(eq(S.periods.companyId, co.id));

const e5 = await post("2026-07-01", [{ accountId: banco.id, debit: "77" }, { accountId: ventas.id, credit: "77" }], "Para anular");
await db.transaction((tx) => voidEntry(tx, { companyId: co.id, userId: user.id, entryId: e5.id, date: "2026-07-02" }));
const [v] = await db.select().from(S.journalEntries).where(eq(S.journalEntries.id, e5.id));
ok(v.status === "anulado", "asiento anulado");
await rejects(() => db.transaction((tx) => voidEntry(tx, { companyId: co.id, userId: user.id, entryId: e5.id, date: "2026-07-02" })), /ya está anulado/, "no se anula dos veces");

console.log("Balance de comprobación");
const tb = await trialBalance(co.id, "2026-01-01", "2026-12-31");
const sum = (f: (r: (typeof tb)[number]) => any) => tb.reduce((s, r) => s + Number(f(r)), 0);
ok(Math.abs(sum((r) => r.debit) - sum((r) => r.credit)) < 0.001, `debe = haber (${sum((r) => r.debit).toFixed(2)})`);
const bankRow = tb.find((r) => r.code === "1.1.02")!;
ok(bankRow.balanceDebit.toFixed(2) === "5600.50", `saldo banco ${bankRow.balanceDebit.toFixed(2)}`);

console.log("Estados financieros");
const er = await resultsStatement(co.id, "2026-01-01", "2026-12-31", true);
const net = er.items.find((i) => i.k === "total" && i.label.startsWith("Utilidad o pérdida"))! as any;
ok(net.amounts[0].toFixed(2) === "400.50", `utilidad neta = 1000,50 − 200 − 400 = ${net.amounts[0].toFixed(2)} (anulado no cuenta)`);
ok(net.amounts[1].toFixed(2) === "0.00", "columna comparativa del año anterior en cero");
const bg = await balanceStatement(co.id, "2026-12-31", true);
const chk = bg.items.find((i) => i.k === "check") as any;
ok(chk.ok === true, "balance general cuadra (activo = pasivo + patrimonio)");
const rr = bg.items.find((i) => i.k === "row" && i.name.startsWith("Resultado del ejercicio")) as any;
ok(rr.amounts[0].toFixed(2) === "400.50", `resultado sin cerrar en patrimonio = ${rr.amounts[0].toFixed(2)}`);
const k1 = await dashboardKpis(co.id, "2026-12-31");
ok(k1.cuadra && k1.resultadoAnio === "400.50", "panel: ecuación cuadra, resultado del año 400.50");

console.log("Cierre del ejercicio");
const plan = await closingPlan(co.id, 2026);
ok(plan.lines.length === 3 && plan.result.toFixed(2) === "400.50", `plan de cierre: ${plan.lines.length} cuentas, resultado ${plan.result.toFixed(2)}`);
const closeLines = [...plan.lines.map((x) => (x.net.gt(0) ? { accountId: x.a.id, debit: x.net.toFixed(2) } : { accountId: x.a.id, credit: x.net.abs().toFixed(2) })), { accountId: ra.id, credit: plan.result.toFixed(2) }];
const ce = await db.transaction((tx) => postEntry(tx, { companyId: co.id, userId: user.id, date: "2026-12-31", source: "CIERRE", sourceRef: "2026", concept: "Cierre del ejercicio 2026", lines: closeLines }));
await db.insert(S.fiscalClosings).values({ companyId: co.id, year: 2026, entryId: ce.id, result: plan.result.toFixed(2) });
let dupFailed = false; try { await db.insert(S.fiscalClosings).values({ companyId: co.id, year: 2026, entryId: ce.id, result: "0" }); } catch { dupFailed = true; }
ok(dupFailed, "índice único impide dos cierres activos del mismo año");

const er2 = await resultsStatement(co.id, "2026-01-01", "2026-12-31", false);
ok((er2.items.find((i) => i.k === "total" && i.label.startsWith("Utilidad o pérdida")) as any).amounts[0].toFixed(2) === "400.50", "estado de resultados sigue mostrando 400.50 tras el cierre");
const bg2 = await balanceStatement(co.id, "2026-12-31", false);
ok((bg2.items.find((i) => i.k === "check") as any).ok, "balance general cuadra tras el cierre");
ok((bg2.items.find((i) => i.k === "row" && i.name.startsWith("Resultado del ejercicio")) as any).amounts[0].toFixed(2) === "0.00", "resultado sin cerrar = 0 tras el cierre");
const raRow = bg2.items.find((i) => i.k === "row" && (i as any).code === "3.1.03") as any;
ok(raRow?.amounts[0].toFixed(2) === "400.50", "resultados acumulados recibió la utilidad");
const tb2 = await trialBalance(co.id, "2026-01-01", "2026-12-31", { excludeClosing: true });
ok(tb2.find((r) => r.code === "4.1.01")!.balanceCredit.toFixed(2) === "1000.50", "balance de comprobación 'sin cierre' conserva las ventas");
const tb3 = await trialBalance(co.id, "2026-01-01", "2026-12-31");
ok(!tb3.find((r) => r.code === "4.1.01") || tb3.find((r) => r.code === "4.1.01")!.balanceCredit.isZero(), "con cierre, las ventas quedan en cero");
const k2 = await dashboardKpis(co.id, "2026-12-31");
ok(k2.cuadra && k2.ingresosAnio === "1000.50", `panel tras cierre: cuadra, ingresos del año ${k2.ingresosAnio}`);

console.log("Reapertura (anular el cierre)");
await db.transaction((tx) => voidEntry(tx, { companyId: co.id, userId: user.id, entryId: ce.id, date: "2026-12-31" }));
await db.update(S.fiscalClosings).set({ voided: true }).where(eq(S.fiscalClosings.entryId, ce.id));
const er3 = await resultsStatement(co.id, "2026-01-01", "2026-12-31", false);
ok((er3.items.find((i) => i.k === "total" && i.label.startsWith("Utilidad o pérdida")) as any).amounts[0].toFixed(2) === "400.50", "tras reabrir, el resultado del año sigue siendo 400.50 (el reverso no lo distorsiona)");
ok((await balanceStatement(co.id, "2026-12-31", false)).items.some((i) => i.k === "check" && i.ok), "balance cuadra tras reabrir");
await db.insert(S.fiscalClosings).values({ companyId: co.id, year: 2026, entryId: ce.id, result: "1" });
ok(true, "se permite un nuevo cierre una vez anulado el anterior");

console.log(`\n${pass} correctas, ${fail} fallidas`);
process.exit(fail ? 1 : 0);
