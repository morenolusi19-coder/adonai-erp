import PrintButton from "@/components/PrintButton";
import { fmt } from "@/lib/money";
import type { Statement } from "@/lib/accounting/statements";

export default function StatementView({ s, company, csvHref }: { s: Statement; company: { name: string; rif: string }; csvHref: string }) {
  const n = s.columns.length;
  return (
    <>
      <div className="print-head"><img className="print-logo" src="/adonai-logo-completo.png" alt="ADONAI Industrial Group" /><strong>{company.name}</strong> · RIF {company.rif}<br />{s.title} · {s.subtitle} · Cifras en bolívares</div>
      <p className="noprint" style={{ display: "flex", gap: ".75rem" }}>
        <PrintButton />
        <a className="btn" href={csvHref} style={{ background: "var(--cover)" }}>Descargar CSV</a>
      </p>
      <div className="scroll"><table>
        <thead><tr><th>Cuenta</th>{s.columns.map((c) => <th key={c} className="n">{c}</th>)}</tr></thead>
        <tbody>
          {s.items.map((i, idx) => {
            if (i.k === "title") return <tr key={idx} className="group"><td colSpan={n + 1}>{i.label}</td></tr>;
            if (i.k === "row") return (
              <tr key={idx} className={i.group ? "grp" : undefined}>
                <td style={{ paddingLeft: `${0.75 + i.level * 1.1}rem` }}>{i.code && <span className="mono muted">{i.code} </span>}{i.name}</td>
                {i.amounts.map((a, c) => <td key={c} className="n">{fmt(a)}</td>)}
              </tr>
            );
            if (i.k === "total") return (
              <tr key={idx} className={i.strong ? "sum strong" : "sum"}>
                <td>{i.label}</td>{i.amounts.map((a, c) => <td key={c} className="n">{fmt(a)}</td>)}
              </tr>
            );
            return <tr key={idx}><td colSpan={n + 1}>{i.ok ? <span className="tag green">{i.label}: cuadra</span> : <span className="tag red">{i.label}: NO cuadra, revise los asientos</span>}</td></tr>;
          })}
        </tbody>
      </table></div>
    </>
  );
}
