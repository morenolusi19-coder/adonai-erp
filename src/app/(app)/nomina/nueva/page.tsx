import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { employees } from "@/db/schema";
import { loadParams } from "@/actions/payroll";
import PayrollForm from "@/components/PayrollForm";
import { lastDayOfMonth } from "@/lib/payroll/calc";
import { today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function NuevaNomina() {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/dashboard");
  const [list, params] = await Promise.all([db.select().from(employees).where(and(eq(employees.companyId, u.companyId), eq(employees.active, true))).orderBy(asc(employees.name)), loadParams(db, u.companyId)]);
  const y = Number(today().slice(0, 4)), m = Number(today().slice(5, 7)), day = Number(today().slice(8, 10));
  const mm = String(m).padStart(2, "0");
  const first = day <= 15;
  return (
    <>
      <h1>Nueva nómina</h1>
      <p className="lead">Elija el período y, si corresponde, los bonos de cada trabajador. Se calculan IVSS, paro forzoso, FAOV e ISLR con los <a href="/nomina/parametros">parámetros de ley</a> y se genera el asiento contable.</p>
      <PayrollForm employees={list.map((e) => ({ id: e.id, idNumber: e.idNumber, name: e.name, monthlySalary: e.monthlySalary, hireDate: e.hireDate, terminationDate: e.terminationDate, islrPct: Number(e.islrPct) }))} params={params}
        defaultStart={first ? `${y}-${mm}-01` : `${y}-${mm}-16`} defaultEnd={first ? `${y}-${mm}-15` : lastDayOfMonth(y, m)} />
    </>
  );
}
