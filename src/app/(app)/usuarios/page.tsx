import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, users } from "@/db/schema";
import { requireUser } from "@/lib/session";
import { changeOwnPassword, createUser, resetUserPassword, setUserActive, setUserRole } from "@/actions/auth";

export default async function UsuariosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const current = await requireUser();
  const sp = await searchParams;
  const admin = current.role === "admin";
  const rows = admin ? await db.select({
    id: users.id, username: users.username, name: users.name, email: users.email,
    active: users.active, role: memberships.role,
  }).from(users).innerJoin(memberships, eq(memberships.userId, users.id))
    .where(eq(memberships.companyId, current.companyId)).orderBy(asc(users.name)) : [];

  return (
    <>
      <h1>Usuarios y accesos</h1>
      <p className="lead">Administre las cuentas de acceso y mantenga protegidas las credenciales de ADONAI ERP.</p>
      {sp.error && <p className="msg err">{sp.error}</p>}
      {sp.passwordError && <p className="msg err">{sp.passwordError}</p>}
      {(sp.created || sp.updated || sp.reset || sp.passwordOk || sp.roleChanged) && <p className="msg ok">
        {sp.created ? "Usuario creado correctamente." : sp.updated ? "Estado del usuario actualizado." : sp.reset ? "Contraseña restablecida." : sp.roleChanged ? "Rol actualizado." : "Contraseña actualizada correctamente."}
      </p>}

      {admin && <>
        <h2>Crear usuario</h2>
        <form action={createUser} className="panel user-create">
          <div className="grid2">
            <label>Nombre de usuario<input name="username" required minLength={3} autoComplete="off" placeholder="Ej. jperez" /></label>
            <label>Nombre completo<input name="name" required /></label>
            <label>Correo electrónico (opcional)<input name="email" type="email" /></label>
            <label>Contraseña inicial<input name="password" type="password" required minLength={10} autoComplete="new-password" /></label>
            <label>Rol<select name="role" defaultValue="operador">
              <option value="admin">Administrador</option><option value="contador">Contador</option>
              <option value="operador">Operador</option><option value="lector">Lector</option>
            </select></label>
          </div>
          <p className="muted">El usuario podrá cambiar su contraseña después de ingresar. La contraseña se guarda cifrada mediante hash.</p>
          <button className="primary" type="submit">Crear usuario</button>
        </form>

        <h2>Usuarios registrados</h2>
        <div className="scroll"><table>
          <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}>
            <td className="mono">{r.username}</td><td>{r.name}<small>{r.email ?? ""}</small></td>
            <td>{({ admin: "Administrador", contador: "Contador", operador: "Operador", lector: "Lector" } as Record<string,string>)[r.role]}</td>
            <td><span className={r.active ? "tag green" : "tag red"}>{r.active ? "Activo" : "Inactivo"}</span></td>
            <td>
              {r.id !== current.id && <div className="user-actions">
                <form action={setUserActive}>
                  <input type="hidden" name="userId" value={r.id} />
                  <input type="hidden" name="active" value={String(!r.active)} />
                  <button className="ghost" type="submit">{r.active ? "Desactivar" : "Activar"}</button>
                </form>
                <form action={setUserRole} className="inline">
                  <input type="hidden" name="userId" value={r.id} />
                  <select name="role" defaultValue={r.role} aria-label={`Rol de ${r.username}`}>
                    <option value="admin">Administrador</option><option value="contador">Contador</option>
                    <option value="operador">Operador</option><option value="lector">Lector</option>
                  </select>
                  <button className="ghost" type="submit">Cambiar rol</button>
                </form>
                <details><summary>Restablecer clave</summary>
                  <form action={resetUserPassword} className="inline user-reset">
                    <input type="hidden" name="userId" value={r.id} />
                    <input name="password" type="password" minLength={10} placeholder="Nueva clave temporal" required />
                    <button className="primary" type="submit">Guardar</button>
                  </form>
                </details>
              </div>}
              {r.id === current.id && <span className="muted">Tu cuenta</span>}
            </td>
          </tr>)}</tbody>
        </table></div>
      </>}

      <h2>Mi contraseña</h2>
      <form action={changeOwnPassword} className="panel password-panel">
        <div className="grid2">
          <label>Contraseña actual<input name="currentPassword" type="password" required autoComplete="current-password" /></label>
          <label>Nueva contraseña<input name="newPassword" type="password" required minLength={10} autoComplete="new-password" /></label>
          <label>Confirmar nueva contraseña<input name="confirmPassword" type="password" required minLength={10} autoComplete="new-password" /></label>
        </div>
        <p className="muted">Utilice al menos 10 caracteres. No comparta su contraseña.</p>
        <button className="primary" type="submit">Cambiar mi contraseña</button>
      </form>
    </>
  );
}
