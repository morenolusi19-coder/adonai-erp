import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";

const statements = [
`DO $$ BEGIN CREATE TYPE "role" AS ENUM ('admin','contador','operador','lector'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`DO $$ BEGIN CREATE TYPE account_type AS ENUM ('activo','pasivo','patrimonio','ingreso','costo','gasto'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`DO $$ BEGIN CREATE TYPE period_status AS ENUM ('abierto','cerrado'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`DO $$ BEGIN CREATE TYPE entry_status AS ENUM ('contabilizado','anulado'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`DO $$ BEGIN CREATE TYPE taxpayer_type AS ENUM ('especial','ordinario','formal'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`DO $$ BEGIN CREATE TYPE party_category AS ENUM ('proveedor','cliente','ambos'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`DO $$ BEGIN CREATE TYPE doc_kind AS ENUM ('compra','venta'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`DO $$ BEGIN CREATE TYPE doc_type AS ENUM ('factura','nota_credito','nota_debito'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`DO $$ BEGIN CREATE TYPE payment_kind AS ENUM ('pago','cobro'); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
`CREATE TABLE IF NOT EXISTS companies (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, rif text NOT NULL, address text NOT NULL DEFAULT '', taxpayer_type taxpayer_type NOT NULL DEFAULT 'ordinario', created_at timestamp NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE, email text UNIQUE, name text NOT NULL, password_hash text NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamp NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS memberships (user_id uuid NOT NULL REFERENCES users(id), company_id uuid NOT NULL REFERENCES companies(id), role role NOT NULL DEFAULT 'lector', PRIMARY KEY(user_id,company_id))`,
`CREATE TABLE IF NOT EXISTS fiscal_params (company_id uuid PRIMARY KEY REFERENCES companies(id), ut_value numeric(14,4) NOT NULL DEFAULT 0, iva_general numeric(5,2) NOT NULL DEFAULT 16, iva_reducida numeric(5,2) NOT NULL DEFAULT 8, iva_lujo numeric(5,2) NOT NULL DEFAULT 15, igtf numeric(5,2) NOT NULL DEFAULT 3, sustraendo_factor numeric(12,4) NOT NULL DEFAULT 83.3334, updated_at timestamp NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS exchange_rates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), date date NOT NULL, currency text NOT NULL DEFAULT 'USD', rate numeric(18,6) NOT NULL)`,
`CREATE UNIQUE INDEX IF NOT EXISTS rates_unique ON exchange_rates(company_id,date,currency)`,
`CREATE TABLE IF NOT EXISTS accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), code text NOT NULL, name text NOT NULL, type account_type NOT NULL, parent_id uuid, postable boolean NOT NULL DEFAULT true, active boolean NOT NULL DEFAULT true)`,
`CREATE UNIQUE INDEX IF NOT EXISTS accounts_code_unique ON accounts(company_id,code)`,
`CREATE TABLE IF NOT EXISTS cost_centers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), code text NOT NULL, name text NOT NULL)`,
`CREATE UNIQUE INDEX IF NOT EXISTS cc_unique ON cost_centers(company_id,code)`,
`CREATE TABLE IF NOT EXISTS periods (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), year integer NOT NULL, month integer NOT NULL, status period_status NOT NULL DEFAULT 'abierto', closed_at timestamp)`,
`CREATE UNIQUE INDEX IF NOT EXISTS periods_unique ON periods(company_id,year,month)`,
`CREATE TABLE IF NOT EXISTS journal_entries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), number text NOT NULL, date date NOT NULL, period_id uuid NOT NULL REFERENCES periods(id), concept text NOT NULL, source text NOT NULL DEFAULT 'MANUAL', source_ref text, status entry_status NOT NULL DEFAULT 'contabilizado', reversal_of uuid, created_by uuid REFERENCES users(id), created_at timestamp NOT NULL DEFAULT now())`,
`CREATE UNIQUE INDEX IF NOT EXISTS entries_number_unique ON journal_entries(company_id,number)`,
`CREATE INDEX IF NOT EXISTS entries_date_idx ON journal_entries(company_id,date)`,
`CREATE TABLE IF NOT EXISTS journal_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entry_id uuid NOT NULL REFERENCES journal_entries(id), account_id uuid NOT NULL REFERENCES accounts(id), debit numeric(18,2) NOT NULL DEFAULT 0, credit numeric(18,2) NOT NULL DEFAULT 0, memo text, cost_center_id uuid REFERENCES cost_centers(id), CONSTRAINT lines_one_side CHECK (debit >= 0 AND credit >= 0 AND NOT (debit > 0 AND credit > 0)))`,
`CREATE INDEX IF NOT EXISTS lines_account_idx ON journal_lines(account_id)`,
`CREATE INDEX IF NOT EXISTS lines_entry_idx ON journal_lines(entry_id)`,
`CREATE TABLE IF NOT EXISTS sequences (company_id uuid NOT NULL REFERENCES companies(id), key text NOT NULL, value integer NOT NULL DEFAULT 0, PRIMARY KEY(company_id,key))`,
`CREATE TABLE IF NOT EXISTS third_parties (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), rif text NOT NULL, name text NOT NULL, address text NOT NULL DEFAULT '', category party_category NOT NULL DEFAULT 'proveedor', person_type text NOT NULL DEFAULT 'Jurídica Domiciliada', taxpayer_type text NOT NULL DEFAULT 'Ordinario', ret_iva_pct integer NOT NULL DEFAULT 0, ret_islr_pct numeric(5,2) NOT NULL DEFAULT 0)`,
`CREATE UNIQUE INDEX IF NOT EXISTS parties_rif_unique ON third_parties(company_id,rif)`,
`CREATE TABLE IF NOT EXISTS audit_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), user_id uuid REFERENCES users(id), action text NOT NULL, entity text NOT NULL, entity_id text, detail jsonb, at timestamp NOT NULL DEFAULT now())`,
`CREATE INDEX IF NOT EXISTS audit_company_idx ON audit_log(company_id,at)`,
`CREATE TABLE IF NOT EXISTS account_settings (company_id uuid NOT NULL REFERENCES companies(id), key text NOT NULL, account_id uuid NOT NULL REFERENCES accounts(id), PRIMARY KEY(company_id,key))`,
`CREATE TABLE IF NOT EXISTS tax_documents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), kind doc_kind NOT NULL, doc_type doc_type NOT NULL, date date NOT NULL, party_id uuid NOT NULL REFERENCES third_parties(id), number text NOT NULL, control_number text NOT NULL DEFAULT '', affected_number text, account_id uuid NOT NULL REFERENCES accounts(id), concept text NOT NULL DEFAULT '', base_general numeric(18,2) NOT NULL DEFAULT 0, base_reducida numeric(18,2) NOT NULL DEFAULT 0, base_lujo numeric(18,2) NOT NULL DEFAULT 0, exento numeric(18,2) NOT NULL DEFAULT 0, iva_general numeric(18,2) NOT NULL DEFAULT 0, iva_reducida numeric(18,2) NOT NULL DEFAULT 0, iva_lujo numeric(18,2) NOT NULL DEFAULT 0, iva_ret_pct integer NOT NULL DEFAULT 0, iva_retenido numeric(18,2) NOT NULL DEFAULT 0, islr_ret_pct numeric(5,2) NOT NULL DEFAULT 0, islr_retenido numeric(18,2) NOT NULL DEFAULT 0, islr_sustraendo numeric(18,2) NOT NULL DEFAULT 0, igtf numeric(18,2) NOT NULL DEFAULT 0, total numeric(18,2) NOT NULL DEFAULT 0, payable numeric(18,2) NOT NULL DEFAULT 0, iva_voucher text, islr_voucher text, entry_id uuid REFERENCES journal_entries(id), voided boolean NOT NULL DEFAULT false, created_by uuid REFERENCES users(id), created_at timestamp NOT NULL DEFAULT now())`,
`CREATE UNIQUE INDEX IF NOT EXISTS docs_unique ON tax_documents(company_id,kind,doc_type,party_id,number)`,
`CREATE INDEX IF NOT EXISTS docs_date_idx ON tax_documents(company_id,kind,date)`,
`CREATE TABLE IF NOT EXISTS bank_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), name text NOT NULL, bank text NOT NULL DEFAULT '', number text NOT NULL DEFAULT '', currency text NOT NULL DEFAULT 'VES', account_id uuid NOT NULL REFERENCES accounts(id), active boolean NOT NULL DEFAULT true)`,
`CREATE UNIQUE INDEX IF NOT EXISTS bank_ledger_unique ON bank_accounts(company_id,account_id)`,
`CREATE TABLE IF NOT EXISTS payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), kind payment_kind NOT NULL, number text NOT NULL, date date NOT NULL, party_id uuid NOT NULL REFERENCES third_parties(id), bank_account_id uuid NOT NULL REFERENCES bank_accounts(id), method text NOT NULL DEFAULT 'transferencia', reference text NOT NULL DEFAULT '', concept text NOT NULL DEFAULT '', amount numeric(18,2) NOT NULL DEFAULT 0, igtf numeric(18,2) NOT NULL DEFAULT 0, entry_id uuid REFERENCES journal_entries(id), voided boolean NOT NULL DEFAULT false, created_by uuid REFERENCES users(id), created_at timestamp NOT NULL DEFAULT now())`,
`CREATE UNIQUE INDEX IF NOT EXISTS payments_number_unique ON payments(company_id,number)`,
`CREATE INDEX IF NOT EXISTS payments_date_idx ON payments(company_id,kind,date)`,
`CREATE TABLE IF NOT EXISTS payment_allocations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid NOT NULL REFERENCES payments(id), document_id uuid NOT NULL REFERENCES tax_documents(id), amount numeric(18,2) NOT NULL DEFAULT 0)`,
`CREATE INDEX IF NOT EXISTS alloc_doc_idx ON payment_allocations(document_id)`,
`CREATE INDEX IF NOT EXISTS alloc_payment_idx ON payment_allocations(payment_id)`,
`CREATE TABLE IF NOT EXISTS bank_statement_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), bank_account_id uuid NOT NULL REFERENCES bank_accounts(id), date date NOT NULL, description text NOT NULL DEFAULT '', reference text NOT NULL DEFAULT '', amount numeric(18,2) NOT NULL, fingerprint text NOT NULL, journal_line_id uuid REFERENCES journal_lines(id), matched_at timestamp, created_at timestamp NOT NULL DEFAULT now())`,
`CREATE UNIQUE INDEX IF NOT EXISTS bsl_fingerprint_unique ON bank_statement_lines(bank_account_id,fingerprint)`,
`CREATE UNIQUE INDEX IF NOT EXISTS bsl_journal_line_unique ON bank_statement_lines(journal_line_id)`,
`CREATE INDEX IF NOT EXISTS bsl_bank_idx ON bank_statement_lines(bank_account_id,date)`,
`CREATE TABLE IF NOT EXISTS fiscal_closings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id), year integer NOT NULL, entry_id uuid NOT NULL REFERENCES journal_entries(id), result numeric(18,2) NOT NULL DEFAULT 0, voided boolean NOT NULL DEFAULT false, created_by uuid REFERENCES users(id), created_at timestamp NOT NULL DEFAULT now())`,
`CREATE UNIQUE INDEX IF NOT EXISTS closing_year_active ON fiscal_closings(company_id,year) WHERE voided = false`
];

type SqlExecutor = { execute: (query: SQL) => Promise<unknown> };

export async function isDatabaseInitialized(executor: SqlExecutor = db) {
  const result = await executor.execute(sql`SELECT to_regclass('public.users') AS users_table, to_regclass('public.companies') AS companies_table`);
  const row = (result as { rows?: Array<{ users_table: string | null; companies_table: string | null }> }).rows?.[0];
  if (!row?.users_table || !row?.companies_table) return false;
  const usersResult = await executor.execute(sql`SELECT EXISTS (SELECT 1 FROM public.users) AS has_admin`);
  const usersRow = (usersResult as { rows?: Array<{ has_admin: boolean }> }).rows?.[0];
  return Boolean(usersRow?.has_admin);
}

export async function initializeDatabase(executor: SqlExecutor = db) {
  for (const statement of statements) await executor.execute(sql.raw(statement));
}
