import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { periods } from "@/db/schema";
import { setPeriodStatus } from "@/actions/periods";
import Notice from "@/components/Notice";
import { MESES, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Periodos({ searchParams }: { searchParams: Promise<{ year?: string; error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const year = Number(sp.year) || Number(today().slice(0, 4));
  const list = await db.select().from(periods).where(and(eq(periods.companyId, u.companyId), eq(periods.year, year)));
  const byMonth = new Map(list.map((p) => [p.month, p]));
  const canWrite = WRITERS.includes(u.role);

  return (
    <>
      <h1>Períodos contables {year}</h1>
      <p className="lead">Un período cerrado no admite asientos nuevos ni anulaciones con fecha dentro de él. Cierre cada mes cuando declare ante el SENIAT.</p>
      <Notice error={sp.error} />
      <form className="filters" method="get"><label>Año<input type="number" name="year" defaultValue={year} min={2000} max={2100} /></label><button className="ghost" type="submit">Ver</button></form>
      <div className="scroll"><table>
        <thead><tr><th>Mes</th><th>Estado</th><th></th></tr></thead>
        <tbody>{MESES.map((m, i) => {
          const st = byMonth.get(i + 1)?.status ?? "abierto";
          return (
            <tr key={m}><td>{m}</td>
              <td>{st === "cerrado" ? <span className="tag red">Cerrado</span> : <span className="tag green">Abierto</span>}</td>
              <td>{canWrite && (
                <form action={setPeriodStatus}>
                  <input type="hidden" name="year" value={year} /><input type="hidden" name="month" value={i + 1} />
                  <input type="hidden" name="status" value={st === "cerrado" ? "abierto" : "cerrado"} />
                  <button className={st === "cerrado" ? "ghost" : "danger"} type="submit">{st === "cerrado" ? "Reabrir" : "Cerrar período"}</button>
                </form>
              )}</td></tr>
          );
        })}</tbody>
      </table></div>
    </>
  );
}
