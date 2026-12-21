import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { fiscalClosings } from "@/db/schema";
import { closeYear, reopenYear } from "@/actions/closing";
import Notice from "@/components/Notice";
import { closingPlan } from "@/lib/accounting/closing";
import { fmt, today } from "@/lib/money";
import { requireUser } from "@/lib/session";

export default async function Cierre({ searchParams }: { searchParams: Promise<{ year?: string; error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const year = Number(sp.year) || Number(today().slice(0, 4));
  const closings = await db.select().from(fiscalClosings).where(eq(fiscalClosings.companyId, u.companyId)).orderBy(desc(fiscalClosings.year), desc(fiscalClosings.createdAt));
  const active = closings.find((c) => c.year === year && !c.voided);
  const plan = await closingPlan(u.companyId, year);
  const canClose = u.role === "admin" || u.role === "contador";

  return (
    <>
      <h1>Cierre del ejercicio {year}</h1>
      <p className="lead">Al cerrar, un asiento del 31 de diciembre deja en cero los ingresos, costos y gastos del año y traslada la utilidad o pérdida a resultados acumulados. Después se cierran los 12 períodos. Antes de cerrar, revise el balance de comprobación y concilie los bancos.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <form className="filters" method="get"><label>Año<input type="number" name="year" defaultValue={year} min={2000} max={2100} /></label><button className="ghost" type="submit">Ver</button></form>

      {active ? <p className="msg ok">Ejercicio {year} cerrado. Resultado trasladado: <strong>{fmt(active.result)}</strong>. <Link href={`/diario/${active.entryId}`}>Ver asiento de cierre</Link></p> : (
        <>
          <h2 style={{ marginTop: "1rem" }}>Lo que se va a cerrar</h2>
          <div className="scroll"><table>
            <thead><tr><th>Cuenta</th><th>Tipo</th><th className="n">Saldo del año</th></tr></thead>
            <tbody>
              {plan.lines.length === 0 && <tr><td colSpan={3}>No hay saldos de ingresos, costos o gastos en {year}.</td></tr>}
              {plan.lines.map((x) => <tr key={x.a.id}><td>{x.a.code} {x.a.name}</td><td>{x.a.type}</td><td className="n">{fmt(x.a.type === "ingreso" ? x.net : x.net.negated())}</td></tr>)}
            </tbody>
            <tfoot><tr><td colSpan={2}>{plan.result.gte(0) ? "Utilidad del ejercicio" : "Pérdida del ejercicio"}</td><td className="n">{fmt(plan.result)}</td></tr></tfoot>
          </table></div>
          {canClose ? (
            <form action={closeYear} className="inline" style={{ marginTop: "1.25rem" }}>
              <input type="hidden" name="year" value={year} />
              <label style={{ display: "flex", gap: ".5rem", alignItems: "center", color: "var(--ink)" }}><input type="checkbox" name="confirm" required style={{ minWidth: "auto" }} />Entiendo que se cerrarán los 12 períodos de {year}</label>
              <button className="danger" type="submit" disabled={plan.lines.length === 0}>Cerrar ejercicio {year}</button>
            </form>
          ) : <p className="msg err">Su rol no permite cerrar el ejercicio.</p>}
        </>
      )}

      <h2>Historial de cierres</h2>
      <div className="scroll"><table>
        <thead><tr><th>Año</th><th>Fecha</th><th className="n">Resultado</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {closings.length === 0 && <tr><td colSpan={5}>Todavía no se ha cerrado ningún ejercicio.</td></tr>}
          {closings.map((c) => (
            <tr key={c.id} className={c.voided ? "void" : undefined}><td>{c.year}</td><td>{c.createdAt.toISOString().slice(0, 10)}</td><td className="n">{fmt(c.result)}</td>
              <td>{c.voided ? <span className="tag red">Reabierto</span> : <span className="tag green">Cerrado</span>}</td>
              <td>{u.role === "admin" && !c.voided && <form action={reopenYear}><input type="hidden" name="id" value={c.id} /><button className="ghost" type="submit">Reabrir</button></form>}</td></tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
