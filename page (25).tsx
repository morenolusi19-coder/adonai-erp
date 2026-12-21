import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, journalEntries, journalLines } from "@/db/schema";
import { voidEntryAction } from "@/actions/entries";
import Notice from "@/components/Notice";
import { D, fmt, fmtOrDash, today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Asiento({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [e] = await db.select().from(journalEntries).where(and(eq(journalEntries.id, id), eq(journalEntries.companyId, u.companyId)));
  if (!e) notFound();
  const lines = await db.select({ code: accounts.code, name: accounts.name, debit: journalLines.debit, credit: journalLines.credit, memo: journalLines.memo })
    .from(journalLines).innerJoin(accounts, eq(accounts.id, journalLines.accountId)).where(eq(journalLines.entryId, e.id)).orderBy(asc(journalLines.debit), asc(accounts.code));
  const td = lines.reduce((s, l) => s.plus(D(l.debit)), D(0));
  const tc = lines.reduce((s, l) => s.plus(D(l.credit)), D(0));
  const canVoid = WRITERS.includes(u.role) && e.status === "contabilizado" && !e.reversalOf;

  return (
    <>
      <h1>Asiento {e.number} {e.status === "anulado" && <span className="tag red">Anulado</span>}</h1>
      <p className="lead">{e.date} · {e.concept} · origen {e.source}{e.sourceRef ? ` (${e.sourceRef})` : ""}</p>
      <Notice error={sp.error} ok={sp.ok ? "Asiento anulado con su asiento de reverso." : undefined} />
      <div className="scroll"><table>
        <thead><tr><th>Cuenta</th><th>Detalle</th><th className="n col-debe">Debe</th><th className="n col-haber">Haber</th></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i}><td>{l.code} {l.name}</td><td>{l.memo}</td><td className="n col-debe">{fmtOrDash(l.debit)}</td><td className="n col-haber">{fmtOrDash(l.credit)}</td></tr>
        ))}</tbody>
        <tfoot><tr><td colSpan={2}>Totales</td><td className="n col-debe">{fmt(td)}</td><td className="n col-haber">{fmt(tc)}</td></tr></tfoot>
      </table></div>
      {canVoid && (
        <form action={voidEntryAction} className="inline" style={{ marginTop: "1.5rem" }}>
          <input type="hidden" name="id" value={e.id} />
          <label>Fecha del reverso<input type="date" name="date" defaultValue={today()} required /></label>
          <button className="danger" type="submit">Anular asiento</button>
        </form>
      )}
    </>
  );
}
