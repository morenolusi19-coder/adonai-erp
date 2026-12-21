"use client";
import Link from "next/link";
import useSWR from "swr";
import { fmt } from "@/lib/money";

type Kpis = {
  asOf: string; activo: string; pasivo: string; patrimonio: string; resultado: string;
  ingresosAnio: string; costosAnio: string; gastosAnio: string; resultadoAnio: string; cuadra: boolean;
  recientes: { id: string; number: string; date: string; concept: string; source: string; status: string; createdAt: string; by: string | null; total: string }[];
};

const fetcher = async (url: string): Promise<Kpis> => {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Sin conexión con el servidor");
  return r.json();
};

export default function LivePanel() {
  // Se refresca cada 5 s y al volver a la pestaña: lo que registre cualquier usuario aparece aquí.
  const { data, error } = useSWR("/api/kpis", fetcher, { refreshInterval: 5000, revalidateOnFocus: true });
  if (!data) return <p className="lead">{error ? "No se pudo cargar el panel." : "Cargando…"}</p>;

  return (
    <>
      <div className="eq" role="group" aria-label="Ecuación contable">
        <div><div className="k">Activo</div><div className="v">{fmt(data.activo)}</div></div>
        <span className="op">=</span>
        <div><div className="k">Pasivo</div><div className="v">{fmt(data.pasivo)}</div></div>
        <span className="op">+</span>
        <div><div className="k">Patrimonio</div><div className="v">{fmt(data.patrimonio)}</div></div>
        <span className="op">+</span>
        <div><div className="k">Resultado acumulado</div><div className="v">{fmt(data.resultado)}</div></div>
      </div>
      <div className="livebar" aria-live="polite">
        <span className={error ? "dot off" : "dot"} />
        {error ? "Sin conexión; reintentando…" : `Actualizado ${new Date(data.asOf).toLocaleTimeString("es-VE")}`}
        {data.cuadra ? <span className="tag green">Libros cuadrados</span> : <span className="tag red">Descuadre detectado</span>}
      </div>

      <h2>Resultado del año</h2>
      <div className="scroll"><table>
        <tbody>
          <tr><td>Ingresos</td><td className="n">{fmt(data.ingresosAnio)}</td></tr>
          <tr><td>Costos</td><td className="n">{fmt(data.costosAnio)}</td></tr>
          <tr><td>Gastos</td><td className="n">{fmt(data.gastosAnio)}</td></tr>
        </tbody>
        <tfoot><tr><td>Utilidad o pérdida</td><td className="n">{fmt(data.resultadoAnio)}</td></tr></tfoot>
      </table></div>

      <h2>Últimos asientos</h2>
      <div className="scroll"><table>
        <thead><tr><th>Número</th><th>Fecha</th><th>Concepto</th><th>Origen</th><th>Registró</th><th className="n">Monto</th></tr></thead>
        <tbody>
          {data.recientes.length === 0 && <tr><td colSpan={6}>Aún no hay asientos. Registre el primero en «Nuevo asiento».</td></tr>}
          {data.recientes.map((r) => (
            <tr key={r.id} className={r.status === "anulado" ? "void" : undefined}>
              <td><Link href={`/diario/${r.id}`}>{r.number}</Link></td><td>{r.date}</td><td>{r.concept}</td>
              <td><span className="tag">{r.source}</span></td><td>{r.by}</td><td className="n">{fmt(r.total)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
