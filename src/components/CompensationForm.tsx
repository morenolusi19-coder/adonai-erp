"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { compensateOpenItems } from "@/actions/compensations";
import { D, fmt } from "@/lib/money";

type Party = { id: string; rif: string; name: string };
type OpenDoc = { id: string; partyId: string; number: string; date: string; docType: string; payable: string; saldo: string };

export default function CompensationForm({ kind, parties, credits, documents, defaultDate }: {
  kind: "compra" | "venta"; parties: Party[]; credits: OpenDoc[]; documents: OpenDoc[]; defaultDate: string;
}) {
  const router = useRouter();
  const [partyId, setPartyId] = useState("");
  const [creditDocumentId, setCreditDocumentId] = useState("");
  const [debitDocumentId, setDebitDocumentId] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const partyCredits = useMemo(() => credits.filter((x) => x.partyId === partyId), [credits, partyId]);
  const partyDocuments = useMemo(() => documents.filter((x) => x.partyId === partyId), [documents, partyId]);
  const selectedCredit = partyCredits.find((x) => x.id === creditDocumentId);
  const selectedDebit = partyDocuments.find((x) => x.id === debitDocumentId);
  const norm = (v: string) => v.trim().replace(",", ".");
  const entered = useMemo(() => {
    try { return D(norm(amount) || "0"); } catch { return D(0); }
  }, [amount]);
  const max = selectedCredit && selectedDebit
    ? D(selectedCredit.saldo).lt(selectedDebit.saldo) ? D(selectedCredit.saldo) : D(selectedDebit.saldo)
    : D(0);
  const ready = !busy && Boolean(partyId && selectedCredit && selectedDebit && date && entered.gt(0) && entered.lte(max) && entered.decimalPlaces() <= 2);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    const result = await compensateOpenItems({ kind, date, creditDocumentId, debitDocumentId, amount: norm(amount) });
    if (result.ok) router.push(`/partidas-abiertas?tipo=${kind}&ok=${encodeURIComponent(`Compensacion ${result.number} contabilizada.`)}`);
    else { setError(result.error); setBusy(false); }
  }

  const title = kind === "compra" ? "Compensar credito de proveedor" : "Compensar credito de cliente";
  const sourceLabel = kind === "compra" ? "Nota de credito del proveedor" : "Nota de credito del cliente";
  const targetLabel = kind === "compra" ? "Factura por pagar" : "Factura por cobrar";

  return (
    <form onSubmit={submit} className="panel" style={{ display: "grid", gap: "1rem" }}>
      <h3 style={{ margin: 0 }}>{title}</h3>
      <p className="muted" style={{ margin: 0 }}>Esta operacion no mueve dinero del banco: cruza saldos del auxiliar y genera su asiento de compensacion.</p>
      {error && <p className="msg err" role="alert">{error}</p>}
      <div className="grid2">
        <label>Tercero<select value={partyId} onChange={(e) => { setPartyId(e.target.value); setCreditDocumentId(""); setDebitDocumentId(""); setAmount(""); }} required>
          <option value="">Elegir tercero...</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.rif} - {p.name}</option>)}
        </select></label>
        <label>Fecha de compensacion<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        <label>{sourceLabel}<select value={creditDocumentId} onChange={(e) => { setCreditDocumentId(e.target.value); setAmount(""); }} required>
          <option value="">Elegir nota de credito...</option>{partyCredits.map((x) => <option key={x.id} value={x.id}>NC {x.number} | saldo {fmt(x.saldo)}</option>)}
        </select></label>
        <label>{targetLabel}<select value={debitDocumentId} onChange={(e) => { setDebitDocumentId(e.target.value); setAmount(""); }} required>
          <option value="">Elegir documento pendiente...</option>{partyDocuments.map((x) => <option key={x.id} value={x.id}>{x.docType === "nota_debito" ? "ND" : "Factura"} {x.number} | saldo {fmt(x.saldo)}</option>)}
        </select></label>
        <label>Monto a compensar<input className="n" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" required /></label>
        <div style={{ alignSelf: "end" }}>
          <small className="muted">Maximo aplicable: <strong>{fmt(max)}</strong></small>
          {selectedCredit && selectedDebit && <small className="muted" style={{ display: "block" }}>Disponible NC: {fmt(selectedCredit.saldo)} | Pendiente destino: {fmt(selectedDebit.saldo)}</small>}
        </div>
      </div>
      {partyId && partyCredits.length === 0 && <p className="msg">Este tercero no tiene notas de credito con saldo disponible.</p>}
      {partyId && partyDocuments.length === 0 && <p className="msg">Este tercero no tiene facturas o notas de debito pendientes.</p>}
      <div><button className="primary" type="submit" disabled={!ready}>{busy ? "Procesando..." : "Compensar y contabilizar"}</button></div>
    </form>
  );
}
