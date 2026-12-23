import { redirect } from "next/navigation";
import { loadParams, saveParams } from "@/actions/payroll";
import { db } from "@/db";
import Notice from "@/components/Notice";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Parametros({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/dashboard");
  const sp = await searchParams;
  const p = await loadParams(db, u.companyId);
  const admin = u.role === "admin";
  const f = (name: string, label: string, value: number, hint?: string) => (
    <label>{label}<input className="n" name={name} defaultValue={value} inputMode="decimal" disabled={!admin} required />{hint && <small>{hint}</small>}</label>
  );
  return (
    <>
      <h1>Parámetros de ley de nómina</h1>
      <p className="lead">Todo lo que cambia con la normativa está aquí y no en el código. Los valores iniciales son los habituales; <strong>confírmelos con su contador o asesor laboral</strong>, porque la normativa venezolana está en revisión y las fuentes difieren en varios puntos.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <form action={saveParams} className="panel" style={{ display: "grid", gap: "1rem" }}>
        <h2 style={{ margin: 0 }}>Base</h2>
        <div className="grid2">
          {f("minWage", "Salario mínimo mensual (Bs.)", p.minWage, "Define los topes de IVSS y paro forzoso.")}
          {f("profitDays", "Días de utilidades que paga la empresa", p.profitDays, "Mínimo 30, máximo 120.")}
        </div>
        <h2 style={{ margin: 0 }}>IVSS (seguro social)</h2>
        <div className="grid2">
          {f("ivssWorkerPct", "Trabajador (%)", p.ivssWorkerPct)}
          {f("ivssEmployerPct", "Patrono (%)", p.ivssEmployerPct, "9, 10 u 11 según el riesgo de la empresa.")}
          {f("ivssCapMultiple", "Tope (veces el salario mínimo)", p.ivssCapMultiple, "0 = sin tope.")}
          <label>Forma de cálculo<select name="ivssMode" defaultValue={p.ivssMode} disabled={!admin}><option value="lunes">Semanal (por lunes del período)</option><option value="mensual">Sobre el sueldo del período</option></select></label>
        </div>
        <h2 style={{ margin: 0 }}>Régimen prestacional de empleo (paro forzoso)</h2>
        <div className="grid2">
          {f("rpeWorkerPct", "Trabajador (%)", p.rpeWorkerPct)}
          {f("rpeEmployerPct", "Patrono (%)", p.rpeEmployerPct)}
          {f("rpeCapMultiple", "Tope (veces el salario mínimo)", p.rpeCapMultiple, "0 = sin tope. Confirme el tope vigente.")}
        </div>
        <h2 style={{ margin: 0 }}>FAOV e INCES</h2>
        <div className="grid2">
          {f("faovWorkerPct", "FAOV trabajador (%)", p.faovWorkerPct)}
          {f("faovEmployerPct", "FAOV patrono (%)", p.faovEmployerPct)}
          <label>Base del FAOV<select name="faovBase" defaultValue={p.faovBase} disabled={!admin}><option value="integral">Salario integral</option><option value="normal">Salario normal</option></select><small>Confirme la base vigente con su asesor.</small></label>
          {f("incesEmployerPct", "INCES patrono (%)", p.incesEmployerPct, "0 si la empresa no está obligada.")}
        </div>
        {admin ? <div><button className="primary" type="submit">Guardar parámetros</button></div> : <p className="muted">Solo un administrador puede cambiar estos valores.</p>}
      </form>
      <p><small>El INCES del trabajador (0,5 % sobre utilidades) y el ISLR sobre utilidades se calculan al pagar utilidades, que este módulo aún no procesa. La unidad tributaria se ajusta en Configuración.</small></p>
    </>
  );
}
