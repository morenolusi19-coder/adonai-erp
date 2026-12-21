import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { journalEntries, journalLines } from "@/db/schema";
import { fmt } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Diario() {
  const u = await requireUser();
  const rows = await db.select({
    id: journalEntries.id, number: journalEntries.number, date: journalEntries.date, concept: journalEntries.concept,
    source: journalEntries.source, status: journalEntries.status,
    total: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
  }).from(journalEntries).leftJoin(journalLines, eq(journalLines.entryId, journalEntries.id))
    .where(eq(journalEntries.companyId, u.companyId)).groupBy(journalEntries.id)
    .orderBy(desc(journalEntries.date), desc(journalEntries.number)).limit(200);

  return (
    <>
      <h1>Libro diario</h1>
      <p className="lead">Todos los asientos de la empresa, vengan de un registro manual o de otro módulo. Se muestran los 200 más recientes.</p>
      {WRITERS.includes(u.role) && <p><Link className="btn" href="/diario/nuevo">Nuevo asiento</Link></p>}
      <div className="scroll"><table>
        <thead><tr><th>Número</th><th>Fecha</th><th>Concepto</th><th>Origen</th><th>Estado</th><th className="n">Monto</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={6}>Todavía no hay asientos.</td></tr>}
          {rows.map((r) => (
            <tr key={r.id} className={r.status === "anulado" ? "void" : undefined}>
              <td><Link href={`/diario/${r.id}`}>{r.number}</Link></td><td>{r.date}</td><td>{r.concept}</td>
              <td><span className="tag">{r.source}</span></td>
              <td>{r.status === "anulado" ? <span className="tag red">Anulado</span> : "Contabilizado"}</td>
              <td className="n">{fmt(r.total)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
