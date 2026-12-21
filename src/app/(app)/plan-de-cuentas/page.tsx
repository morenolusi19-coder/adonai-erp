import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts } from "@/db/schema";
import { createAccount, renameAccount } from "@/actions/accounts";
import Notice from "@/components/Notice";
import { requireUser, WRITERS } from "@/lib/session";

const TIPOS = ["activo", "pasivo", "patrimonio", "ingreso", "costo", "gasto"];

export default async function PlanDeCuentas({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const list = await db.select().from(accounts).where(eq(accounts.companyId, u.companyId)).orderBy(asc(accounts.code));
  return (
    <>
      <h1>Plan de cuentas</h1>
      <p className="lead">Las cuentas en negrita agrupan a otras y no reciben movimientos. Puedes ajustar sus nombres sin alterar los códigos ni los movimientos contables.</p>
      <Notice error={sp.error} ok={sp.ok === "renamed" ? "Nombre de cuenta actualizado." : sp.ok} />
      {WRITERS.includes(u.role) && (
        <form action={createAccount} className="inline">
          <label>Código<input name="code" placeholder="1.1.08" required pattern="\d+(\.\d+)*" /></label>
          <label style={{ flex: 1, minWidth: 220 }}>Nombre<input name="name" required /></label>
          <label>Tipo<select name="type" defaultValue="activo">{TIPOS.map((t) => <option key={t}>{t}</option>)}</select></label>
          <button className="primary" type="submit">Agregar cuenta</button>
        </form>
      )}
      <div className="scroll"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Acepta movimientos</th></tr></thead>
        <tbody>{list.map((a) => (
          <tr key={a.id} className={a.postable ? undefined : "group"}>
            <td className="mono">{a.code}</td>
            <td style={{ paddingLeft: `${0.75 + (a.code.split(".").length - 1) * 1.25}rem` }}>
              {WRITERS.includes(u.role) ? (
                <form action={renameAccount} className="account-rename-form">
                  <input type="hidden" name="accountId" value={a.id} />
                  <input aria-label={`Nombre de ${a.code}`} name="name" defaultValue={a.name} maxLength={140} required />
                  <button className="ghost" type="submit">Guardar</button>
                </form>
              ) : a.name}
            </td>
            <td>{a.type}</td><td>{a.postable ? "Sí" : "No"}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </>
  );
}
