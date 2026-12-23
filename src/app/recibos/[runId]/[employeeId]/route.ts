import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { companies, employees, payrollLines, payrollRuns } from "@/db/schema";
import { payslipPdf, type PayslipData } from "@/lib/pdf/payslip";
import { getSessionUser, WRITERS } from "@/lib/session";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/;

/** Recibo de un trabajador, o de todos los de la nómina con `todos`. Solo administradores y contadores. */
export async function GET(_: Request, { params }: { params: Promise<{ runId: string; employeeId: string }> }) {
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  if (!WRITERS.includes(u.role)) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const { runId, employeeId } = await params;
  if (!UUID.test(runId) || (employeeId !== "todos" && !UUID.test(employeeId))) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const [run] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.id, runId), eq(payrollRuns.companyId, u.companyId)));
  if (!run) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const [co] = await db.select().from(companies).where(eq(companies.id, u.companyId));
  const rows = await db.select({ l: payrollLines, e: employees }).from(payrollLines).innerJoin(employees, eq(employees.id, payrollLines.employeeId))
    .where(employeeId === "todos" ? eq(payrollLines.runId, runId) : and(eq(payrollLines.runId, runId), eq(payrollLines.employeeId, employeeId))).orderBy(asc(employees.name));
  if (rows.length === 0) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const n = Number;
  const data: PayslipData[] = rows.map(({ l, e }) => ({
    company: { name: co.name, rif: co.rif, address: co.address },
    employee: { name: e.name, idNumber: e.idNumber, position: e.position, hireDate: e.hireDate, monthlySalary: n(e.monthlySalary) },
    run: { number: run.number, kind: run.kind, periodStart: run.periodStart, periodEnd: run.periodEnd, paymentDate: run.paymentDate },
    line: { nominalDays: l.nominalDays, mondays: l.mondays, salary: n(l.salary), salaryBonus: n(l.salaryBonus), nonSalaryBonus: n(l.nonSalaryBonus), gross: n(l.gross), ivssWorker: n(l.ivssWorker), rpeWorker: n(l.rpeWorker), faovWorker: n(l.faovWorker), islrWorker: n(l.islrWorker), deductions: n(l.deductions), net: n(l.net) },
  }));
  return new NextResponse(Buffer.from(await payslipPdf(data)), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="recibos-${run.number}.pdf"` } });
}
