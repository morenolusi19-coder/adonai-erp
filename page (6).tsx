import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, bankAccounts } from "@/db/schema";
import { createBankAccount } from "@/actions/banking";
import Notice from "@/components/Notice";
import { totalsByAccount } from "@/lib/accounting/reports";
import { fmt, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Bancos({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const banks = await db.select().from(bankAccounts).where(eq(bankAccounts.companyId, u.companyId)).orderBy(asc(bankAccounts.name));
  const totals = await totalsByAccount(u.companyId, "1900-01-01", today());
  const used = new Set(banks.map((b) => b.accountId));
  const candidates = (await db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts)
    .where(and(eq(accounts.companyId, u.companyId), eq(accounts.postable, true), eq(accounts.type, "activo"))).orderBy(asc(accounts.code))).filter((a) => !used.has(a.id));
  const canWrite = WRITERS.includes(u.role);

  return (
    <>
      <h1>Bancos</h1>
      <p className="lead">Cada cuenta bancaria se lleva en su propia cuenta contable. El saldo mostrado es el de los libros.</p>
      <Notice error={sp.error} ok={sp.ok} />
      {canWrite && <p style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}><Link className="btn" href="/bancos/movimiento">Registrar movimiento</Link><Link className="btn" href="/pagos/nuevo?tipo=pago" style={{ background: "var(--cover)" }}>Pagar a proveedor</Link><Link className="btn" href="/pagos/nuevo?tipo=cobro" style={{ background: "var(--cover)" }}>Cobrar a cliente</Link></p>}
      <div className="scroll"><table>
        <thead><tr><th>Cuenta</th><th>Banco</th><th>Número</th><th>Moneda</th><th className="n">Saldo en libros (Bs.)</th><th></th></tr></thead>
        <tbody>
          {banks.length === 0 && <tr><td colSpan={6}>Aún no hay cuentas bancarias. Cree la primera abajo.</td></tr>}
          {banks.map((b) => { const t = totals.get(b.accountId); return (
            <tr key={b.id}><td>{b.name}</td><td>{b.bank}</td><td className="mono">{b.number}</td><td>{b.currency}</td>
              <td className="n">{fmt(t ? t.debit.minus(t.credit) : 0)}</td><td><Link href={`/bancos/${b.id}/conciliacion`}>Conciliar</Link></td></tr>
          ); })}
        </tbody>
      </table></div>
      {canWrite && (
        <>
          <h2>Nueva cuenta bancaria</h2>
          <form action={createBankAccount} className="panel" style={{ display: "grid", gap: "1rem" }}>
            <div className="grid2">
              <label>Nombre<input name="name" placeholder="Banesco Corriente" required /></label>
              <label>Banco<input name="bank" /></label>
              <label>Número de cuenta<input name="number" inputMode="numeric" /></label>
              <label>Moneda<select name="currency" defaultValue="VES"><option value="VES">Bolívares</option><option value="USD">Dólares</option></select></label>
              <label>Cuenta contable (activo)<select name="accountId" required><option value="">Elegir…</option>{candidates.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            </div>
            <p><small>Cree antes en el plan de cuentas una cuenta de activo por cada banco (por ejemplo 1.1.02.01). Los montos se llevan en bolívares; las cuentas en dólares usan el equivalente en Bs.</small></p>
            <div><button className="primary" type="submit">Guardar</button></div>
          </form>
        </>
      )}
    </>
  );
}
