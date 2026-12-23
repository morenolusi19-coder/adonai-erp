import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { employees, payrollLines, payrollRuns } from "@/db/schema";
import { voidPayroll } from "@/actions/payroll";
import Notice from "@/components/Notice";
import { fmt } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function NominaDetalle({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/dashboard");
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [run] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.id, id), eq(payrollRuns.companyId, u.companyId)));
  if (!run) notFound();
  const lines = await db.select({ l: payrollLines, e: employees }).from(payrollLines).innerJoin(employees, eq(employees.id, payrollLines.employeeId)).where(eq(payrollLines.runId, id)).orderBy(asc(employees.name));
  return (
    <>
      <h1>Nómina {run.number} {run.voided && <span className="tag red">Anulada</span>}</h1>
      <p className="lead">{run.kind} · del {run.periodStart} al {run.periodEnd} · pago {run.paymentDate} · <Link href={`/diario/${run.entryId}`}>ver asiento</Link></p>
      <Notice error={sp.error} ok={sp.ok} />
      <p style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}>
        <a className="btn" href={`/recibos/${run.id}/todos`} target="_blank" rel="noreferrer" style={{ background: "var(--cover)" }}>Recibos de todos (PDF)</a>
        {!run.voided && <form action={voidPayroll}><input type="hidden" name="id" value={run.id} /><button className="danger" type="submit">Anular nómina</button></form>}
      </p>
      <div className="scroll"><table style={{ minWidth: 1200 }}>
        <thead><tr><th>Trabajador</th><th className="n">Sueldo</th><th className="n">Bono salarial</th><th className="n">Bono no salarial</th><th className="n">Asignaciones</th><th className="n">IVSS</th><th className="n">Paro forzoso</th><th className="n">FAOV</th><th className="n">ISLR</th><th className="n">Neto</th><th className="n">Aportes patronales</th><th></th></tr></thead>
        <tbody>{lines.map(({ l, e }) => (
          <tr key={l.id}><td>{e.name}<small> · {e.idNumber}</small></td><td className="n">{fmt(l.salary)}</td><td className="n">{fmt(l.salaryBonus)}</td><td className="n">{fmt(l.nonSalaryBonus)}</td><td className="n">{fmt(l.gross)}</td>
            <td className="n">{fmt(l.ivssWorker)}</td><td className="n">{fmt(l.rpeWorker)}</td><td className="n">{fmt(l.faovWorker)}</td><td className="n">{fmt(l.islrWorker)}</td><td className="n">{fmt(l.net)}</td>
            <td className="n">{fmt(Number(l.ivssEmployer) + Number(l.rpeEmployer) + Number(l.faovEmployer) + Number(l.incesEmployer))}</td>
            <td><a href={`/recibos/${run.id}/${e.id}`} target="_blank" rel="noreferrer">Recibo</a></td></tr>
        ))}</tbody>
        <tfoot><tr><td>Totales ({lines.length})</td><td colSpan={3}></td><td className="n">{fmt(run.totalGross)}</td><td colSpan={4} className="n">Deducciones {fmt(run.totalDeductions)}</td><td className="n">{fmt(run.totalNet)}</td><td className="n">{fmt(run.totalEmployer)}</td><td></td></tr></tfoot>
      </table></div>
    </>
  );
}
