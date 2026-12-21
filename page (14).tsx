import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies } from "@/db/schema";
import StatementView from "@/components/StatementView";
import { today } from "@/lib/money";
import { resultsStatement } from "@/lib/accounting/statements";
import { requireUser } from "@/lib/session";

export default async function Resultados({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; comparar?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const desde = sp.desde || `${today().slice(0, 4)}-01-01`, hasta = sp.hasta || today(), comparar = sp.comparar !== "0";
  const [co] = await db.select().from(companies).where(eq(companies.id, u.companyId));
  const s = await resultsStatement(u.companyId, desde, hasta, comparar);
  return (
    <>
      <h1 className="noprint">Estado de resultados</h1>
      <p className="lead noprint">Ingresos, costos y gastos del período. No incluye los asientos de cierre del ejercicio.</p>
      <form className="filters" method="get">
        <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
        <label>Comparar con el año anterior<select name="comparar" defaultValue={comparar ? "1" : "0"}><option value="1">Sí</option><option value="0">No</option></select></label>
        <button className="primary" type="submit">Consultar</button>
      </form>
      <StatementView s={s} company={co} csvHref={`/estados/resultados/csv?desde=${desde}&hasta=${hasta}&comparar=${comparar ? 1 : 0}`} />
    </>
  );
}
