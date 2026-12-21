"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { registerPayment } from "@/actions/payments";
import { D, fmt } from "@/lib/money";

type Party = { id: string; rif: string; name: string };
type Bank = { id: string; name: string };
type Open = { id: string; partyId: string; number: string; date: string; docType: string; payable: string; saldo: string };

export default function PaymentForm({ kind, parties, banks, open, igtfPct, defaultDate }: {
  kind: "pago" | "cobro"; parties: Party[]; banks: Bank[]; open: Open[]; igtfPct: number; defaultDate: string;
}) {
  const router = useRouter();
  const [partyId, setPartyId] = useState("");
  const [bankAccountId, setBank] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [method, setMethod] = useState("transferencia");
  const [reference, setReference] = useState("");
  const [concept, setConcept] = useState("");
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const docs = useMemo(() => open.filter((o) => o.partyId === partyId), [open, partyId]);
  const norm = (v: string) => v.replace(",", ".");
  const total = docs.reduce((s, d) => { const v = D(norm(alloc[d.id] || "0")); return v.isNaN() || v.isNegative() ? s : s.plus(v); }, D(0));
  const igtf = kind === "pago" && method === "divisas" ? total.times(igtfPct).div(100).toDecimalPlaces(2) : D(0);
  const anyOver = docs.some((d) => D(norm(alloc[d.id] || "0")).gt(d.saldo));
  const ready = !busy && partyId && bankAccountId && total.gt(0) && !anyOver;

  async function submit(ev: React.FormEvent) {
    ev.preventDefault(); setBusy(true); setError(null);
    const allocations = docs.filter((d) => D(norm(alloc[d.id] || "0")).gt(0)).map((d) => ({ documentId: d.id, amount: norm(alloc[d.id]) }));
    const res = await registerPayment({ kind, date, partyId, bankAccountId, method, reference, concept, allocations });
    if (res.ok) router.push(`/pagos?tipo=${kind}&ok=${encodeURIComponent(kind === "pago" ? "Pago registrado y contabilizado." : "Cobro registrado y contabilizado.")}`);
    else { setError(res.error); setBusy(false); }
  }

  return (
    <form onSubmit={submit}>
      {error && <p className="msg err" role="alert">{error}</p>}
      <div className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div className="grid2">
          <label>{kind === "pago" ? "Proveedor" : "Cliente"}<select value={partyId} onChange={(e) => { setPartyId(e.target.value); setAlloc({}); }} required>
            <option value="">Elegir…</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.rif} · {p.name}</option>)}</select></label>
          <label>Cuenta bancaria<select value={bankAccountId} onChange={(e) => setBank(e.target.value)} required>
            <option value="">Elegir…</option>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Fecha<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label>Forma de {kind === "pago" ? "pago" : "cobro"}<select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="transferencia">Transferencia</option><option value="cheque">Cheque</option><option value="efectivo">Efectivo</option><option value="divisas">Divisas</option><option value="otro">Otro</option></select></label>
          <label>Referencia<input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} /></label>
        </div>
        <label>Detalle (opcional)<input value={concept} onChange={(e) => setConcept(e.target.value)} maxLength={200} /></label>
      </div>

      <h2>Documentos pendientes</h2>
      <div className="scroll"><table>
        <thead><tr><th>Fecha</th><th>Documento</th><th className="n">Neto</th><th className="n">Saldo</th><th className="n">Aplicar</th><th></th></tr></thead>
        <tbody>
          {!partyId && <tr><td colSpan={6}>Elija primero {kind === "pago" ? "el proveedor" : "el cliente"}.</td></tr>}
          {partyId && docs.length === 0 && <tr><td colSpan={6}>No tiene documentos con saldo pendiente.</td></tr>}
          {docs.map((d) => (
            <tr key={d.id}><td>{d.date}</td><td>{d.docType === "nota_debito" ? "ND" : "Factura"} {d.number}</td><td className="n">{fmt(d.payable)}</td><td className="n">{fmt(d.saldo)}</td>
              <td className="n"><input className="n" inputMode="decimal" aria-label={`Monto a aplicar a ${d.number}`} value={alloc[d.id] ?? ""} onChange={(e) => setAlloc((a) => ({ ...a, [d.id]: e.target.value }))} style={{ width: 130 }} /></td>
              <td><button type="button" className="ghost" onClick={() => setAlloc((a) => ({ ...a, [d.id]: D(d.saldo).toFixed(2) }))}>Total</button></td></tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={4}>{kind === "pago" ? "Total a pagar" : "Total a cobrar"}</td><td className="n">{fmt(total)}</td><td></td></tr></tfoot>
      </table></div>
      {anyOver && <p className="msg err">Un monto supera el saldo del documento.</p>}
      {igtf.gt(0) && <p className="msg ok">Pago en divisas: se registrará además el IGTF de {fmt(igtf)} ({igtfPct}%) como gasto. Total que sale del banco: {fmt(total.plus(igtf))}.</p>}
      <p><button className="primary" type="submit" disabled={!ready}>{busy ? "Guardando…" : "Registrar y contabilizar"}</button></p>
    </form>
  );
}
