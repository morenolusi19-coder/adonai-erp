import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, bankAccounts } from "@/db/schema";
import { createMovement } from "@/actions/banking";
import Notice from "@/components/Notice";
import { today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Movimiento({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/bancos");
  const sp = await searchParams;
  const banks = await db.select().from(bankAccounts).where(and(eq(bankAccounts.companyId, u.companyId), eq(bankAccounts.active, true))).orderBy(asc(bankAccounts.name));
  const accs = await db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts)
    .where(and(eq(accounts.companyId, u.companyId), eq(accounts.postable, true), eq(accounts.active, true))).orderBy(asc(accounts.code));
  return (
    <>
      <h1>Movimiento bancario</h1>
      <p className="lead">Para lo que no tiene factura: comisiones, intereses, traspasos entre cuentas, aportes. Los pagos a proveedores y cobros a clientes van en «Pagar» y «Cobrar».</p>
      <Notice error={sp.error} />
      <form action={createMovement} className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div className="grid2">
          <label>Cuenta bancaria<select name="bankAccountId" required><option value="">Elegir…</option>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Fecha<input type="date" name="date" defaultValue={today()} required /></label>
          <label>Tipo<select name="type" defaultValue="egreso"><option value="egreso">Egreso (sale dinero)</option><option value="ingreso">Ingreso (entra dinero)</option></select></label>
          <label>Monto (Bs.)<input className="n" name="amount" inputMode="decimal" required /></label>
          <label>Referencia<input name="reference" /></label>
          <label>Cuenta de contrapartida<select name="counterId" required><option value="">Elegir…</option>{accs.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
        </div>
        <label>Concepto<input name="concept" required maxLength={200} /></label>
        <div><button className="primary" type="submit">Contabilizar movimiento</button></div>
      </form>
    </>
  );
}
