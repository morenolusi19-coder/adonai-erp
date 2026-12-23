import Decimal from "decimal.js";
import { D } from "@/lib/money";

/**
 * Cálculos de nómina. Todas las tasas, topes y bases vienen de parámetros editables (payroll_params) porque la
 * normativa cambia y las fuentes difieren en algunos puntos (base del FAOV, tope del paro forzoso). Nada está fijo en el código.
 */
export type PayrollParams = {
  minWage: number;
  ivssWorkerPct: number; ivssEmployerPct: number; ivssCapMultiple: number;
  rpeWorkerPct: number; rpeEmployerPct: number; rpeCapMultiple: number; // tope 0 = sin tope
  faovWorkerPct: number; faovEmployerPct: number; faovBase: "integral" | "normal";
  incesEmployerPct: number;
  ivssMode: "lunes" | "mensual";
  profitDays: number; // días de utilidades que paga la empresa (mínimo legal 30)
};
export type EmployeeInput = { monthlySalary: string; hireDate: string; terminationDate: string | null; islrPct: number };

export const DEFAULT_PARAMS: PayrollParams = {
  minWage: 130, ivssWorkerPct: 4, ivssEmployerPct: 9, ivssCapMultiple: 5, rpeWorkerPct: 0.5, rpeEmployerPct: 2, rpeCapMultiple: 10,
  faovWorkerPct: 1, faovEmployerPct: 2, faovBase: "integral", incesEmployerPct: 2, ivssMode: "lunes", profitDays: 30,
};

const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const nn = (v: string | number) => { const d = D(v || 0); return d.isNaN() || d.isNegative() ? D(0) : d; };
const dayNum = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
export const daysBetween = (a: string, b: string) => dayNum(b) - dayNum(a) + 1; // inclusivo
export const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

/** Lunes dentro de un rango (el IVSS y el paro forzoso cotizan por semana, contando los lunes del período). */
export function countMondays(from: string, to: string) {
  let n = 0;
  for (let d = dayNum(from); d <= dayNum(to); d++) if ((d + 3) % 7 === 0) n++; // el día 0 (1/1/1970) fue jueves
  return Math.max(0, n);
}

/** Años completos de servicio a una fecha. */
export function yearsCompleted(hire: string, ref: string) {
  let y = +ref.slice(0, 4) - +hire.slice(0, 4);
  if (ref.slice(5) < hire.slice(5)) y--;
  return Math.max(0, y);
}
/** Días de vacaciones y de bono vacacional del año de servicio en curso: 15 + 1 por año cumplido, máximo 30. */
export const vacationDays = (years: number) => Math.min(30, 15 + years);

/** Factor del salario integral: 1 + alícuota de utilidades + alícuota de bono vacacional. */
export function integralFactor(years: number, profitDays: number) {
  return D(1).plus(D(profitDays).div(360)).plus(D(vacationDays(years)).div(360));
}

export type PayrollKind = "quincenal" | "mensual";

export function computePayrollLine(emp: EmployeeInput, run: { kind: PayrollKind; start: string; end: string }, extras: { salaryBonus?: string; nonSalaryBonus?: string }, p: PayrollParams) {
  const monthly = nn(emp.monthlySalary);
  const nominalDays = run.kind === "quincenal" ? 15 : 30;
  const aStart = emp.hireDate > run.start ? emp.hireDate : run.start;
  const aEnd = emp.terminationDate && emp.terminationDate < run.end ? emp.terminationDate : run.end;
  const activeDays = aEnd < aStart ? 0 : daysBetween(aStart, aEnd);
  const ratio = D(activeDays).div(daysBetween(run.start, run.end));
  const mondays = activeDays > 0 ? countMondays(aStart, aEnd) : 0;
  const years = yearsCompleted(emp.hireDate, run.end);

  const salary = r2(monthly.times(nominalDays).div(30).times(ratio));
  const salaryBonus = activeDays > 0 ? nn(extras.salaryBonus ?? 0) : D(0);
  const nonSalaryBonus = activeDays > 0 ? nn(extras.nonSalaryBonus ?? 0) : D(0);
  const salarial = salary.plus(salaryBonus);
  const monthlyNormal = monthly.plus(salaryBonus.times(30).div(nominalDays));

  // IVSS y paro forzoso: por semana (lunes del período) sobre el salario normal topado, o por mes completo.
  const social = (workerPct: number, employerPct: number, capMultiple: number) => {
    const cap = capMultiple > 0 ? D(p.minWage).times(capMultiple) : null;
    if (p.ivssMode === "lunes") {
      const baseMonthly = cap ? Decimal.min(monthlyNormal, cap) : monthlyNormal;
      const weekly = baseMonthly.times(12).div(52);
      return { worker: r2(weekly.times(workerPct).div(100).times(mondays)), employer: r2(weekly.times(employerPct).div(100).times(mondays)) };
    }
    const base = cap ? Decimal.min(salarial, cap.times(nominalDays).div(30).times(ratio)) : salarial;
    return { worker: r2(base.times(workerPct).div(100)), employer: r2(base.times(employerPct).div(100)) };
  };
  const ivss = social(p.ivssWorkerPct, p.ivssEmployerPct, p.ivssCapMultiple);
  const rpe = social(p.rpeWorkerPct, p.rpeEmployerPct, p.rpeCapMultiple);

  const faovBase = p.faovBase === "integral" ? salarial.times(integralFactor(years, p.profitDays)) : salarial;
  const faovWorker = r2(faovBase.times(p.faovWorkerPct).div(100));
  const faovEmployer = r2(faovBase.times(p.faovEmployerPct).div(100));
  const incesEmployer = r2(salarial.times(p.incesEmployerPct).div(100));
  const islrWorker = r2(salarial.times(emp.islrPct).div(100));

  const gross = salarial.plus(nonSalaryBonus);
  const deductions = ivss.worker.plus(rpe.worker).plus(faovWorker).plus(islrWorker);
  const employerTotal = ivss.employer.plus(rpe.employer).plus(faovEmployer).plus(incesEmployer);
  return {
    nominalDays, activeDays, mondays, salary, salaryBonus, nonSalaryBonus, gross,
    ivssWorker: ivss.worker, rpeWorker: rpe.worker, faovWorker, islrWorker, deductions, net: gross.minus(deductions),
    ivssEmployer: ivss.employer, rpeEmployer: rpe.employer, faovEmployer, incesEmployer, employerTotal,
  };
}
export type PayrollLineCalc = ReturnType<typeof computePayrollLine>;

/**
 * Provisión mensual de beneficios laborales (LOTTT), con el salario mensual del trabajador:
 * - prestaciones: 5 días de salario integral por mes (15 por trimestre) + los días adicionales anuales (2 por año de servicio, máx. 30) repartidos en 12 meses;
 * - vacaciones y bono vacacional: (15 + 1 por año cumplido, máx. 30) / 12 meses × salario normal diario;
 * - utilidades: días de utilidades de la empresa / 12 × salario normal diario.
 * Se prorratea por los días del mes en que el trabajador estuvo activo.
 */
export function computeProvision(emp: EmployeeInput, year: number, month: number, p: PayrollParams) {
  const start = `${year}-${String(month).padStart(2, "0")}-01`, end = lastDayOfMonth(year, month);
  const aStart = emp.hireDate > start ? emp.hireDate : start;
  const aEnd = emp.terminationDate && emp.terminationDate < end ? emp.terminationDate : end;
  const activeDays = aEnd < aStart ? 0 : daysBetween(aStart, aEnd);
  const fraction = D(activeDays).div(daysBetween(start, end));
  const years = yearsCompleted(emp.hireDate, end);
  const normalDaily = nn(emp.monthlySalary).div(30);
  const integralDaily = normalDaily.times(integralFactor(years, p.profitDays));
  const extraDays = years >= 1 ? Math.min(2 * years, 30) : 0;
  const vd = vacationDays(years);
  const prestaciones = r2(integralDaily.times(D(5).plus(D(extraDays).div(12))).times(fraction));
  const vacaciones = r2(normalDaily.times(vd).div(12).times(fraction));
  const bonoVacacional = r2(normalDaily.times(vd).div(12).times(fraction));
  const utilidades = r2(normalDaily.times(p.profitDays).div(12).times(fraction));
  return { activeDays, years, prestaciones, vacaciones, bonoVacacional, utilidades, total: prestaciones.plus(vacaciones).plus(bonoVacacional).plus(utilidades) };
}
