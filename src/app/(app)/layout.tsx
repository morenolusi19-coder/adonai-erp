import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { applyDatabaseUpdates } from "@/actions/maintenance";
import { logout } from "@/actions/auth";
import { pendingTables } from "@/db/bootstrap";
import Nav from "@/components/Nav";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Si la base no tiene las tablas o columnas de esta versión, se muestra un aviso en vez de pantallas con errores.
  const pending = await pendingTables().catch(() => [] as string[]);
  const [co] = await db.select({ name: companies.name, rif: companies.rif }).from(companies).where(eq(companies.id, user.companyId));
  return (
    <div className="shell">
      <aside>
        <div className="brand"><img className="sidebar-logo" src="/adonai-simbolo.png" alt="ADONAI" /><div className="brand-company">{co?.name}<small>{co?.rif}</small></div></div>
        <Nav role={user.role} />
        <div className="who">
          <strong>{user.name}</strong>
          {user.role}
          <form action={logout}><button type="submit">Cerrar sesión</button></form>
        </div>
      </aside>
      <main>
        {pending.length > 0 ? (
          <>
            <h1>Actualización pendiente</h1>
            <p className="msg err" role="alert">Esta versión del sistema necesita actualizar la base de datos ({pending.length} elementos nuevos).</p>
            {user.role === "admin"
              ? <><p className="lead">Pulse el botón para aplicarla. Solo crea lo que falta y no modifica sus datos.</p><form action={applyDatabaseUpdates}><button className="primary" type="submit">Aplicar actualizaciones de base de datos</button></form></>
              : <p className="lead">Avise al administrador del sistema para que la aplique. Podrá seguir trabajando en cuanto termine.</p>}
          </>
        ) : children}
      </main>
    </div>
  );
}
