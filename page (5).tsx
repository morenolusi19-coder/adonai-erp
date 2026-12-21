import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { bankAccounts, bankStatementLines, journalEntries, journalLines } from "@/db/schema";
import { autoReconcile, importStatement, matchManual, unmatch } from "@/actions/banking";
import Notice from "@/components/Notice";
import { unmatchedLedgerLines } from "@/lib/bank/ledger";
import { D, fmt } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function Conciliacion({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.id, id), eq(bankAccounts.companyId, u.companyId)));
  if (!bank) notFound();
  const canWrite = WRITERS.includes(u.role);

  const [pendingBank, pendingLedger, matched, [book]] = await Promise.all([
    db.select().from(bankStatementLines).where(and(eq(bankStatementLines.bankAccountId, id), isNull(bankStatementLines.journalLineId))).orderBy(asc(bankStatementLines.date)).limit(300),
    unmatchedLedgerLines(u.companyId, bank.accountId),
    db.select({ l: bankStatementLines, number: journalEntries.number, concept: journalEntries.concept }).from(bankStatementLines)
      .innerJoin(journalLines, eq(journalLines.id, bankStatementLines.journalLineId)).innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
      .where(and(eq(bankStatementLines.bankAccountId, id), isNotNull(bankStatementLines.journalLineId))).orderBy(sql`${bankStatementLines.date} desc`).limit(50),
    db.select({ net: sql<string>`coalesce(sum(${journalLines.debit}) - sum(${journalLines.credit}), 0)` }).from(journalLines)
      .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId)).where(and(eq(journalEntries.companyId, u.companyId), eq(journalLines.accountId, bank.accountId))),
  ]);
  const bankNet = pendingBank.reduce((s, l) => s.plus(l.amount), D(0));
  const ledgerNet = pendingLedger.reduce((s, l) => s.plus(l.net), D(0));

  return (
    <>
      <h1>Conciliación: {bank.name}</h1>
      <p className="lead"><Link href="/bancos">← Bancos</Link> · Compare el estado de cuenta del banco con lo registrado en libros. Lo que queda sin pareja es lo que falta registrar o lo que está en tránsito.</p>
      <Notice error={sp.error} ok={sp.ok} />
      <div className="scroll"><table style={{ maxWidth: 560 }}>
        <tbody>
          <tr><td>Saldo en libros</td><td className="n">{fmt(book.net)}</td></tr>
          <tr><td>Movimientos del banco sin conciliar (neto)</td><td className="n">{fmt(bankNet)}</td></tr>
          <tr><td>Partidas de libros sin conciliar (neto)</td><td className="n">{fmt(ledgerNet)}</td></tr>
        </tbody>
      </table></div>

      {canWrite && (
        <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap", margin: "1.25rem 0", alignItems: "end" }}>
          <form action={importStatement} className="inline" style={{ margin: 0 }} encType="multipart/form-data">
            <input type="hidden" name="bankAccountId" value={id} />
            <label>Estado de cuenta del banco (.xlsx o .csv)<input type="file" name="file" accept=".xlsx,.csv,.txt" required /></label>
            <button className="ghost" type="submit">Importar</button>
          </form>
          <form action={autoReconcile} style={{ margin: 0 }}><input type="hidden" name="bankAccountId" value={id} /><button className="primary" type="submit">Conciliar automáticamente</button></form>
        </div>
      )}

      <form action={matchManual}>
        <input type="hidden" name="bankAccountId" value={id} />
        <div className="grid2" style={{ alignItems: "start", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))" }}>
          <div>
            <h2 style={{ marginTop: "1rem" }}>Banco sin conciliar ({pendingBank.length})</h2>
            <div className="scroll"><table>
              <thead><tr><th></th><th>Fecha</th><th>Descripción</th><th className="n">Monto</th></tr></thead>
              <tbody>
                {pendingBank.length === 0 && <tr><td colSpan={4}>Nada pendiente.</td></tr>}
                {pendingBank.map((l) => (
                  <tr key={l.id}><td><input type="radio" name="statementLineId" value={l.id} aria-label={`Seleccionar movimiento del banco ${l.date}`} style={{ minWidth: "auto" }} /></td>
                    <td>{l.date}</td><td>{l.description}{l.reference ? <small> · ref. {l.reference}</small> : null}</td><td className="n">{fmt(l.amount)}</td></tr>
                ))}
              </tbody>
            </table></div>
          </div>
          <div>
            <h2 style={{ marginTop: "1rem" }}>Libros sin conciliar ({pendingLedger.length})</h2>
            <div className="scroll"><table>
              <thead><tr><th></th><th>Fecha</th><th>Asiento</th><th className="n">Monto</th></tr></thead>
              <tbody>
                {pendingLedger.length === 0 && <tr><td colSpan={4}>Nada pendiente.</td></tr>}
                {pendingLedger.map((g) => (
                  <tr key={g.id}><td><input type="radio" name="journalLineId" value={g.id} aria-label={`Seleccionar partida ${g.number}`} style={{ minWidth: "auto" }} /></td>
                    <td>{g.date}</td><td>{g.number}<small> · {g.concept}</small></td><td className="n">{fmt(g.net)}</td></tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </div>
        {canWrite && <p><button className="primary" type="submit">Conciliar selección</button> <small>Solo se concilian partidas del mismo monto.</small></p>}
      </form>

      <h2>Conciliados recientes</h2>
      <div className="scroll"><table>
        <thead><tr><th>Fecha banco</th><th>Descripción</th><th>Asiento</th><th className="n">Monto</th><th></th></tr></thead>
        <tbody>
          {matched.length === 0 && <tr><td colSpan={5}>Todavía no hay movimientos conciliados.</td></tr>}
          {matched.map((m) => (
            <tr key={m.l.id}><td>{m.l.date}</td><td>{m.l.description}</td><td>{m.number}</td><td className="n">{fmt(m.l.amount)}</td>
              <td>{canWrite && <form action={unmatch}><input type="hidden" name="bankAccountId" value={id} /><input type="hidden" name="statementLineId" value={m.l.id} /><button className="ghost" type="submit">Deshacer</button></form>}</td></tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
