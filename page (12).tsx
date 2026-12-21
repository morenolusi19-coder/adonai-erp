import { trialBalance } from "@/lib/accounting/reports";
import { D, fmt, fmtOrDash, today } from "@/lib/money";
import { requireUser } from "@/lib/session";

export default async function Balance({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; sincierre?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const desde = sp.desde || `${today().slice(0, 4)}-01-01`;
  const hasta = sp.hasta || today();
  const rows = await trialBalance(u.companyId, desde, hasta, { excludeClosing: sp.sincierre === "1" });
  const sum = (f: (r: (typeof rows)[number]) => ReturnType<typeof D>) => rows.reduce((s, r) => s.plus(f(r)), D(0));
  const td = sum((r) => r.debit), tc = sum((r) => r.credit), sd = sum((r) => r.balanceDebit), sc = sum((r) => r.balanceCredit);

  return (
    <>
      <h1>Balance de comprobación</h1>
      <p className="lead">Suma de movimientos y saldos por cuenta. Si el debe y el haber no coinciden, hay un error en los libros.</p>
      <form className="filters" method="get">
        <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
        <label style={{ display: "flex", gap: ".4rem", alignItems: "center" }}><input type="checkbox" name="sincierre" value="1" defaultChecked={sp.sincierre === "1"} style={{ minWidth: "auto" }} />Sin asientos de cierre</label>
        <button className="primary" type="submit">Consultar</button>
      </form>
      <div className="scroll"><table>
        <thead><tr><th>Cuenta</th><th className="n col-debe">Debe</th><th className="n col-haber">Haber</th><th className="n col-debe">Saldo deudor</th><th className="n col-haber">Saldo acreedor</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5}>No hay movimientos en este rango.</td></tr>}
          {rows.map((r) => (
            <tr key={r.id}><td>{r.code} {r.name}</td><td className="n col-debe">{fmt(r.debit)}</td><td className="n col-haber">{fmt(r.credit)}</td>
              <td className="n col-debe">{fmtOrDash(r.balanceDebit)}</td><td className="n col-haber">{fmtOrDash(r.balanceCredit)}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td>Totales</td><td className="n col-debe">{fmt(td)}</td><td className="n col-haber">{fmt(tc)}</td><td className="n col-debe">{fmt(sd)}</td><td className="n col-haber">{fmt(sc)}</td></tr></tfoot>
      </table></div>
      <p className="livebar">{td.equals(tc) && sd.equals(sc) ? <span className="tag green">Cuadrado</span> : <span className="tag red">Descuadre: revise los asientos</span>}</p>
    </>
  );
}
