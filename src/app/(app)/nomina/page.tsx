import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { payrollRuns } from "@/db/schema";
import Notice from "@/components/Notice";
import { fmt } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Nominas({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/dashboard");
  const sp = await searchParams;
  const runs = await db.select().from(payrollRuns).where(eq(payrollRuns.companyId, u.companyId)).orderBy(desc(payrollRuns.periodEnd), desc(payrollRuns.createdAt)).limit(100);
  return (
    <>
      <h1>Nóminas</h1>
      <p className="lead">Cada nómina genera su asiento contable. El pago a los trabajadores se registra en Bancos como un movimiento contra «sueldos netos por pagar».</p>
      <Notice error={sp.error} ok={sp.ok} />
      <p style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}><Link className="btn" href="/nomina/nueva">Nueva nómina</Link><Link className="btn" href="/nomina/empleados" style={{ background: "var(--cover)" }}>Empleados</Link><Link className="btn" href="/nomina/provisiones" style={{ background: "var(--cover)" }}>Provisiones laborales</Link></p>
      <div className="scroll"><table>
        <thead><tr><th>Número</th><th>Tipo</th><th>Período</th><th>Pago</th><th className="n">Asignaciones</th><th className="n">Deducciones</th><th className="n">Neto</th><th className="n">Aportes patronales</th><th>Estado</th></tr></thead>
        <tbody>
          {runs.length === 0 && <tr><td colSpan={9}>Todavía no hay nóminas.</td></tr>}
          {runs.map((r) => (
            <tr key={r.id} className={r.voided ? "void" : undefined}><td><Link href={`/nomina/${r.id}`}>{r.number}</Link></td><td>{r.kind}</td><td>{r.periodStart} a {r.periodEnd}</td><td>{r.paymentDate}</td>
              <td className="n">{fmt(r.totalGross)}</td><td className="n">{fmt(r.totalDeductions)}</td><td className="n">{fmt(r.totalNet)}</td><td className="n">{fmt(r.totalEmployer)}</td>
              <td>{r.voided ? <span className="tag red">Anulada</span> : <span className="tag green">Contabilizada</span>}</td></tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
