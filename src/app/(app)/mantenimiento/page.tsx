import { redirect } from "next/navigation";
import { applyDatabaseUpdates } from "@/actions/maintenance";
import { pendingTables } from "@/db/bootstrap";
import Notice from "@/components/Notice";
import { requireUser } from "@/lib/session";

export default async function Mantenimiento({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  if (u.role !== "admin") redirect("/dashboard");
  const sp = await searchParams;
  const pending = await pendingTables();
  return (
    <>
      <h1>Mantenimiento</h1>
      <p className="lead">Cuando se publica una versión nueva con módulos adicionales, la base de datos necesita crear sus tablas. Aquí se hace con un clic, sin tocar los datos existentes.</p>
      <Notice error={sp.error} ok={sp.ok} />
      {pending.length === 0
        ? <p className="msg ok">La base de datos está al día.</p>
        : <>
            <p className="msg err">Faltan {pending.length} tablas de esta versión: <span className="mono">{pending.join(", ")}</span>. Hasta actualizar, esos módulos no funcionarán.</p>
            <form action={applyDatabaseUpdates}><button className="primary" type="submit">Aplicar actualizaciones de base de datos</button></form>
            <p><small>Es seguro repetirlo: solo crea lo que falta. Se registra en la auditoría.</small></p>
          </>}
    </>
  );
}
