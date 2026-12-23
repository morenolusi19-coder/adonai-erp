import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { depreciationRuns } from "@/db/schema";
import { runDepreciation, voidDepreciation } from "@/actions/assets";
import Notice from "@/components/Notice";
import { depreciationPlan } from "@/lib/assets";
import { D, fmt, MESES, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Depreciacion({ searchParams }: { searchParams: Promise<{ year?: string; month?: string; error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const year = Number(sp.year) || Number(today().slice(0, 4)), month = Number(sp.month) || Number(today().slice(5, 7));
  const [plan, runs] = await Promise.all([
    depreciationPlan(u.companyId, year, month),
    db.select().from(depreciationRuns).where(eq(depreciationRuns.companyId, u.companyId)).orderBy(desc(depreciationRuns.year), desc(depreciationRuns.month), desc(depreciationRuns.createdAt)).limit(36),
  ]);
  const done = runs.find((r) => r.year === year && r.month === month && !r.voided);
  const total = plan.reduce((s, p) => s.plus(p.amount), D(0));
  const canWrite = WRITERS.includes(u.role);

  return (
    <>
      <h1>Depreciación mensual</h1>
      <p className="lead">Genera un solo asiento con la depreciación de todos los activos del mes. Se puede anular y rehacer si registra activos nuevos después.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <form className="filters" method="get">
        <label>Mes<select name="month" defaultValue={month}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
        <label>Año<input type="number" name="year" defaultValue={year} min={2000} max={2100} style={{ width: 100 }} /></label>
        <button className="ghost" type="submit">Ver</button>
      </form>
      {done ? <p className="msg ok">La depreciación de {MESES[month - 1]} {year} ya está contabilizada por {fmt(done.total)}. <Link href={`/diario/${done.entryId}`}>Ver asiento</Link></p> : (
        <>
          <div className="scroll"><table>
            <thead><tr><th>Código</th><th>Activo</th><th className="n">Acumulada actual</th><th className="n">Cuota del mes</th></tr></thead>
            <tbody>
              {plan.length === 0 && <tr><td colSpan={4}>No hay activos con depreciación pendiente en {MESES[month - 1]} {year}.</td></tr>}
              {plan.map((p) => <tr key={p.asset.id}><td className="mono">{p.asset.code}</td><td>{p.asset.name}</td><td className="n">{fmt(p.accumulated)}</td><td className="n">{fmt(p.amount)}</td></tr>)}
            </tbody>
            <tfoot><tr><td colSpan={3}>Total a contabilizar</td><td className="n">{fmt(total)}</td></tr></tfoot>
          </table></div>
          {canWrite && plan.length > 0 && (
            <form action={runDepreciation} style={{ marginTop: "1rem" }}>
              <input type="hidden" name="year" value={year} /><input type="hidden" name="month" value={month} />
              <button className="primary" type="submit">Contabilizar depreciación de {MESES[month - 1]}</button>
            </form>
          )}
        </>
      )}
      <h2>Corridas realizadas</h2>
      <div className="scroll"><table>
        <thead><tr><th>Período</th><th className="n">Total</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {runs.length === 0 && <tr><td colSpan={4}>Todavía no hay corridas.</td></tr>}
          {runs.map((r) => (
            <tr key={r.id} className={r.voided ? "void" : undefined}><td>{MESES[r.month - 1]} {r.year}</td><td className="n">{fmt(r.total)}</td>
              <td>{r.voided ? <span className="tag red">Anulada</span> : <span className="tag green">Contabilizada</span>}</td>
              <td><Link href={`/diario/${r.entryId}`}>Asiento</Link>{canWrite && !r.voided && <form action={voidDepreciation} style={{ display: "inline", marginLeft: ".6rem" }}><input type="hidden" name="id" value={r.id} /><button className="danger" type="submit">Anular</button></form>}</td></tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
