import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { and, asc } from "drizzle-orm";
import { accounts, companies, exchangeRates, fiscalParams } from "@/db/schema";
import { LINKS, resolveLinks } from "@/lib/accounting/links";
import { addRate, saveLinks, saveSettings } from "@/actions/settings";
import Notice from "@/components/Notice";
import { today } from "@/lib/money";
import { requireUser } from "@/lib/session";

export default async function Configuracion({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const [co] = await db.select().from(companies).where(eq(companies.id, u.companyId));
  const [fp] = await db.select().from(fiscalParams).where(eq(fiscalParams.companyId, u.companyId));
  const rates = await db.select().from(exchangeRates).where(eq(exchangeRates.companyId, u.companyId)).orderBy(desc(exchangeRates.date)).limit(10);
  const admin = u.role === "admin";
  const links = await db.transaction((tx) => resolveLinks(tx, u.companyId));
  const postable = await db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts)
    .where(and(eq(accounts.companyId, u.companyId), eq(accounts.postable, true))).orderBy(asc(accounts.code));
  const f = fp ?? { utValue: "0", ivaGeneral: "16", ivaReducida: "8", ivaLujo: "15", igtf: "3", sustraendoFactor: "83.3334", voucherSeqMode: "continuo" };

  return (
    <>
      <h1>Configuración</h1>
      <p className="lead">Datos del agente de retención y parámetros fiscales. Verifique las alícuotas y la unidad tributaria con la normativa vigente antes de usarlas.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <form action={saveSettings} className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div className="grid2">
          <label>Razón social<input name="name" defaultValue={co.name} required disabled={!admin} /></label>
          <label>RIF<input name="rif" defaultValue={co.rif} required disabled={!admin} /></label>
          <label>Tipo de contribuyente<select name="taxpayerType" defaultValue={co.taxpayerType} disabled={!admin}>
            <option value="especial">Especial</option><option value="ordinario">Ordinario</option><option value="formal">Formal</option></select></label>
        </div>
        <label>Dirección fiscal<textarea name="address" rows={2} defaultValue={co.address} disabled={!admin} /></label>
        <div className="grid2">
          <label>Unidad tributaria (Bs.)<input className="n" name="utValue" defaultValue={f.utValue} disabled={!admin} /></label>
          <label>IVA general (%)<input className="n" name="ivaGeneral" defaultValue={f.ivaGeneral} disabled={!admin} /></label>
          <label>IVA reducido (%)<input className="n" name="ivaReducida" defaultValue={f.ivaReducida} disabled={!admin} /></label>
          <label>IVA adicional de lujo (%)<input className="n" name="ivaLujo" defaultValue={f.ivaLujo} disabled={!admin} /></label>
          <label>IGTF (%)<input className="n" name="igtf" defaultValue={f.igtf} disabled={!admin} /></label>
          <label>Factor del sustraendo<input className="n" name="sustraendoFactor" defaultValue={f.sustraendoFactor} disabled={!admin} /></label>
          <label>Numeración de comprobantes de retención<select name="voucherSeqMode" defaultValue={f.voucherSeqMode} disabled={!admin}><option value="continuo">Correlativo continuo (recomendado)</option><option value="mensual">Reinicia cada mes</option></select></label>
        </div>
        {admin && <div><button className="primary" type="submit">Guardar configuración</button></div>}
      </form>

      <h2>Cuentas de enlace</h2>
      <p className="lead">Cuentas que usan compras y ventas para contabilizar automáticamente. Si cambia su plan de cuentas, ajústelas aquí.</p>
      <form action={saveLinks} className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div className="grid2">
          {(Object.keys(LINKS) as (keyof typeof LINKS)[]).map((k) => (
            <label key={k}>{LINKS[k][0]}
              <select name={`link_${k}`} defaultValue={links[k] ?? ""} disabled={!admin}>
                <option value="">Sin configurar</option>
                {postable.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
              </select></label>
          ))}
        </div>
        {admin && <div><button className="primary" type="submit">Guardar cuentas de enlace</button></div>}
      </form>

      <h2>Tasa de cambio (USD)</h2>
      {(admin || u.role === "contador") && (
        <form action={addRate} className="inline">
          <label>Fecha<input type="date" name="date" defaultValue={today()} required /></label>
          <label>Bs. por USD<input className="n" name="rate" inputMode="decimal" required /></label>
          <button className="primary" type="submit">Guardar tasa</button>
        </form>
      )}
      <div className="scroll"><table style={{ maxWidth: 420 }}>
        <thead><tr><th>Fecha</th><th className="n">Bs. por USD</th></tr></thead>
        <tbody>
          {rates.length === 0 && <tr><td colSpan={2}>Aún no hay tasas registradas.</td></tr>}
          {rates.map((r) => <tr key={r.id}><td>{r.date}</td><td className="n">{Number(r.rate).toLocaleString("es-VE", { minimumFractionDigits: 4 })}</td></tr>)}
        </tbody>
      </table></div>
    </>
  );
}
