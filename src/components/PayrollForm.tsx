"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { runPayroll } from "@/actions/payroll";
import { computePayrollLine, type PayrollKind, type PayrollParams } from "@/lib/payroll/calc";
import { D, fmt } from "@/lib/money";

type Emp = { id: string; idNumber: string; name: string; monthlySalary: string; hireDate: string; terminationDate: string | null; islrPct: number };

export default function PayrollForm({ employees, params, defaultStart, defaultEnd }: { employees: Emp[]; params: PayrollParams; defaultStart: string; defaultEnd: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<PayrollKind>("quincenal");
  const [start, setStart] = useState(defaultStart), [end, setEnd] = useState(defaultEnd), [pay, setPay] = useState(defaultEnd);
  const [extras, setExtras] = useState<Record<string, { sb: string; nb: string }>>({});
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const norm = (v?: string) => (v && v.trim() ? v.replace(",", ".") : "0");
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start;

  const rows = useMemo(() => (valid ? employees.map((e) => ({
    e, c: computePayrollLine({ monthlySalary: e.monthlySalary, hireDate: e.hireDate, terminationDate: e.terminationDate, islrPct: e.islrPct }, { kind, start, end }, { salaryBonus: norm(extras[e.id]?.sb), nonSalaryBonus: norm(extras[e.id]?.nb) }, params),
  })).filter((x) => x.c.activeDays > 0) : []), [employees, extras, kind, start, end, params, valid]);
  const tot = (f: (c: (typeof rows)[number]["c"]) => ReturnType<typeof D>) => rows.reduce((s, x) => s.plus(f(x.c)), D(0));

  async function submit(ev: React.FormEvent) {
    ev.preventDefault(); setBusy(true); setError(null);
    const res = await runPayroll({ kind, start, end, paymentDate: pay, lines: rows.map(({ e }) => ({ employeeId: e.id, salaryBonus: norm(extras[e.id]?.sb), nonSalaryBonus: norm(extras[e.id]?.nb) })) });
    if (res.ok) router.push(`/nomina/${res.id}?ok=${encodeURIComponent("Nómina procesada y contabilizada.")}`);
    else { setError(res.error); setBusy(false); }
  }

  return (
    <form onSubmit={submit}>
      {error && <p className="msg err" role="alert">{error}</p>}
      <div className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div className="grid2">
          <label>Tipo<select value={kind} onChange={(e) => setKind(e.target.value as PayrollKind)}><option value="quincenal">Quincenal</option><option value="mensual">Mensual</option></select></label>
          <label>Desde<input type="date" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
          <label>Hasta<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} required /></label>
          <label>Fecha de pago<input type="date" value={pay} onChange={(e) => setPay(e.target.value)} required /></label>
        </div>
      </div>
      <div className="scroll" style={{ marginTop: "1rem" }}><table style={{ minWidth: 1100 }}>
        <thead><tr><th>Trabajador</th><th className="n">Sueldo del período</th><th className="n">Bono salarial</th><th className="n">Bono no salarial</th><th className="n">Asignaciones</th><th className="n">IVSS</th><th className="n">Paro forzoso</th><th className="n">FAOV</th><th className="n">ISLR</th><th className="n">Neto</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={10}>No hay trabajadores activos en esas fechas.</td></tr>}
          {rows.map(({ e, c }) => (
            <tr key={e.id}><td>{e.name}<small> · {e.idNumber}</small></td><td className="n">{fmt(c.salary)}</td>
              <td className="n"><input className="n" inputMode="decimal" aria-label={`Bono salarial de ${e.name}`} value={extras[e.id]?.sb ?? ""} onChange={(ev) => setExtras((x) => ({ ...x, [e.id]: { sb: ev.target.value, nb: x[e.id]?.nb ?? "" } }))} style={{ width: 100 }} /></td>
              <td className="n"><input className="n" inputMode="decimal" aria-label={`Bono no salarial de ${e.name}`} value={extras[e.id]?.nb ?? ""} onChange={(ev) => setExtras((x) => ({ ...x, [e.id]: { sb: x[e.id]?.sb ?? "", nb: ev.target.value } }))} style={{ width: 100 }} /></td>
              <td className="n">{fmt(c.gross)}</td><td className="n">{fmt(c.ivssWorker)}</td><td className="n">{fmt(c.rpeWorker)}</td><td className="n">{fmt(c.faovWorker)}</td><td className="n">{fmt(c.islrWorker)}</td><td className="n">{fmt(c.net)}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td>Totales ({rows.length})</td><td className="n">{fmt(tot((c) => c.salary))}</td><td></td><td></td><td className="n">{fmt(tot((c) => c.gross))}</td><td className="n">{fmt(tot((c) => c.ivssWorker))}</td><td className="n">{fmt(tot((c) => c.rpeWorker))}</td><td className="n">{fmt(tot((c) => c.faovWorker))}</td><td className="n">{fmt(tot((c) => c.islrWorker))}</td><td className="n">{fmt(tot((c) => c.net))}</td></tr></tfoot>
      </table></div>
      <p className="muted" style={{ margin: ".75rem 0" }}>Aportes del patrono de esta nómina: <strong>{fmt(tot((c) => c.employerTotal))}</strong> (IVSS, paro forzoso, FAOV e INCES). Los bonos no salariales (por ejemplo alimentación) no generan deducciones.</p>
      <p><button className="primary" type="submit" disabled={busy || rows.length === 0}>{busy ? "Procesando…" : "Procesar y contabilizar nómina"}</button></p>
    </form>
  );
}
