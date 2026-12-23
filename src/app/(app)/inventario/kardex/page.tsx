import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { inventoryItems } from "@/db/schema";
import { kardex, KIND_LABEL, isInflow, type MovementKind } from "@/lib/inventory";
import { D, fmt, fmtOrDash, today } from "@/lib/money";
import { requireUser } from "@/lib/session";

export default async function Kardex({ searchParams }: { searchParams: Promise<{ item?: string; desde?: string; hasta?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const desde = sp.desde || `${today().slice(0, 4)}-01-01`, hasta = sp.hasta || today();
  const items = await db.select().from(inventoryItems).where(eq(inventoryItems.companyId, u.companyId)).orderBy(asc(inventoryItems.code));
  const item = sp.item && /^[0-9a-f-]{36}$/.test(sp.item) ? items.find((i) => i.id === sp.item) : undefined;
  const k = item ? await kardex(u.companyId, item.id, desde, hasta) : null;
  return (
    <>
      <h1>Kardex</h1>
      <p className="lead">Movimientos de un artículo con su saldo y costo promedio después de cada operación.</p>
      <form className="filters" method="get">
        <label>Artículo<select name="item" defaultValue={sp.item ?? ""} required style={{ minWidth: 280 }}><option value="">Elegir…</option>{items.map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}</option>)}</select></label>
        <label>Desde<input type="date" name="desde" defaultValue={desde} /></label><label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
        <button className="primary" type="submit">Consultar</button><Link className="ghost btn" href="/inventario" style={{ color: "inherit" }}>Volver</Link>
      </form>
      {k && item && (
        <div className="scroll"><table style={{ minWidth: 980 }}>
          <caption style={{ textAlign: "left", padding: ".5rem 0", fontWeight: 600 }}>{item.code} · {item.name} ({item.unit})</caption>
          <thead><tr><th>Fecha</th><th>Número</th><th>Movimiento</th><th className="n col-debe">Entra</th><th className="n">Sale</th><th className="n">Costo unit.</th><th className="n">Valor</th><th className="n col-debe">Saldo cant.</th><th className="n">Costo prom.</th><th className="n">Saldo valor</th></tr></thead>
          <tbody>
            <tr className="group"><td colSpan={7}>Saldo inicial al {desde}</td><td className="n col-debe">{fmt(k.opening.qty)}</td><td className="n">{k.opening.qty.gt(0) ? fmt(k.opening.value.div(k.opening.qty)) : ""}</td><td className="n">{fmt(k.opening.value)}</td></tr>
            {k.rows.map((m) => { const inflow = isInflow(m.kind as MovementKind); return (
              <tr key={m.id}><td>{m.date}</td><td>{m.number}</td><td>{KIND_LABEL[m.kind as MovementKind]}</td><td className="n col-debe">{inflow ? fmt(m.quantity) : ""}</td><td className="n">{inflow ? "" : fmt(m.quantity)}</td><td className="n">{fmt(m.unitCost)}</td><td className="n">{fmt(m.total)}</td>
                <td className="n col-debe">{fmt(m.balanceQty)}</td><td className="n">{D(m.balanceQty).gt(0) ? fmt(D(m.balanceValue).div(m.balanceQty)) : ""}</td><td className="n">{fmt(m.balanceValue)}</td></tr>); })}
          </tbody>
        </table></div>
      )}
    </>
  );
}
