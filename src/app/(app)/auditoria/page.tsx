import { redirect } from "next/navigation";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, users } from "@/db/schema";
import { requireUser } from "@/lib/session";

export default async function Auditoria({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; entidad?: string; usuario?: string }> }) {
  const u = await requireUser();
  if (u.role !== "admin" && u.role !== "contador") redirect("/dashboard");
  const sp = await searchParams;
  const iso = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const desde = iso(sp.desde), hasta = iso(sp.hasta);
  const filters = [eq(auditLog.companyId, u.companyId)];
  if (desde) filters.push(gte(auditLog.at, sql`${desde}::timestamp`));
  if (hasta) filters.push(lt(auditLog.at, sql`(${hasta}::date + 1)::timestamp`));
  if (sp.entidad) filters.push(eq(auditLog.entity, sp.entidad));
  if (sp.usuario && /^[0-9a-f-]{36}$/.test(sp.usuario)) filters.push(eq(auditLog.userId, sp.usuario));

  const [rows, entities, people] = await Promise.all([
    db.select({ at: auditLog.at, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId, detail: auditLog.detail, who: users.name, username: users.username })
      .from(auditLog).leftJoin(users, eq(users.id, auditLog.userId)).where(and(...filters)).orderBy(desc(auditLog.at)).limit(500),
    db.selectDistinct({ e: auditLog.entity }).from(auditLog).where(eq(auditLog.companyId, u.companyId)).orderBy(auditLog.entity),
    db.selectDistinct({ id: users.id, name: users.name }).from(auditLog).innerJoin(users, eq(users.id, auditLog.userId)).where(eq(auditLog.companyId, u.companyId)).orderBy(users.name),
  ]);
  const fmtAt = (d: Date) => d.toLocaleString("es-VE", { timeZone: "America/Caracas", dateStyle: "short", timeStyle: "medium" });

  return (
    <>
      <h1>Auditoría</h1>
      <p className="lead">Registro de quién hizo qué y cuándo: asientos, documentos, pagos, cierres, cambios de configuración y de usuarios. Se muestran los 500 más recientes. Horas de Caracas.</p>
      <form className="filters" method="get">
        <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
        <label>Módulo<select name="entidad" defaultValue={sp.entidad ?? ""}><option value="">Todos</option>{entities.map((e) => <option key={e.e} value={e.e}>{e.e}</option>)}</select></label>
        <label>Usuario<select name="usuario" defaultValue={sp.usuario ?? ""}><option value="">Todos</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <button className="primary" type="submit">Filtrar</button>
      </form>
      <div className="scroll"><table>
        <thead><tr><th>Fecha y hora</th><th>Usuario</th><th>Acción</th><th>Módulo</th><th>Detalle</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5}>No hay registros con esos filtros.</td></tr>}
          {rows.map((r, i) => (
            <tr key={i}><td style={{ whiteSpace: "nowrap" }}>{fmtAt(r.at)}</td><td>{r.who ?? "Sistema"}{r.username ? <small> · {r.username}</small> : null}</td>
              <td><span className="tag">{r.action}</span></td><td>{r.entity}</td>
              <td className="mono" style={{ fontSize: ".78rem", wordBreak: "break-word" }}>{r.detail ? JSON.stringify(r.detail).slice(0, 220) : ""}</td></tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
