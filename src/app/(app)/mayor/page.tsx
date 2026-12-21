import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts } from "@/db/schema";
import { ledger } from "@/lib/accounting/reports";
import { fmt, fmtOrDash, today } from "@/lib/money";
import { requireUser } from "@/lib/session";

export default async function Mayor({ searchParams }: { searchParams: Promise<{ cuenta?: string; desde?: string; hasta?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const desde = sp.desde || `${today().slice(0, 4)}-01-01`;
  const hasta = sp.hasta || today();
  const list = await db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts)
    .where(and(eq(accounts.companyId, u.companyId), eq(accounts.postable, true))).orderBy(asc(accounts.code));
  const data = sp.cuenta && /^[0-9a-f-]{36}$/.test(sp.cuenta) ? await ledger(u.companyId, sp.cuenta, desde, hasta) : null;

  return (
    <>
      <h1>Libro mayor</h1>
      <p className="lead">Movimientos de una cuenta con su saldo corrido.</p>
      <form className="filters" method="get">
        <label>Cuenta<select name="cuenta" defaultValue={sp.cuenta ?? ""} required style={{ minWidth: 280 }}>
          <option value="">Elegir cuenta…</option>
          {list.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
        </select></label>
        <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
        <button className="primary" type="submit">Consultar</button>
      </form>
      {data && (
        <div className="scroll"><table>
          <caption style={{ textAlign: "left", padding: ".5rem 0", fontWeight: 600 }}>{data.account.code} {data.account.name}</caption>
          <thead><tr><th>Fecha</th><th>Asiento</th><th>Concepto</th><th className="n col-debe">Debe</th><th className="n col-haber">Haber</th><th className="n col-haber">Saldo</th></tr></thead>
          <tbody>
            <tr className="group"><td colSpan={5}>Saldo inicial</td><td className="n col-haber">{fmt(data.opening)}</td></tr>
            {data.rows.map((r, i) => (
              <tr key={i}><td>{r.date}</td><td><Link href={`/diario/${r.id}`}>{r.number}</Link></td><td>{r.concept}{r.memo ? ` — ${r.memo}` : ""}</td>
                <td className="n col-debe">{fmtOrDash(r.debit)}</td><td className="n col-haber">{fmtOrDash(r.credit)}</td><td className="n col-haber">{fmt(r.balance)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={5}>Saldo final</td><td className="n col-haber">{fmt(data.closing)}</td></tr></tfoot>
        </table></div>
      )}
    </>
  );
}
