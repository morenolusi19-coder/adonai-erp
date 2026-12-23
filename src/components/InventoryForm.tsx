"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { registerInventoryMovement } from "@/actions/inventory";
import { D, fmt } from "@/lib/money";

type Item = { id: string; code: string; name: string; unit: string; qty: string; avg: string };
type Doc = { id: string; label: string; expected: string };
type Acc = { id: string; code: string; name: string };
type Kind = "inicial" | "entrada" | "salida" | "ajuste_entrada" | "ajuste_salida";
type Line = { itemId: string; quantity: string; unitCost: string };

export default function InventoryForm({ items, purchases, sales, accounts, defaultDate, adjustAccountId, capitalAccountId }: {
  items: Item[]; purchases: Doc[]; sales: Doc[]; accounts: Acc[]; defaultDate: string; adjustAccountId: string; capitalAccountId: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("entrada");
  const [date, setDate] = useState(defaultDate), [documentId, setDoc] = useState(""), [counter, setCounter] = useState(""), [concept, setConcept] = useState("");
  const [lines, setLines] = useState<Line[]>([{ itemId: "", quantity: "", unitCost: "" }]);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const norm = (v: string) => v.replace(",", ".");
  const inflow = kind === "inicial" || kind === "entrada" || kind === "ajuste_entrada";
  const needsCost = inflow && kind !== "ajuste_entrada";
  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const doc = kind === "entrada" ? purchases.find((d) => d.id === documentId) : undefined;
  const value = lines.reduce((s, l) => { const q = D(norm(l.quantity) || 0), c = D(norm(l.unitCost) || 0); return needsCost && !q.isNaN() && !c.isNaN() ? s.plus(q.times(c).toDecimalPlaces(2)) : s; }, D(0));
  const showCounter = kind === "inicial" || kind.startsWith("ajuste") || (kind === "salida" && !documentId);
  const defaultCounter = kind === "inicial" ? capitalAccountId : kind.startsWith("ajuste") ? adjustAccountId : "";

  async function submit(ev: React.FormEvent) {
    ev.preventDefault(); setBusy(true); setError(null);
    const res = await registerInventoryMovement({
      kind, date, documentId: kind === "entrada" || kind === "salida" ? documentId : "", counterAccountId: showCounter ? counter || defaultCounter : "", concept,
      lines: lines.map((l) => ({ itemId: l.itemId, quantity: norm(l.quantity) || "0", unitCost: l.unitCost.trim() ? norm(l.unitCost) : "" })),
    });
    if (res.ok) router.push(`/inventario?ok=${encodeURIComponent(`Movimiento ${res.number} registrado.`)}`);
    else { setError(res.error); setBusy(false); }
  }

  return (
    <form onSubmit={submit}>
      {error && <p className="msg err" role="alert">{error}</p>}
      <div className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div className="grid2">
          <label>Tipo de movimiento<select value={kind} onChange={(e) => { setKind(e.target.value as Kind); setDoc(""); setCounter(""); }}>
            <option value="entrada">Entrada por compra</option><option value="salida">Salida (venta, consumo)</option><option value="inicial">Inventario inicial</option>
            <option value="ajuste_entrada">Ajuste: sobrante</option><option value="ajuste_salida">Ajuste: merma o faltante</option></select></label>
          <label>Fecha<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          {kind === "entrada" && <label>Factura de compra<select value={documentId} onChange={(e) => setDoc(e.target.value)} required><option value="">Elegir…</option>{purchases.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></label>}
          {kind === "salida" && <label>Factura de venta (opcional)<select value={documentId} onChange={(e) => setDoc(e.target.value)}><option value="">Sin factura (consumo interno)</option>{sales.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></label>}
          {showCounter && <label>{kind === "inicial" ? "Contra la cuenta" : kind === "salida" ? "Cuenta de gasto o costo" : "Cuenta de ajuste"}<select value={counter || defaultCounter} onChange={(e) => setCounter(e.target.value)} required><option value="">Elegir…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>}
        </div>
        <label>Detalle (opcional)<input value={concept} onChange={(e) => setConcept(e.target.value)} maxLength={200} /></label>
      </div>
      <div className="scroll" style={{ marginTop: "1rem" }}><table>
        <thead><tr><th>Artículo</th><th className="n">Existencia</th><th className="n">Cantidad</th>{(needsCost || kind === "ajuste_entrada") && <th className="n">Costo unitario{kind === "ajuste_entrada" ? " (vacío = promedio)" : ""}</th>}<th></th></tr></thead>
        <tbody>{lines.map((l, i) => { const it = items.find((x) => x.id === l.itemId); return (
          <tr key={i}>
            <td><select aria-label={`Artículo de la línea ${i + 1}`} value={l.itemId} onChange={(e) => set(i, { itemId: e.target.value })} required style={{ minWidth: 260 }}><option value="">Elegir…</option>{items.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select></td>
            <td className="n">{it ? `${fmt(it.qty)} ${it.unit}` : ""}</td>
            <td className="n"><input className="n" inputMode="decimal" aria-label={`Cantidad de la línea ${i + 1}`} value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} style={{ width: 110 }} required /></td>
            {(needsCost || kind === "ajuste_entrada") && <td className="n"><input className="n" inputMode="decimal" aria-label={`Costo unitario de la línea ${i + 1}`} value={l.unitCost} onChange={(e) => set(i, { unitCost: e.target.value })} style={{ width: 120 }} required={needsCost} /></td>}
            <td>{lines.length > 1 && <button type="button" className="ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Quitar</button>}</td>
          </tr>); })}</tbody>
        {needsCost && <tfoot><tr><td colSpan={3}>Valor del movimiento{doc ? ` (la factura es por ${fmt(doc.expected)})` : ""}</td><td className="n">{fmt(value)}</td><td></td></tr></tfoot>}
      </table></div>
      <p style={{ display: "flex", gap: ".75rem", marginTop: "1rem" }}>
        <button type="button" className="ghost" onClick={() => setLines((ls) => [...ls, { itemId: "", quantity: "", unitCost: "" }])}>Agregar artículo</button>
        <button className="primary" type="submit" disabled={busy}>{busy ? "Guardando…" : "Registrar movimiento"}</button>
      </p>
      {kind === "salida" && <p><small>La salida se valora al costo promedio vigente de cada artículo. Si indica una factura de venta, el costo va a «costo de mercancía vendida».</small></p>}
      {kind === "entrada" && <p><small>La factura de compra debe haberse registrado contra la cuenta de inventarios. El valor recibido debe coincidir con su base.</small></p>}
    </form>
  );
}
