"use server";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import Decimal from "decimal.js";
import { db, type Tx } from "@/db";
import { employees, journalEntries, payrollLines, payrollParams, payrollProvisions, payrollRuns } from "@/db/schema";
import { AccountingError, audit, postEntry, voidEntry, type LineInput } from "@/lib/accounting/engine";
import { requireLinks } from "@/lib/accounting/links";
import { nextSequence } from "@/lib/accounting/sequence";
import { D, MESES, today } from "@/lib/money";
import { computePayrollLine, computeProvision, daysBetween, DEFAULT_PARAMS, lastDayOfMonth, type PayrollParams } from "@/lib/payroll/calc";
import { requireUser, WRITERS } from "@/lib/session";

const enc = encodeURIComponent;
const money = z.string().default("0").transform((v) => v.replace(",", ".")).refine((v) => { const d = D(v || 0); return !d.isNaN() && !d.isNegative() && d.decimalPlaces() <= 2; }, "Monto no válido (máximo 2 decimales).");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.");

/** La nómina contiene sueldos: solo administradores y contadores. */
async function payrollUser() {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/dashboard");
  return u;
}

export async function loadParams(q: Pick<typeof db, "select">, companyId: string): Promise<PayrollParams> {
  const [r] = await q.select().from(payrollParams).where(eq(payrollParams.companyId, companyId));
  if (!r) return DEFAULT_PARAMS;
  return {
    minWage: Number(r.minWage), ivssWorkerPct: Number(r.ivssWorkerPct), ivssEmployerPct: Number(r.ivssEmployerPct), ivssCapMultiple: Number(r.ivssCapMultiple),
    rpeWorkerPct: Number(r.rpeWorkerPct), rpeEmployerPct: Number(r.rpeEmployerPct), rpeCapMultiple: Number(r.rpeCapMultiple),
    faovWorkerPct: Number(r.faovWorkerPct), faovEmployerPct: Number(r.faovEmployerPct), faovBase: r.faovBase === "normal" ? "normal" : "integral",
    incesEmployerPct: Number(r.incesEmployerPct), ivssMode: r.ivssMode === "mensual" ? "mensual" : "lunes", profitDays: r.profitDays,
  };
}

export async function saveParams(fd: FormData) {
  const u = await payrollUser();
  const fail = (m: string): never => redirect(`/nomina/parametros?error=${enc(m)}`);
  if (u.role !== "admin") fail("Solo un administrador puede cambiar los parámetros de ley.");
  const n = (max: number) => z.coerce.number().min(0).max(max);
  const p = z.object({
    minWage: n(1e9), ivssWorkerPct: n(100), ivssEmployerPct: n(100), ivssCapMultiple: n(1000), rpeWorkerPct: n(100), rpeEmployerPct: n(100), rpeCapMultiple: n(1000),
    faovWorkerPct: n(100), faovEmployerPct: n(100), faovBase: z.enum(["integral", "normal"]), incesEmployerPct: n(100), ivssMode: z.enum(["lunes", "mensual"]),
    profitDays: z.coerce.number().int().min(30, "Las utilidades no pueden ser menos de 30 días.").max(120, "Las utilidades no pueden superar 120 días."),
  }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  const v = {
    minWage: String(d.minWage), ivssWorkerPct: String(d.ivssWorkerPct), ivssEmployerPct: String(d.ivssEmployerPct), ivssCapMultiple: String(d.ivssCapMultiple),
    rpeWorkerPct: String(d.rpeWorkerPct), rpeEmployerPct: String(d.rpeEmployerPct), rpeCapMultiple: String(d.rpeCapMultiple),
    faovWorkerPct: String(d.faovWorkerPct), faovEmployerPct: String(d.faovEmployerPct), faovBase: d.faovBase, incesEmployerPct: String(d.incesEmployerPct),
    ivssMode: d.ivssMode, profitDays: d.profitDays, updatedAt: new Date(),
  };
  await db.transaction(async (tx) => {
    await tx.insert(payrollParams).values({ companyId: u.companyId, ...v }).onConflictDoUpdate({ target: payrollParams.companyId, set: v });
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "EDITAR", entity: "payroll_params", detail: d });
  });
  revalidatePath("/nomina/parametros");
  redirect("/nomina/parametros?ok=1");
}

const empSchema = z.object({
  idNumber: z.string().trim().min(5, "Indique la cédula.").max(20), name: z.string().trim().min(3, "Indique el nombre.").max(160),
  position: z.string().trim().max(120).default(""), hireDate: isoDate, monthlySalary: money,
  islrPct: z.coerce.number().min(0, "El % de ISLR no puede ser negativo.").max(100),
});

export async function createEmployee(fd: FormData) {
  const u = await payrollUser();
  const fail = (m: string): never => redirect(`/nomina/empleados?error=${enc(m)}`);
  const p = empSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  if (D(d.monthlySalary).lte(0)) return fail("El salario mensual debe ser mayor que cero.");
  const [dup] = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.companyId, u.companyId), eq(employees.idNumber, d.idNumber)));
  if (dup) return fail(`Ya existe un trabajador con la cédula ${d.idNumber}.`);
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(employees).values({ ...d, monthlySalary: D(d.monthlySalary).toFixed(2), islrPct: String(d.islrPct), companyId: u.companyId }).returning({ id: employees.id });
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "CREAR", entity: "employees", entityId: row.id, detail: { idNumber: d.idNumber } });
  });
  revalidatePath("/nomina/empleados");
  redirect("/nomina/empleados?ok=1");
}

export async function updateEmployee(fd: FormData) {
  const u = await payrollUser();
  const id = String(fd.get("id"));
  const fail = (m: string): never => redirect(`/nomina/empleados?error=${enc(m)}`);
  const p = z.object({ monthlySalary: money, islrPct: z.coerce.number().min(0).max(100), position: z.string().trim().max(120).default(""), terminationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  if (D(d.monthlySalary).lte(0)) return fail("El salario mensual debe ser mayor que cero.");
  await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(employees).where(and(eq(employees.id, id), eq(employees.companyId, u.companyId)));
    if (!cur) throw new AccountingError("El trabajador no existe.");
    if (d.terminationDate && d.terminationDate < cur.hireDate) throw new AccountingError("La fecha de egreso no puede ser anterior al ingreso.");
    await tx.update(employees).set({ monthlySalary: D(d.monthlySalary).toFixed(2), islrPct: String(d.islrPct), position: d.position, terminationDate: d.terminationDate || null, active: !d.terminationDate }).where(eq(employees.id, id));
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "EDITAR", entity: "employees", entityId: id, detail: { salarioAnterior: cur.monthlySalary, salarioNuevo: D(d.monthlySalary).toFixed(2), egreso: d.terminationDate || null } });
  }).catch((e) => { if (e instanceof AccountingError) return fail(e.message); throw e; });
  revalidatePath("/nomina/empleados");
  redirect("/nomina/empleados?ok=1");
}

// ── Corrida de nómina ───────────────────────────────────────────────────────
const runSchema = z.object({
  kind: z.enum(["quincenal", "mensual"]), start: isoDate, end: isoDate, paymentDate: isoDate,
  lines: z.array(z.object({ employeeId: z.string().uuid(), salaryBonus: money, nonSalaryBonus: money })).min(1, "No hay trabajadores en la nómina.").max(2000),
});

export async function runPayroll(raw: unknown): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) return { ok: false, error: "Su rol no permite procesar nóminas." };
  const p = runSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const d = p.data;
  const len = daysBetween(d.start, d.end);
  if (len < 1) return { ok: false, error: "La fecha final debe ser igual o posterior a la inicial." };
  if (d.kind === "quincenal" && len > 16) return { ok: false, error: "Una quincena no puede durar más de 16 días." };
  if (d.kind === "mensual" && len > 31) return { ok: false, error: "Un mes no puede durar más de 31 días." };
  try {
    const id = await db.transaction(async (tx) => {
      const params = await loadParams(tx, u.companyId);
      const ids = d.lines.map((l) => l.employeeId);
      if (new Set(ids).size !== ids.length) throw new AccountingError("Un trabajador aparece repetido.");
      const emps = await tx.select().from(employees).where(and(eq(employees.companyId, u.companyId), inArray(employees.id, ids))).for("update");
      if (emps.length !== ids.length) throw new AccountingError("Uno de los trabajadores no existe.");

      // Un trabajador no puede cobrar dos veces el mismo día.
      const overlap = await tx.select({ name: employees.name, number: payrollRuns.number }).from(payrollLines)
        .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId)).innerJoin(employees, eq(employees.id, payrollLines.employeeId))
        .where(and(eq(payrollRuns.companyId, u.companyId), eq(payrollRuns.voided, false), inArray(payrollLines.employeeId, ids), lte(payrollRuns.periodStart, d.end), gte(payrollRuns.periodEnd, d.start)));
      if (overlap.length) throw new AccountingError(`${overlap[0].name} ya está incluido en la nómina ${overlap[0].number} que cubre esas fechas.`);

      const calcs = d.lines.map((l) => {
        const e = emps.find((x) => x.id === l.employeeId)!;
        return { e, c: computePayrollLine({ monthlySalary: e.monthlySalary, hireDate: e.hireDate, terminationDate: e.terminationDate, islrPct: Number(e.islrPct) }, { kind: d.kind, start: d.start, end: d.end }, { salaryBonus: l.salaryBonus, nonSalaryBonus: l.nonSalaryBonus }, params) };
      }).filter((x) => x.c.activeDays > 0);
      if (calcs.length === 0) throw new AccountingError("Ningún trabajador estuvo activo en ese período.");

      const sum = (f: (c: (typeof calcs)[number]["c"]) => Decimal) => calcs.reduce((s, x) => s.plus(f(x.c)), D(0));
      const gross = sum((c) => c.gross), net = sum((c) => c.net), islr = sum((c) => c.islrWorker), employer = sum((c) => c.employerTotal);
      const workerContrib = sum((c) => c.ivssWorker.plus(c.rpeWorker).plus(c.faovWorker));
      const deductions = sum((c) => c.deductions);
      if (net.lt(0) || calcs.some((x) => x.c.net.lt(0))) throw new AccountingError("Un trabajador resulta con neto negativo: revise sus deducciones.");

      const L = await requireLinks(tx, u.companyId, ["nomina_gasto_sueldos", "nomina_gasto_aportes", "nomina_por_pagar", "nomina_retenciones", "ret_islr_por_enterar"]);
      const year = d.end.slice(0, 4);
      const number = `NM-${year}-${String(await nextSequence(tx, u.companyId, `NM-${year}`)).padStart(6, "0")}`;
      const lines: LineInput[] = [
        { accountId: L.nomina_gasto_sueldos, debit: gross.toFixed(2), memo: "Sueldos y bonos" },
        ...(employer.gt(0) ? [{ accountId: L.nomina_gasto_aportes, debit: employer.toFixed(2), memo: "Aportes patronales" }] : []),
        { accountId: L.nomina_por_pagar, credit: net.toFixed(2), memo: "Neto a pagar" },
        ...(workerContrib.plus(employer).gt(0) ? [{ accountId: L.nomina_retenciones, credit: workerContrib.plus(employer).toFixed(2), memo: "IVSS, paro forzoso, FAOV e INCES" }] : []),
        ...(islr.gt(0) ? [{ accountId: L.ret_islr_por_enterar, credit: islr.toFixed(2), memo: "ISLR retenido a trabajadores" }] : []),
      ];
      const entry = await postEntry(tx, { companyId: u.companyId, userId: u.id, date: d.end, source: "NOM", sourceRef: number, concept: `Nómina ${d.kind} del ${d.start} al ${d.end}`, lines });
      const [run] = await tx.insert(payrollRuns).values({
        companyId: u.companyId, number, kind: d.kind, periodStart: d.start, periodEnd: d.end, paymentDate: d.paymentDate, entryId: entry.id,
        totalGross: gross.toFixed(2), totalDeductions: deductions.toFixed(2), totalNet: net.toFixed(2), totalEmployer: employer.toFixed(2), createdBy: u.id,
      }).returning({ id: payrollRuns.id });
      await tx.insert(payrollLines).values(calcs.map(({ e, c }) => ({
        runId: run.id, employeeId: e.id, nominalDays: c.nominalDays, mondays: c.mondays, salary: c.salary.toFixed(2), salaryBonus: c.salaryBonus.toFixed(2), nonSalaryBonus: c.nonSalaryBonus.toFixed(2),
        gross: c.gross.toFixed(2), ivssWorker: c.ivssWorker.toFixed(2), rpeWorker: c.rpeWorker.toFixed(2), faovWorker: c.faovWorker.toFixed(2), islrWorker: c.islrWorker.toFixed(2),
        deductions: c.deductions.toFixed(2), net: c.net.toFixed(2), ivssEmployer: c.ivssEmployer.toFixed(2), rpeEmployer: c.rpeEmployer.toFixed(2), faovEmployer: c.faovEmployer.toFixed(2), incesEmployer: c.incesEmployer.toFixed(2),
      })));
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "PROCESAR_NOMINA", entity: "payroll_runs", entityId: run.id, detail: { number, trabajadores: calcs.length, neto: net.toFixed(2), asiento: entry.number } });
      return run.id;
    });
    revalidatePath("/nomina"); revalidatePath("/diario");
    return { ok: true, id };
  } catch (e) {
    if (e instanceof AccountingError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function voidPayroll(fd: FormData) {
  const u = await payrollUser();
  const id = String(fd.get("id"));
  let error: string | null = null;
  try {
    await db.transaction(async (tx) => {
      const [run] = await tx.select().from(payrollRuns).where(and(eq(payrollRuns.id, id), eq(payrollRuns.companyId, u.companyId)));
      if (!run) throw new AccountingError("La nómina no existe.");
      if (run.voided) throw new AccountingError("Ya está anulada.");
      const [orig] = await tx.select({ status: journalEntries.status }).from(journalEntries).where(eq(journalEntries.id, run.entryId));
      if (orig?.status !== "anulado") await voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId: run.entryId, date: today() });
      await tx.update(payrollRuns).set({ voided: true }).where(eq(payrollRuns.id, run.id));
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "ANULAR", entity: "payroll_runs", entityId: run.id, detail: { number: run.number } });
    });
  } catch (e) { if (e instanceof AccountingError) error = e.message; else throw e; }
  revalidatePath("/nomina");
  redirect(error ? `/nomina/${id}?error=${enc(error)}` : `/nomina/${id}?ok=${enc("Nómina anulada con su asiento de reverso.")}`);
}

// ── Provisión mensual de beneficios laborales ───────────────────────────────
export async function provisionPlan(q: Pick<typeof db, "select">, companyId: string, year: number, month: number) {
  const params = await loadParams(q, companyId);
  const list = await q.select().from(employees).where(eq(employees.companyId, companyId));
  const rows = list.map((e) => ({ e, c: computeProvision({ monthlySalary: e.monthlySalary, hireDate: e.hireDate, terminationDate: e.terminationDate, islrPct: Number(e.islrPct) }, year, month, params) }))
    .filter((x) => x.c.activeDays > 0 && x.c.total.gt(0)).sort((a, b) => a.e.name.localeCompare(b.e.name));
  return { rows, total: rows.reduce((s, x) => s.plus(x.c.total), D(0)) };
}

export async function runProvision(fd: FormData) {
  const u = await payrollUser();
  const year = Number(fd.get("year")), month = Number(fd.get("month"));
  const back = `/nomina/provisiones?year=${year}&month=${month}`;
  const fail = (m: string): never => redirect(`${back}&error=${enc(m)}`);
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) fail("Período no válido.");
  try {
    await db.transaction(async (tx: Tx) => {
      const [exists] = await tx.select({ id: payrollProvisions.id }).from(payrollProvisions).where(and(eq(payrollProvisions.companyId, u.companyId), eq(payrollProvisions.year, year), eq(payrollProvisions.month, month), eq(payrollProvisions.voided, false)));
      if (exists) throw new AccountingError(`La provisión de ${MESES[month - 1]} de ${year} ya fue contabilizada. Anúlela primero si necesita rehacerla.`);
      const plan = await provisionPlan(tx, u.companyId, year, month);
      if (plan.rows.length === 0) throw new AccountingError("No hay trabajadores con provisión pendiente en ese mes.");
      const L = await requireLinks(tx, u.companyId, ["nomina_gasto_provision", "nomina_provision"]);
      const entry = await postEntry(tx, { companyId: u.companyId, userId: u.id, date: lastDayOfMonth(year, month), source: "PROV", sourceRef: `${year}-${String(month).padStart(2, "0")}`,
        concept: `Provisión de prestaciones, vacaciones, bono vacacional y utilidades ${MESES[month - 1]} ${year}`,
        lines: [{ accountId: L.nomina_gasto_provision, debit: plan.total.toFixed(2) }, { accountId: L.nomina_provision, credit: plan.total.toFixed(2) }] });
      const detail = plan.rows.map(({ e, c }) => ({ employeeId: e.id, name: e.name, prestaciones: c.prestaciones.toFixed(2), vacaciones: c.vacaciones.toFixed(2), bonoVacacional: c.bonoVacacional.toFixed(2), utilidades: c.utilidades.toFixed(2), total: c.total.toFixed(2) }));
      const [row] = await tx.insert(payrollProvisions).values({ companyId: u.companyId, year, month, entryId: entry.id, total: plan.total.toFixed(2), detail, createdBy: u.id }).returning({ id: payrollProvisions.id });
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "PROVISIONAR", entity: "payroll_provisions", entityId: row.id, detail: { year, month, total: plan.total.toFixed(2), asiento: entry.number } });
    });
  } catch (e) {
    if (e instanceof AccountingError) return fail(e.message);
    if (String(e).includes("provision_month_active")) return fail("Otra persona acaba de contabilizar esa provisión.");
    throw e;
  }
  revalidatePath("/nomina/provisiones");
  redirect(`${back}&ok=${enc("Provisión contabilizada.")}`);
}

export async function voidProvision(fd: FormData) {
  const u = await payrollUser();
  const id = String(fd.get("id"));
  let error: string | null = null, year = new Date().getFullYear(), month = 1;
  try {
    await db.transaction(async (tx) => {
      const [r] = await tx.select().from(payrollProvisions).where(and(eq(payrollProvisions.id, id), eq(payrollProvisions.companyId, u.companyId)));
      if (!r) throw new AccountingError("La provisión no existe.");
      year = r.year; month = r.month;
      if (r.voided) throw new AccountingError("Ya está anulada.");
      const [orig] = await tx.select({ status: journalEntries.status }).from(journalEntries).where(eq(journalEntries.id, r.entryId));
      if (orig?.status !== "anulado") await voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId: r.entryId, date: today() });
      await tx.update(payrollProvisions).set({ voided: true }).where(eq(payrollProvisions.id, r.id));
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "ANULAR", entity: "payroll_provisions", entityId: r.id, detail: { year: r.year, month: r.month } });
    });
  } catch (e) { if (e instanceof AccountingError) error = e.message; else throw e; }
  revalidatePath("/nomina/provisiones");
  const back = `/nomina/provisiones?year=${year}&month=${month}`;
  redirect(error ? `${back}&error=${enc(error)}` : `${back}&ok=${enc("Provisión anulada con su asiento de reverso.")}`);
}
