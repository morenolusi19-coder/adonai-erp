import { sql } from "drizzle-orm";
import {
  bigserial, boolean, check, date, index, integer, jsonb, numeric, pgEnum, pgTable,
  primaryKey, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["admin", "contador", "operador", "lector"]);
export const accountTypeEnum = pgEnum("account_type", ["activo", "pasivo", "patrimonio", "ingreso", "costo", "gasto"]);
export const periodStatusEnum = pgEnum("period_status", ["abierto", "cerrado"]);
export const entryStatusEnum = pgEnum("entry_status", ["contabilizado", "anulado"]);
export const taxpayerEnum = pgEnum("taxpayer_type", ["especial", "ordinario", "formal"]);
export const partyCategoryEnum = pgEnum("party_category", ["proveedor", "cliente", "ambos"]);

const money = (name: string) => numeric(name, { precision: 18, scale: 2 }).notNull().default("0");

// ── Empresas, usuarios y permisos ───────────────────────────────────────────
export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  rif: text("rif").notNull(),
  address: text("address").notNull().default(""),
  taxpayerType: taxpayerEnum("taxpayer_type").notNull().default("ordinario"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),
  email: text("email").unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const memberships = pgTable("memberships", {
  userId: uuid("user_id").notNull().references(() => users.id),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  role: roleEnum("role").notNull().default("lector"),
}, (t) => [primaryKey({ columns: [t.userId, t.companyId] })]);

// ── Parámetros fiscales y tasas ─────────────────────────────────────────────
export const fiscalParams = pgTable("fiscal_params", {
  companyId: uuid("company_id").primaryKey().references(() => companies.id),
  utValue: numeric("ut_value", { precision: 14, scale: 4 }).notNull().default("0"),
  ivaGeneral: numeric("iva_general", { precision: 5, scale: 2 }).notNull().default("16"),
  ivaReducida: numeric("iva_reducida", { precision: 5, scale: 2 }).notNull().default("8"),
  ivaLujo: numeric("iva_lujo", { precision: 5, scale: 2 }).notNull().default("15"),
  igtf: numeric("igtf", { precision: 5, scale: 2 }).notNull().default("3"),
  sustraendoFactor: numeric("sustraendo_factor", { precision: 12, scale: 4 }).notNull().default("83.3334"),
  /** Numeración de comprobantes de retención: "continuo" (un solo correlativo) o "mensual" (reinicia cada mes). */
  voucherSeqMode: text("voucher_seq_mode").notNull().default("continuo"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const exchangeRates = pgTable("exchange_rates", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  date: date("date", { mode: "string" }).notNull(),
  currency: text("currency").notNull().default("USD"),
  rate: numeric("rate", { precision: 18, scale: 6 }).notNull(),
}, (t) => [uniqueIndex("rates_unique").on(t.companyId, t.date, t.currency)]);

// ── Contabilidad ────────────────────────────────────────────────────────────
export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  type: accountTypeEnum("type").notNull(),
  parentId: uuid("parent_id"),
  postable: boolean("postable").notNull().default(true),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("accounts_code_unique").on(t.companyId, t.code)]);

export const costCenters = pgTable("cost_centers", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
}, (t) => [uniqueIndex("cc_unique").on(t.companyId, t.code)]);

export const periods = pgTable("periods", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  year: integer("year").notNull(),
  month: integer("month").notNull(),
  status: periodStatusEnum("status").notNull().default("abierto"),
  closedAt: timestamp("closed_at"),
}, (t) => [uniqueIndex("periods_unique").on(t.companyId, t.year, t.month)]);

export const journalEntries = pgTable("journal_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  number: text("number").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  periodId: uuid("period_id").notNull().references(() => periods.id),
  concept: text("concept").notNull(),
  /** Módulo que originó el asiento: MANUAL, CP (compras), CC (ventas), BANCO, NOMINA, ANULACION... */
  source: text("source").notNull().default("MANUAL"),
  sourceRef: text("source_ref"),
  status: entryStatusEnum("status").notNull().default("contabilizado"),
  reversalOf: uuid("reversal_of"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("entries_number_unique").on(t.companyId, t.number),
  index("entries_date_idx").on(t.companyId, t.date),
]);

export const journalLines = pgTable("journal_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id),
  accountId: uuid("account_id").notNull().references(() => accounts.id),
  debit: money("debit"),
  credit: money("credit"),
  memo: text("memo"),
  costCenterId: uuid("cost_center_id").references(() => costCenters.id),
}, (t) => [
  index("lines_account_idx").on(t.accountId),
  index("lines_entry_idx").on(t.entryId),
  check("lines_one_side", sql`${t.debit} >= 0 AND ${t.credit} >= 0 AND NOT (${t.debit} > 0 AND ${t.credit} > 0)`),
]);

export const sequences = pgTable("sequences", {
  companyId: uuid("company_id").notNull().references(() => companies.id),
  key: text("key").notNull(),
  value: integer("value").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.companyId, t.key] })]);

// ── Terceros (clientes y proveedores; se usan desde la fase 3) ──────────────
export const thirdParties = pgTable("third_parties", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  rif: text("rif").notNull(),
  name: text("name").notNull(),
  address: text("address").notNull().default(""),
  email: text("email").notNull().default(""),
  category: partyCategoryEnum("category").notNull().default("proveedor"),
  personType: text("person_type").notNull().default("Jurídica Domiciliada"),
  taxpayerType: text("taxpayer_type").notNull().default("Ordinario"),
  retIvaPct: integer("ret_iva_pct").notNull().default(0),
  retIslrPct: numeric("ret_islr_pct", { precision: 5, scale: 2 }).notNull().default("0"),
}, (t) => [uniqueIndex("parties_rif_unique").on(t.companyId, t.rif)]);

// ── Auditoría ───────────────────────────────────────────────────────────────
export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  userId: uuid("user_id").references(() => users.id),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  detail: jsonb("detail"),
  at: timestamp("at").notNull().defaultNow(),
}, (t) => [index("audit_company_idx").on(t.companyId, t.at)]);

// ── Fase 3: compras y ventas ────────────────────────────────────────────────
export const docKindEnum = pgEnum("doc_kind", ["compra", "venta"]);
export const docTypeEnum = pgEnum("doc_type", ["factura", "nota_credito", "nota_debito"]);

/** Cuentas de enlace: qué cuenta del plan usa cada módulo (CxP, IVA, retenciones...). */
export const accountSettings = pgTable("account_settings", {
  companyId: uuid("company_id").notNull().references(() => companies.id),
  key: text("key").notNull(),
  accountId: uuid("account_id").notNull().references(() => accounts.id),
}, (t) => [primaryKey({ columns: [t.companyId, t.key] })]);

export const taxDocuments = pgTable("tax_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  kind: docKindEnum("kind").notNull(),
  docType: docTypeEnum("doc_type").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  partyId: uuid("party_id").notNull().references(() => thirdParties.id),
  number: text("number").notNull(),
  controlNumber: text("control_number").notNull().default(""),
  affectedNumber: text("affected_number"),
  accountId: uuid("account_id").notNull().references(() => accounts.id),
  concept: text("concept").notNull().default(""),
  baseGeneral: money("base_general"),
  baseReducida: money("base_reducida"),
  baseLujo: money("base_lujo"),
  exento: money("exento"),
  ivaGeneral: money("iva_general"),
  ivaReducida: money("iva_reducida"),
  ivaLujo: money("iva_lujo"),
  ivaRetPct: integer("iva_ret_pct").notNull().default(0),
  ivaRetenido: money("iva_retenido"),
  islrRetPct: numeric("islr_ret_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  islrRetenido: money("islr_retenido"),
  islrSustraendo: money("islr_sustraendo"),
  igtf: money("igtf"),
  total: money("total"),       // bases + exento + IVA
  payable: money("payable"),   // neto a pagar (compra) o a cobrar (venta)
  ivaVoucher: text("iva_voucher"),
  islrVoucher: text("islr_voucher"),
  entryId: uuid("entry_id").references(() => journalEntries.id),
  voided: boolean("voided").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("docs_unique").on(t.companyId, t.kind, t.docType, t.partyId, t.number),
  uniqueIndex("docs_iva_voucher_unique").on(t.companyId, t.ivaVoucher).where(sql`${t.kind} = 'compra' and ${t.ivaVoucher} is not null`),
  uniqueIndex("docs_islr_voucher_unique").on(t.companyId, t.islrVoucher).where(sql`${t.kind} = 'compra' and ${t.islrVoucher} is not null`),
  index("docs_date_idx").on(t.companyId, t.kind, t.date),
]);

// ── Fase 4: tesorería ───────────────────────────────────────────────────────
export const paymentKindEnum = pgEnum("payment_kind", ["pago", "cobro"]);

export const bankAccounts = pgTable("bank_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  name: text("name").notNull(),
  bank: text("bank").notNull().default(""),
  number: text("number").notNull().default(""),
  currency: text("currency").notNull().default("VES"),
  /** Cuenta del plan (activo) donde se contabilizan los movimientos de este banco. */
  accountId: uuid("account_id").notNull().references(() => accounts.id),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("bank_ledger_unique").on(t.companyId, t.accountId)]);

export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  kind: paymentKindEnum("kind").notNull(),
  number: text("number").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  partyId: uuid("party_id").notNull().references(() => thirdParties.id),
  bankAccountId: uuid("bank_account_id").notNull().references(() => bankAccounts.id),
  method: text("method").notNull().default("transferencia"),
  reference: text("reference").notNull().default(""),
  concept: text("concept").notNull().default(""),
  amount: money("amount"),   // suma de lo aplicado a documentos
  igtf: money("igtf"),       // IGTF del pago en divisas (solo pagos)
  entryId: uuid("entry_id").references(() => journalEntries.id),
  voided: boolean("voided").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("payments_number_unique").on(t.companyId, t.number), index("payments_date_idx").on(t.companyId, t.date)]);

export const paymentAllocations = pgTable("payment_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  documentId: uuid("document_id").notNull().references(() => taxDocuments.id),
  amount: money("amount"),
}, (t) => [index("alloc_doc_idx").on(t.documentId), index("alloc_payment_idx").on(t.paymentId)]);

/** Aplicaciones entre notas de credito y facturas/notas de debito del mismo tercero. */
export const openItemCompensations = pgTable("open_item_compensations", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  number: text("number").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  kind: docKindEnum("kind").notNull(),
  partyId: uuid("party_id").notNull().references(() => thirdParties.id),
  /** Documento con saldo acreedor disponible: nota de credito. */
  creditDocumentId: uuid("credit_document_id").notNull().references(() => taxDocuments.id),
  /** Documento con saldo deudor pendiente: factura o nota de debito. */
  debitDocumentId: uuid("debit_document_id").notNull().references(() => taxDocuments.id),
  amount: money("amount"),
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id),
  voided: boolean("voided").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("open_comp_number_unique").on(t.companyId, t.number),
  index("open_comp_credit_idx").on(t.creditDocumentId),
  index("open_comp_debit_idx").on(t.debitDocumentId),
  check("open_comp_amount_positive", sql`${t.amount} > 0`),
]);

export const bankStatementLines = pgTable("bank_statement_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  bankAccountId: uuid("bank_account_id").notNull().references(() => bankAccounts.id),
  date: date("date", { mode: "string" }).notNull(),
  description: text("description").notNull().default(""),
  reference: text("reference").notNull().default(""),
  /** Positivo = abono (entra dinero), negativo = cargo (sale dinero), visto desde el estado de cuenta. */
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  fingerprint: text("fingerprint").notNull(),
  journalLineId: uuid("journal_line_id").references(() => journalLines.id),
  matchedAt: timestamp("matched_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("bsl_fingerprint_unique").on(t.bankAccountId, t.fingerprint),
  uniqueIndex("bsl_journal_line_unique").on(t.journalLineId),
  index("bsl_bank_idx").on(t.bankAccountId, t.date),
]);

// ── Fase 5: cierre del ejercicio ────────────────────────────────────────────
export const fiscalClosings = pgTable("fiscal_closings", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  year: integer("year").notNull(),
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id),
  /** Utilidad (+) o pérdida (−) trasladada a resultados acumulados. */
  result: money("result"),
  voided: boolean("voided").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("closing_year_active").on(t.companyId, t.year).where(sql`${t.voided} = false`)]);

// ── Seguridad: intentos de acceso (bloqueo temporal tras fallos repetidos) ──
export const loginAttempts = pgTable("login_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull(),
  ok: boolean("ok").notNull(),
  at: timestamp("at").notNull().defaultNow(),
}, (t) => [index("login_attempts_idx").on(t.username, t.at)]);

// ── Activos fijos y depreciación ────────────────────────────────────────────
export const fixedAssets = pgTable("fixed_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  acquisitionDate: date("acquisition_date", { mode: "string" }).notNull(),
  cost: money("cost"),
  residual: money("residual"),
  lifeMonths: integer("life_months").notNull(),
  /** Primer mes en que se deprecia (día 1 de ese mes). */
  startDate: date("start_date", { mode: "string" }).notNull(),
  assetAccountId: uuid("asset_account_id").notNull().references(() => accounts.id),
  accumulatedAccountId: uuid("accumulated_account_id").notNull().references(() => accounts.id),
  expenseAccountId: uuid("expense_account_id").notNull().references(() => accounts.id),
  disposed: boolean("disposed").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("assets_code_unique").on(t.companyId, t.code)]);

export const depreciationRuns = pgTable("depreciation_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  year: integer("year").notNull(),
  month: integer("month").notNull(),
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id),
  total: money("total"),
  voided: boolean("voided").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("dep_run_month_active").on(t.companyId, t.year, t.month).where(sql`${t.voided} = false`)]);

export const depreciationLines = pgTable("depreciation_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => depreciationRuns.id),
  assetId: uuid("asset_id").notNull().references(() => fixedAssets.id),
  amount: money("amount"),
}, (t) => [index("dep_lines_asset_idx").on(t.assetId), index("dep_lines_run_idx").on(t.runId)]);

// ── Nómina ──────────────────────────────────────────────────────────────────
const pct = (name: string, def: string) => numeric(name, { precision: 7, scale: 3 }).notNull().default(def);

/** Parámetros de ley editables: la normativa laboral cambia y cada empresa tiene su categoría de riesgo. */
export const payrollParams = pgTable("payroll_params", {
  companyId: uuid("company_id").primaryKey().references(() => companies.id),
  minWage: numeric("min_wage", { precision: 18, scale: 2 }).notNull().default("130"),
  ivssWorkerPct: pct("ivss_worker_pct", "4"), ivssEmployerPct: pct("ivss_employer_pct", "9"), ivssCapMultiple: pct("ivss_cap_multiple", "5"),
  rpeWorkerPct: pct("rpe_worker_pct", "0.5"), rpeEmployerPct: pct("rpe_employer_pct", "2"), rpeCapMultiple: pct("rpe_cap_multiple", "10"),
  faovWorkerPct: pct("faov_worker_pct", "1"), faovEmployerPct: pct("faov_employer_pct", "2"),
  faovBase: text("faov_base").notNull().default("integral"),
  incesEmployerPct: pct("inces_employer_pct", "2"),
  ivssMode: text("ivss_mode").notNull().default("lunes"),
  profitDays: integer("profit_days").notNull().default(30),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const employees = pgTable("employees", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  idNumber: text("id_number").notNull(),
  name: text("name").notNull(),
  position: text("position").notNull().default(""),
  hireDate: date("hire_date", { mode: "string" }).notNull(),
  terminationDate: date("termination_date", { mode: "string" }),
  monthlySalary: money("monthly_salary"),
  /** % de retención de ISLR sobre el sueldo (según el AR-I del trabajador). */
  islrPct: numeric("islr_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("employees_id_unique").on(t.companyId, t.idNumber)]);

export const payrollRuns = pgTable("payroll_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  number: text("number").notNull(),
  kind: text("kind").notNull(),
  periodStart: date("period_start", { mode: "string" }).notNull(),
  periodEnd: date("period_end", { mode: "string" }).notNull(),
  paymentDate: date("payment_date", { mode: "string" }).notNull(),
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id),
  totalGross: money("total_gross"), totalDeductions: money("total_deductions"), totalNet: money("total_net"), totalEmployer: money("total_employer"),
  voided: boolean("voided").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("payroll_number_unique").on(t.companyId, t.number)]);

export const payrollLines = pgTable("payroll_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => payrollRuns.id),
  employeeId: uuid("employee_id").notNull().references(() => employees.id),
  nominalDays: integer("nominal_days").notNull(),
  mondays: integer("mondays").notNull().default(0),
  salary: money("salary"), salaryBonus: money("salary_bonus"), nonSalaryBonus: money("non_salary_bonus"), gross: money("gross"),
  ivssWorker: money("ivss_worker"), rpeWorker: money("rpe_worker"), faovWorker: money("faov_worker"), islrWorker: money("islr_worker"),
  deductions: money("deductions"), net: money("net"),
  ivssEmployer: money("ivss_employer"), rpeEmployer: money("rpe_employer"), faovEmployer: money("faov_employer"), incesEmployer: money("inces_employer"),
}, (t) => [index("payroll_lines_run_idx").on(t.runId), index("payroll_lines_emp_idx").on(t.employeeId)]);

export const payrollProvisions = pgTable("payroll_provisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  year: integer("year").notNull(),
  month: integer("month").notNull(),
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id),
  total: money("total"),
  detail: jsonb("detail").notNull(),
  voided: boolean("voided").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("provision_month_active").on(t.companyId, t.year, t.month).where(sql`${t.voided} = false`)]);

// ── Inventario (costo promedio ponderado) ───────────────────────────────────
export const inventoryItems = pgTable("inventory_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  unit: text("unit").notNull().default("und"),
  minStock: numeric("min_stock", { precision: 18, scale: 4 }).notNull().default("0"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("inv_items_code_unique").on(t.companyId, t.code)]);

/** Un movimiento por artículo; los de una misma operación comparten `groupId` y número. `seq` fija el orden real de la cadena de costos. */
export const inventoryMovements = pgTable("inventory_movements", {
  id: uuid("id").primaryKey().defaultRandom(),
  seq: bigserial("seq", { mode: "number" }).notNull(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  itemId: uuid("item_id").notNull().references(() => inventoryItems.id),
  groupId: uuid("group_id").notNull(),
  number: text("number").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  /** inicial | entrada | salida | ajuste_entrada | ajuste_salida */
  kind: text("kind").notNull(),
  quantity: numeric("quantity", { precision: 18, scale: 4 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 18, scale: 4 }).notNull().default("0"),
  total: money("total"),
  balanceQty: numeric("balance_qty", { precision: 18, scale: 4 }).notNull().default("0"),
  balanceValue: money("balance_value"),
  documentId: uuid("document_id").references(() => taxDocuments.id),
  entryId: uuid("entry_id").references(() => journalEntries.id),
  concept: text("concept").notNull().default(""),
  voided: boolean("voided").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("inv_mov_item_idx").on(t.itemId, t.seq), index("inv_mov_group_idx").on(t.groupId), index("inv_mov_doc_idx").on(t.documentId)]);
