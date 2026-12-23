import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, fixedAssets } from "@/db/schema";
import { createAsset } from "@/actions/assets";
import Notice from "@/components/Notice";
import { accumulatedByAsset } from "@/lib/assets";
import { D, fmt, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Activos({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const [list, acc, accs] = await Promise.all([
    db.select().from(fixedAssets).where(eq(fixedAssets.companyId, u.companyId)).orderBy(asc(fixedAssets.code)),
    accumulatedByAsset(u.companyId),
    db.select().from(accounts).where(and(eq(accounts.companyId, u.companyId), eq(accounts.postable, true), eq(accounts.active, true))).orderBy(asc(accounts.code)),
  ]);
  const canWrite = WRITERS.includes(u.role);
  const opts = (types: string[]) => accs.filter((a) => types.includes(a.type)).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>);
  const pref = (code: string) => accs.find((a) => a.code === code)?.id ?? "";
  const totals = list.reduce((s, a) => ({ cost: s.cost.plus(a.cost), acc: s.acc.plus(acc.get(a.id)?.accumulated ?? 0) }), { cost: D(0), acc: D(0) });

  return (
    <>
      <h1>Activos fijos</h1>
      <p className="lead">Registro de bienes con su depreciación en línea recta. El costo de adquisición se contabiliza al registrar la compra; aquí solo se controla la depreciación mensual.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <div className="scroll"><table>
        <thead><tr><th>Código</th><th>Activo</th><th>Adquisición</th><th className="n">Costo</th><th className="n">Vida (meses)</th><th className="n">Depreciación acumulada</th><th className="n">Valor en libros</th></tr></thead>
        <tbody>
          {list.length === 0 && <tr><td colSpan={7}>Aún no hay activos registrados.</td></tr>}
          {list.map((a) => { const x = acc.get(a.id); return (
            <tr key={a.id}><td className="mono">{a.code}</td><td>{a.name}</td><td>{a.acquisitionDate}</td><td className="n">{fmt(a.cost)}</td><td className="n">{a.lifeMonths}</td>
              <td className="n">{fmt(x?.accumulated ?? 0)}</td><td className="n">{fmt(D(a.cost).minus(x?.accumulated ?? 0))}</td></tr>); })}
        </tbody>
        <tfoot><tr><td colSpan={3}>Totales</td><td className="n">{fmt(totals.cost)}</td><td></td><td className="n">{fmt(totals.acc)}</td><td className="n">{fmt(totals.cost.minus(totals.acc))}</td></tr></tfoot>
      </table></div>
      {canWrite && (
        <>
          <h2>Registrar activo</h2>
          <form action={createAsset} className="panel" style={{ display: "grid", gap: "1rem" }}>
            <div className="grid2">
              <label>Código<input name="code" required maxLength={30} placeholder="AF-001" /></label>
              <label>Nombre<input name="name" required maxLength={160} /></label>
              <label>Fecha de adquisición<input type="date" name="acquisitionDate" defaultValue={today()} required /></label>
              <label>Costo (Bs.)<input className="n" name="cost" inputMode="decimal" required /></label>
              <label>Valor residual (Bs.)<input className="n" name="residual" inputMode="decimal" defaultValue="0" /></label>
              <label>Vida útil (meses)<input className="n" name="lifeMonths" type="number" min={1} max={600} required /></label>
            </div>
            <div className="grid2">
              <label>Cuenta del activo<select name="assetAccountId" required defaultValue={pref("1.2.01")}><option value="">Elegir…</option>{opts(["activo"])}</select></label>
              <label>Depreciación acumulada<select name="accumulatedAccountId" required defaultValue={pref("1.2.02")}><option value="">Elegir…</option>{opts(["activo"])}</select></label>
              <label>Gasto por depreciación<select name="expenseAccountId" required defaultValue={pref("6.1.07")}><option value="">Elegir…</option>{opts(["gasto", "costo"])}</select></label>
            </div>
            <p><small>Se deprecia desde el mes de adquisición. La depreciación acumulada se crea como cuenta de activo; en el balance resta del costo.</small></p>
            <div><button className="primary" type="submit">Guardar activo</button></div>
          </form>
        </>
      )}
    </>
  );
}
