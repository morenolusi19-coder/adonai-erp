"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createEntry } from "@/actions/entries";

type Acc = { id: string; code: string; name: string };
type Line = { accountId: string; debit: string; credit: string; memo: string };
const blank = (): Line => ({ accountId: "", debit: "", credit: "", memo: "" });
const cents = (v: string) => Math.round((parseFloat(v.replace(",", ".")) || 0) * 100);
const money = (c: number) => (c / 100).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function EntryForm({ accounts, defaultDate }: { accounts: Acc[]; defaultDate: string }) {
  const router = useRouter();
  const [date, setDate] = useState(defaultDate);
  const [concept, setConcept] = useState("");
  const [lines, setLines] = useState<Line[]>([blank(), blank()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const td = lines.reduce((s, l) => s + cents(l.debit), 0);
  const tc = lines.reduce((s, l) => s + cents(l.credit), 0);
  const diff = td - tc;
  const complete = lines.every((l) => l.accountId && (cents(l.debit) > 0) !== (cents(l.credit) > 0));
  const ready = complete && diff === 0 && td > 0 && concept.trim().length >= 3 && !busy;

  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setBusy(true); setError(null);
    const norm = (v: string) => (v.trim() ? v.replace(",", ".") : "0");
    const res = await createEntry({ date, concept, lines: lines.map((l) => ({ accountId: l.accountId, debit: norm(l.debit), credit: norm(l.credit), memo: l.memo || undefined })) });
    if (res.ok) router.push(`/diario/${res.id}`);
    else { setError(res.error); setBusy(false); }
  }

  return (
    <form onSubmit={submit}>
      {error && <p className="msg err" role="alert">{error}</p>}
      <div className="filters">
        <label>Fecha<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        <label style={{ flex: 1, minWidth: 260 }}>Concepto<input value={concept} onChange={(e) => setConcept(e.target.value)} placeholder="Qué ocurrió, en una frase" required /></label>
      </div>
      <div className="scroll"><table>
        <thead><tr><th>Cuenta</th><th>Detalle</th><th className="n col-debe">Debe</th><th className="n col-haber">Haber</th><th><span className="sr" style={{ position: "absolute", left: -9999 }}>Quitar</span></th></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i}>
            <td><select aria-label={`Cuenta de la línea ${i + 1}`} value={l.accountId} onChange={(e) => set(i, { accountId: e.target.value })} style={{ width: "100%", minWidth: 220 }}>
              <option value="">Elegir cuenta…</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select></td>
            <td><input aria-label={`Detalle de la línea ${i + 1}`} value={l.memo} onChange={(e) => set(i, { memo: e.target.value })} style={{ width: "100%" }} /></td>
            <td className="col-debe"><input className="n" inputMode="decimal" aria-label={`Debe de la línea ${i + 1}`} value={l.debit} onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} style={{ width: 130 }} /></td>
            <td className="col-haber"><input className="n" inputMode="decimal" aria-label={`Haber de la línea ${i + 1}`} value={l.credit} onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} style={{ width: 130 }} /></td>
            <td>{lines.length > 2 && <button type="button" className="ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={`Quitar línea ${i + 1}`}>Quitar</button>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <div className="entry-total" aria-live="polite">
        <span>Debe {money(td)}</span><span>Haber {money(tc)}</span>
        <span className={diff === 0 && td > 0 ? "diff good" : "diff bad"}>{diff === 0 && td > 0 ? "Cuadrado" : `Diferencia ${money(Math.abs(diff))}`}</span>
      </div>
      <p style={{ display: "flex", gap: ".75rem", marginTop: "1rem" }}>
        <button type="button" className="ghost" onClick={() => setLines((ls) => [...ls, blank()])}>Agregar línea</button>
        <button type="submit" className="primary" disabled={!ready}>{busy ? "Guardando…" : "Contabilizar asiento"}</button>
      </p>
    </form>
  );
}
