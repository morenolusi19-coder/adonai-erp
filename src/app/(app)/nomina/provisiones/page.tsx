import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { payrollProvisions } from "@/db/schema";
import { provisionPlan, runProvision, voidProvision } from "@/actions/payroll";
import Notice from "@/components/Notice";
import { fmt, MESES, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Provisiones({ searchParams }: { searchParams: Promise<{ year?: string; month?: string; error?: string; ok?: string }> }) {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/dashboard");
  const sp = await searchParams;
  const year = Number(sp.year) || Number(today().slice(0, 4)), month = Math.min(12, Math.max(1, Number(sp.month) || Number(today().slice(5, 7))));
  const [plan, runs] = await Promise.all([provisionPlan(db, u.companyId, year, month), db.select().from(payrollProvisions).where(eq(payrollProvisions.companyId, u.companyId)).orderBy(desc(payrollProvisions.year), desc(payrollProvisions.month), desc(payrollProvisions.createdAt)).limit(36)]);
  const done = runs.find((r) => r.year === year && r.month === month && !r.voided);
  return (
    <>
      <h1>Provisiones laborales</h1>
      <p className="lead">Cada mes se reconoce el gasto de lo que los trabajadores van acumulando: prestaciones sociales, vacaciones, bono vacacional y utilidades. Así el balance refleja la deuda laboral real. Revise los <Link href="/nomina/parametros">parámetros</Link> (días de utilidades) antes de contabilizar.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <form className="filters" method="get">
        <label>Mes<select name="month" defaultValue={month}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
        <label>Año<input type="number" name="year" defaultValue={year} min={2000} max={2100} style={{ width: 100 }} /></label>
        <button className="ghost" type="submit">Ver</button>
      </form>
      {done ? <p className="msg ok">La provisión de {MESES[month - 1]} {year} ya está contabilizada por {fmt(done.total)}. <Link href={`/diario/${done.entryId}`}>Ver asiento</Link></p> : (
        <>
          <div className="scroll"><table>
            <thead><tr><th>Trabajador</th><th className="n">Años</th><th className="n">Prestaciones</th><th className="n">Vacaciones</th><th className="n">Bono vacacional</th><th className="n">Utilidades</th><th className="n">Total</th></tr></thead>
            <tbody>
              {plan.rows.length === 0 && <tr><td colSpan={7}>No hay trabajadores con provisión en este mes.</td></tr>}
              {plan.rows.map(({ e, c }) => <tr key={e.id}><td>{e.name}</td><td className="n">{c.years}</td><td className="n">{fmt(c.prestaciones)}</td><td className="n">{fmt(c.vacaciones)}</td><td className="n">{fmt(c.bonoVacacional)}</td><td className="n">{fmt(c.utilidades)}</td><td className="n">{fmt(c.total)}</td></tr>)}
            </tbody>
            <tfoot><tr><td colSpan={6}>Total a provisionar</td><td className="n">{fmt(plan.total)}</td></tr></tfoot>
          </table></div>
          {plan.rows.length > 0 && <form action={runProvision} style={{ marginTop: "1rem" }}><input type="hidden" name="year" value={year} /><input type="hidden" name="month" value={month} /><button className="primary" type="submit">Contabilizar provisión de {MESES[month - 1]}</button></form>}
        </>
      )}
      <h2>Provisiones realizadas</h2>
      <div className="scroll"><table>
        <thead><tr><th>Período</th><th className="n">Total</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {runs.length === 0 && <tr><td colSpan={4}>Todavía no hay provisiones.</td></tr>}
          {runs.map((r) => <tr key={r.id} className={r.voided ? "void" : undefined}><td>{MESES[r.month - 1]} {r.year}</td><td className="n">{fmt(r.total)}</td><td>{r.voided ? <span className="tag red">Anulada</span> : <span className="tag green">Contabilizada</span>}</td>
            <td><Link href={`/diario/${r.entryId}`}>Asiento</Link>{!r.voided && <form action={voidProvision} style={{ display: "inline", marginLeft: ".6rem" }}><input type="hidden" name="id" value={r.id} /><button className="danger" type="submit">Anular</button></form>}</td></tr>)}
        </tbody>
      </table></div>
    </>
  );
}
