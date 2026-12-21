import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies } from "@/db/schema";
import StatementView from "@/components/StatementView";
import { today } from "@/lib/money";
import { balanceStatement } from "@/lib/accounting/statements";
import { requireUser } from "@/lib/session";

export default async function BalanceGeneral({ searchParams }: { searchParams: Promise<{ al?: string; comparar?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const al = sp.al || today(), comparar = sp.comparar !== "0";
  const [co] = await db.select().from(companies).where(eq(companies.id, u.companyId));
  const s = await balanceStatement(u.companyId, al, comparar);
  return (
    <>
      <h1 className="noprint">Balance general</h1>
      <p className="lead noprint">Situación financiera a una fecha. El resultado de ejercicios aún sin cerrar aparece dentro del patrimonio.</p>
      <form className="filters" method="get">
        <label>Al<input type="date" name="al" defaultValue={al} /></label>
        <label>Comparar con el año anterior<select name="comparar" defaultValue={comparar ? "1" : "0"}><option value="1">Sí</option><option value="0">No</option></select></label>
        <button className="primary" type="submit">Consultar</button>
      </form>
      <StatementView s={s} company={co} csvHref={`/estados/balance/csv?al=${al}&comparar=${comparar ? 1 : 0}`} />
    </>
  );
}
