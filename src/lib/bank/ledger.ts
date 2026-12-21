import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { bankStatementLines, journalEntries, journalLines } from "@/db/schema";
import { D } from "@/lib/money";

export async function unmatchedLedgerLines(companyId: string, accountId: string) {
  const rows = await db.select({ id: journalLines.id, date: journalEntries.date, number: journalEntries.number, concept: journalEntries.concept, debit: journalLines.debit, credit: journalLines.credit })
    .from(journalLines).innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .leftJoin(bankStatementLines, eq(bankStatementLines.journalLineId, journalLines.id))
    .where(and(eq(journalEntries.companyId, companyId), eq(journalLines.accountId, accountId), isNull(bankStatementLines.id)))
    .orderBy(journalEntries.date, journalEntries.number);
  return rows.map((r) => ({ id: r.id, date: r.date, number: r.number, concept: r.concept, net: D(r.debit).minus(D(r.credit)) }));
}
