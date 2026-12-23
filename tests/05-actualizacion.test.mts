import { and, eq, sql } from "drizzle-orm";
import { db } from "./src/db/index";
import * as S from "./src/db/schema";
import { initializeDatabase, pendingTables } from "./src/db/bootstrap";
import { seedChart } from "./src/lib/accounting/chart";
import { Redirect } from "./src/stubs/nav";
import { applyDatabaseUpdates } from "./src/actions/maintenance";

await initializeDatabase();
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log(c ? "  ok  " : "  FAIL", m); };
const run = (q: string) => db.execute(sql.raw(q));

console.log("Actualizar una base de una versión anterior");
const [co] = await db.insert(S.companies).values({ name: "ADONAI", rif: "J-12345678-9" }).returning();
const [user] = await db.insert(S.users).values({ username: "admin", name: "A", passwordHash: "x" }).returning();
await db.insert(S.fiscalParams).values({ companyId: co.id, utValue: "43" });
await db.transaction((tx) => seedChart(tx, co.id));
(globalThis as any).__user = { id: user.id, companyId: co.id, role: "admin", name: "A", email: "" };
const [party] = await db.insert(S.thirdParties).values({ companyId: co.id, rif: "J123456789", name: "Proveedor previo", category: "proveedor" }).returning();
const [gasto] = await db.select().from(S.accounts).where(and(eq(S.accounts.companyId, co.id), eq(S.accounts.code, "6.1.05")));
await db.insert(S.taxDocuments).values({ companyId: co.id, kind: "compra", docType: "factura", date: "2026-10-05", partyId: party.id, number: "PREVIA-1", accountId: gasto.id, total: "1160.00", ivaVoucher: "20261000000003" });

// Se deja la base como estaba antes de esta versión: sin tablas nuevas, sin columnas nuevas y sin cuentas nuevas.
for (const t of ["open_item_compensations", "inventory_movements", "inventory_items", "payroll_lines", "payroll_runs", "payroll_provisions", "employees", "payroll_params", "depreciation_lines", "depreciation_runs", "fixed_assets", "login_attempts"]) await run(`DROP TABLE IF EXISTS ${t}`);
await run("ALTER TABLE fiscal_params DROP COLUMN voucher_seq_mode");
await run("ALTER TABLE third_parties DROP COLUMN email");
await db.delete(S.accounts).where(and(eq(S.accounts.companyId, co.id), sql`${S.accounts.code} in ('2.1.08','2.1.09','6.1.10','6.1.11','6.1.12')`));
const before = await pendingTables();
ok(before.includes("employees") && before.includes("inventory_items") && before.includes("open_item_compensations") && before.includes("fiscal_params.voucher_seq_mode") && before.includes("third_parties.email"), `detecta lo pendiente: ${before.length} elementos`);

let url: string | null = null;
try { await applyDatabaseUpdates(); } catch (e) { if (e instanceof Redirect) url = decodeURIComponent(e.url); else throw e; }
ok(/ok=Base actualizada/.test(url ?? ""), `actualización aplicada → ${url}`);
ok((await pendingTables()).length === 0, "después de actualizar no queda nada pendiente");
const accs = await db.select({ c: S.accounts.code }).from(S.accounts).where(eq(S.accounts.companyId, co.id));
ok(accs.length === 52 && ["2.1.08", "2.1.09", "6.1.10", "6.1.11", "6.1.12"].every((c) => accs.some((a) => a.c === c)), "se agregaron las cuentas base nuevas (nómina e inventario)");
const [pp] = await db.select().from(S.thirdParties).where(eq(S.thirdParties.id, party.id));
const [dd] = await db.select().from(S.taxDocuments).where(eq(S.taxDocuments.number, "PREVIA-1"));
ok(pp.name === "Proveedor previo" && pp.email === "" && dd.ivaVoucher === "20261000000003" && dd.total === "1160.00", "los datos anteriores siguen intactos y las columnas nuevas toman su valor por defecto");
const [fp] = await db.select().from(S.fiscalParams).where(eq(S.fiscalParams.companyId, co.id));
ok(fp.voucherSeqMode === "continuo" && fp.utValue === "43.0000", "la configuración fiscal conserva su valor y la numeración queda en modo continuo");
const nAcc = await db.select().from(S.accounts).where(eq(S.accounts.companyId, co.id));
url = null; try { await applyDatabaseUpdates(); } catch (e) { if (e instanceof Redirect) url = decodeURIComponent(e.url); else throw e; }
ok(/ya estaba al día/.test(url ?? "") && (await db.select().from(S.accounts).where(eq(S.accounts.companyId, co.id))).length === nAcc.length, "repetir la actualización es seguro");
(globalThis as any).__user = { ...(globalThis as any).__user, role: "contador" };
url = null; try { await applyDatabaseUpdates(); } catch (e) { if (e instanceof Redirect) url = decodeURIComponent(e.url); else throw e; }
ok(/Solo un administrador/.test(url ?? ""), "solo un administrador puede actualizar la base");

console.log(`\n${pass} correctas, ${fail} fallidas`);
process.exit(fail ? 1 : 0);
