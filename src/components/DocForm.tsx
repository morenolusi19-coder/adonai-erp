"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { registerDocument } from "@/actions/documents";
import { computeDoc, type Rates } from "@/lib/tax/calc";
import { fmt } from "@/lib/money";

type Party = { id: string; rif: string; name: string; retIvaPct: number; retIslrPct: number; personType: string };
type Acc = { id: string; code: string; name: string };

export default function DocForm({ kind, parties, accounts, rates, taxpayerType, defaultDate }: {
  kind: "compra" | "venta"; parties: Party[]; accounts: Acc[]; rates: Rates; taxpayerType: string; defaultDate: string;
}) {
  const router = useRouter();
  const [f, setF] = useState({
    docType: "factura", date: defaultDate, partyId: "", number: "", controlNumber: "", affectedNumber: "", accountId: "", concept: "",
    baseGeneral: "", baseReducida: "", baseLujo: "", exento: "", foreignPaid: "", ivaRetPct: 0, islrPct: 0, applySustraendo: false, clientVoucher: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));
  const norm = (v: string) => (v.trim() ? v.replace(",", ".") : "0");

  const calc = useMemo(() => computeDoc(kind, {
    baseGeneral: norm(f.baseGeneral), baseReducida: norm(f.baseReducida), baseLujo: norm(f.baseLujo), exento: norm(f.exento),
    foreignPaid: norm(f.foreignPaid), ivaRetPct: f.ivaRetPct, islrPct: f.islrPct, applySustraendo: f.applySustraendo,
  }, rates), [f, kind, rates]);

  function pickParty(id: string) {
    const p = parties.find((x) => x.id === id);
    set({ partyId: id, ivaRetPct: p?.retIvaPct ?? 0, islrPct: p?.retIslrPct ?? 0, applySustraendo: p?.personType === "Natural Residente" });
  }

  const compraKind = kind === "compra";
  async function submit(ev: React.FormEvent) {
    ev.preventDefault(); setBusy(true); setError(null);
    const res = await registerDocument({
      kind, docType: f.docType, date: f.date, partyId: f.partyId, number: f.number, controlNumber: f.controlNumber,
      affectedNumber: f.docType === "factura" ? undefined : f.affectedNumber, accountId: f.accountId, concept: f.concept,
      baseGeneral: norm(f.baseGeneral), baseReducida: norm(f.baseReducida), baseLujo: norm(f.baseLujo), exento: norm(f.exento),
      foreignPaid: norm(f.foreignPaid), ivaRetPct: f.ivaRetPct, islrPct: f.islrPct, applySustraendo: f.applySustraendo,
      clientVoucher: compraKind ? undefined : f.clientVoucher || undefined,
    });
    if (res.ok) router.push(`/${kind === "compra" ? "compras" : "ventas"}?anio=${res.date.slice(0, 4)}&mes=${Number(res.date.slice(5, 7))}&ok=${encodeURIComponent("Documento registrado y contabilizado.")}`);
    else { setError(res.error); setBusy(false); }
  }

  const compra = kind === "compra";
  const ready = !busy && f.partyId && f.accountId && f.number && f.controlNumber && calc.bases.gt(0);
  const num = (k: keyof typeof f, label: string, hint?: string) => (
    <label>{label}<input className="n" inputMode="decimal" value={String(f[k])} onChange={(e) => set({ [k]: e.target.value } as Partial<typeof f>)} placeholder="0,00" aria-describedby={hint ? `h-${k}` : undefined} />{hint && <small id={`h-${k}`}>{hint}</small>}</label>
  );

  return (
    <form onSubmit={submit}>
      {error && <p className="msg err" role="alert">{error}</p>}
      {compra && f.ivaRetPct > 0 && taxpayerType !== "especial" && <p className="msg err">Su empresa no es contribuyente especial: no puede retener IVA.</p>}
      <div className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div className="grid2">
          <label>Tipo de documento<select value={f.docType} onChange={(e) => set({ docType: e.target.value })}>
            <option value="factura">Factura</option><option value="nota_credito">Nota de crédito</option><option value="nota_debito">Nota de débito</option></select></label>
          <label>Fecha<input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required /></label>
          <label>{compra ? "Proveedor" : "Cliente"}<select value={f.partyId} onChange={(e) => pickParty(e.target.value)} required>
            <option value="">Elegir…</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.rif} · {p.name}</option>)}</select></label>
        </div>
        <div className="grid2">
          <label>Número del documento<input value={f.number} onChange={(e) => set({ number: e.target.value })} required /></label>
          <label>Número de control<input value={f.controlNumber} onChange={(e) => set({ controlNumber: e.target.value })} required /></label>
          {f.docType !== "factura" && <label>Factura afectada<input value={f.affectedNumber} onChange={(e) => set({ affectedNumber: e.target.value })} required /></label>}
          <label>{compra ? "Cuenta de gasto, costo o activo" : "Cuenta de ingreso"}<select value={f.accountId} onChange={(e) => set({ accountId: e.target.value })} required>
            <option value="">Elegir cuenta…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
        </div>
        <label>Detalle (opcional)<input value={f.concept} onChange={(e) => set({ concept: e.target.value })} maxLength={200} /></label>
        <div className="grid2">
          {num("baseGeneral", `Base imponible ${rates.general}%`)}
          {num("baseReducida", `Base imponible reducida ${rates.reducida}%`)}
          {num("baseLujo", `Base bienes de lujo ${rates.general + rates.lujo}%`)}
          {num("exento", "Exento o exonerado")}
        </div>
        <div className="grid2">
          <label>Retención de IVA<select value={f.ivaRetPct} onChange={(e) => set({ ivaRetPct: Number(e.target.value) })}>
            <option value={0}>Sin retención</option><option value={75}>75%</option><option value={100}>100%</option></select></label>
          {num("islrPct", "Retención de ISLR (%)")}
          <label style={{ alignContent: "end", display: "flex", gap: ".5rem", alignItems: "center" }}>
            <input type="checkbox" checked={f.applySustraendo} onChange={(e) => set({ applySustraendo: e.target.checked })} style={{ minWidth: "auto" }} />Descontar sustraendo (persona natural residente)</label>
          {!compra && num("foreignPaid", "Cobrado en divisas (Bs.)", "Base del IGTF")}
          {!compra && <label>N.º de comprobante de retención de IVA recibido<input value={f.clientVoucher} onChange={(e) => set({ clientVoucher: e.target.value })} maxLength={40} /><small>Si el cliente le retuvo IVA, el número que le entregó.</small></label>}
        </div>
      </div>
      <h2>Resumen</h2>
      <div className="scroll"><table style={{ maxWidth: 520 }}>
        <tbody>
          <tr><td>Bases y exento</td><td className="n">{fmt(calc.bases)}</td></tr>
          <tr><td>IVA</td><td className="n">{fmt(calc.iva)}</td></tr>
          <tr><td>Total del documento</td><td className="n">{fmt(calc.total)}</td></tr>
          <tr><td>Retención de IVA</td><td className="n">{fmt(calc.ivaRet)}</td></tr>
          <tr><td>Retención de ISLR{calc.sustraendo.gt(0) ? ` (sustraendo ${fmt(calc.sustraendo)})` : ""}</td><td className="n">{fmt(calc.islrRet)}</td></tr>
          {!compra && <tr><td>IGTF</td><td className="n">{fmt(calc.igtf)}</td></tr>}
        </tbody>
        <tfoot><tr><td>{compra ? "Neto a pagar" : "Neto a cobrar"}</td><td className="n">{fmt(calc.payable)}</td></tr></tfoot>
      </table></div>
      <p><button className="primary" type="submit" disabled={!ready}>{busy ? "Guardando…" : "Registrar y contabilizar"}</button></p>
    </form>
  );
}
