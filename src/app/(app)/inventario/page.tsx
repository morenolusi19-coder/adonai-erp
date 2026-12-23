import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { inventoryMovements, inventoryItems } from "@/db/schema";
import { createItem, voidInventoryMovement } from "@/actions/inventory";
import Notice from "@/components/Notice";
import { resolveLinks } from "@/lib/accounting/links";
import { totalsByAccount } from "@/lib/accounting/reports";
import { KIND_LABEL, stockList, type MovementKind } from "@/lib/inventory";
import { D, fmt, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Inventario({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const [stock, links, recent] = await Promise.all([
    stockList(u.companyId), db.transaction((tx) => resolveLinks(tx, u.companyId)),
    db.select({ m: inventoryMovements, name: inventoryItems.name }).from(inventoryMovements).innerJoin(inventoryItems, eq(inventoryItems.id, inventoryMovements.itemId))
      .where(eq(inventoryMovements.companyId, u.companyId)).orderBy(desc(inventoryMovements.seq)).limit(40),
  ]);
  const subledger = stock.reduce((s, x) => s.plus(x.value), D(0));
  let ledger: ReturnType<typeof D> | null = null;
  if (links.inv_inventario) { const t = (await totalsByAccount(u.companyId, "1900-01-01", today())).get(links.inv_inventario); ledger = t ? t.debit.minus(t.credit) : D(0); }
  const diff = ledger ? subledger.minus(ledger) : null;
  const canWrite = WRITERS.includes(u.role);
  // Se agrupan las líneas de una misma operación.
  const groups = new Map<string, typeof recent>();
  for (const r of recent) groups.set(r.m.groupId, [...(groups.get(r.m.groupId) ?? []), r]);

  return (
    <>
      <h1>Inventario</h1>
      <p className="lead">Existencias valoradas a costo promedio ponderado. El auxiliar debe coincidir siempre con la cuenta de inventarios del mayor.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <div className="scroll"><table style={{ maxWidth: 640 }}>
        <tbody>
          <tr><td>Valor del auxiliar de inventario</td><td className="n">{fmt(subledger)}</td></tr>
          <tr><td>Saldo de la cuenta de inventarios en el mayor</td><td className="n">{ledger ? fmt(ledger) : "sin configurar"}</td></tr>
        </tbody>
        <tfoot><tr><td>Diferencia</td><td className="n">{diff ? fmt(diff) : ""} {diff && (diff.isZero() ? <span className="tag green">Cuadra</span> : <span className="tag red">Revisar</span>)}</td></tr></tfoot>
      </table></div>
      {diff && !diff.isZero() && <p><small>Una diferencia suele venir de compras cargadas a inventarios sin su entrada, o de asientos manuales contra esa cuenta.</small></p>}
      {canWrite && <p style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}><Link className="btn" href="/inventario/movimiento">Registrar movimiento</Link><Link className="btn" href="/inventario/kardex" style={{ background: "var(--cover)" }}>Ver Kardex</Link></p>}

      <h2>Existencias</h2>
      <div className="scroll"><table>
        <thead><tr><th>Código</th><th>Artículo</th><th>Unidad</th><th className="n">Existencia</th><th className="n">Costo promedio</th><th className="n">Valor</th><th></th></tr></thead>
        <tbody>
          {stock.length === 0 && <tr><td colSpan={7}>Todavía no hay artículos. Cree el primero abajo.</td></tr>}
          {stock.map((s) => <tr key={s.item.id} className={s.item.active ? undefined : "void"}><td className="mono">{s.item.code}</td><td>{s.item.name}</td><td>{s.item.unit}</td><td className="n">{fmt(s.qty)}</td><td className="n">{fmt(s.avg)}</td><td className="n">{fmt(s.value)}</td>
            <td>{s.low && <span className="tag red">Bajo el mínimo</span>} <Link href={`/inventario/kardex?item=${s.item.id}`}>Kardex</Link></td></tr>)}
        </tbody>
        <tfoot><tr><td colSpan={5}>Total</td><td className="n">{fmt(subledger)}</td><td></td></tr></tfoot>
      </table></div>

      <h2>Movimientos recientes</h2>
      <div className="scroll"><table>
        <thead><tr><th>Número</th><th>Fecha</th><th>Tipo</th><th>Artículos</th><th className="n">Valor</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {groups.size === 0 && <tr><td colSpan={7}>Aún no hay movimientos.</td></tr>}
          {[...groups.values()].map((g) => { const m = g[0].m; const total = g.reduce((s, x) => s.plus(x.m.total), D(0)); return (
            <tr key={m.groupId} className={m.voided ? "void" : undefined}><td>{m.entryId ? <Link href={`/diario/${m.entryId}`}>{m.number}</Link> : m.number}</td><td>{m.date}</td><td>{KIND_LABEL[m.kind as MovementKind]}</td>
              <td>{g.map((x) => `${x.name} (${fmt(x.m.quantity)})`).join(", ")}</td><td className="n">{fmt(total)}</td><td>{m.voided ? <span className="tag red">Anulado</span> : "Vigente"}</td>
              <td>{canWrite && !m.voided && <form action={voidInventoryMovement}><input type="hidden" name="groupId" value={m.groupId} /><button className="danger" type="submit">Anular</button></form>}</td></tr>); })}
        </tbody>
      </table></div>

      {(canWrite || u.role === "operador") && (<>
        <h2>Nuevo artículo</h2>
        <form action={createItem} className="panel" style={{ display: "grid", gap: "1rem" }}>
          <div className="grid2">
            <label>Código<input name="code" required maxLength={30} /></label><label>Nombre<input name="name" required maxLength={160} /></label>
            <label>Unidad<input name="unit" defaultValue="und" required maxLength={12} /></label><label>Existencia mínima (alerta)<input className="n" name="minStock" defaultValue="0" inputMode="decimal" /></label>
          </div>
          <div><button className="primary" type="submit">Guardar artículo</button></div>
        </form></>)}
    </>
  );
}
