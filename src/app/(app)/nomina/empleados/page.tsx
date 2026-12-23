import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { employees } from "@/db/schema";
import { createEmployee, updateEmployee } from "@/actions/payroll";
import Notice from "@/components/Notice";
import { fmt, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Empleados({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/dashboard");
  const sp = await searchParams;
  const list = await db.select().from(employees).where(eq(employees.companyId, u.companyId)).orderBy(asc(employees.name));
  return (
    <>
      <h1>Empleados</h1>
      <p className="lead">Salario mensual, fecha de ingreso y % de retención de ISLR según el AR-I de cada trabajador. Para dar de baja a alguien, indique su fecha de egreso.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <div className="scroll"><table>
        <thead><tr><th>Cédula</th><th>Nombre</th><th>Cargo</th><th>Ingreso</th><th className="n">Salario mensual</th><th className="n">ISLR %</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {list.length === 0 && <tr><td colSpan={8}>Aún no hay empleados.</td></tr>}
          {list.map((e) => (
            <tr key={e.id} className={e.active ? undefined : "void"}><td className="mono">{e.idNumber}</td><td>{e.name}</td><td>{e.position}</td><td>{e.hireDate}</td><td className="n">{fmt(e.monthlySalary)}</td><td className="n">{Number(e.islrPct)}</td>
              <td>{e.active ? <span className="tag green">Activo</span> : <span className="tag red">Egresó {e.terminationDate}</span>}</td>
              <td><details><summary>Editar</summary>
                <form action={updateEmployee} className="inline" style={{ marginTop: ".5rem" }}>
                  <input type="hidden" name="id" value={e.id} />
                  <label>Salario mensual<input className="n" name="monthlySalary" defaultValue={e.monthlySalary} inputMode="decimal" required style={{ width: 120 }} /></label>
                  <label>ISLR %<input className="n" name="islrPct" defaultValue={Number(e.islrPct)} inputMode="decimal" style={{ width: 70 }} /></label>
                  <label>Cargo<input name="position" defaultValue={e.position} /></label>
                  <label>Egreso<input type="date" name="terminationDate" defaultValue={e.terminationDate ?? ""} /></label>
                  <button className="ghost" type="submit">Guardar</button>
                </form></details></td></tr>
          ))}
        </tbody>
      </table></div>
      <h2>Nuevo empleado</h2>
      <form action={createEmployee} className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div className="grid2">
          <label>Cédula<input name="idNumber" required maxLength={20} placeholder="V-12345678" /></label>
          <label>Nombre completo<input name="name" required maxLength={160} /></label>
          <label>Cargo<input name="position" maxLength={120} /></label>
          <label>Fecha de ingreso<input type="date" name="hireDate" defaultValue={today()} required /></label>
          <label>Salario mensual (Bs.)<input className="n" name="monthlySalary" inputMode="decimal" required /></label>
          <label>Retención ISLR (%)<input className="n" name="islrPct" inputMode="decimal" defaultValue="0" /></label>
        </div>
        <div><button className="primary" type="submit">Guardar empleado</button></div>
      </form>
    </>
  );
}
