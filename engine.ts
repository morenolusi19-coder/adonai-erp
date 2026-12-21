import { and, eq, inArray, sql } from "drizzle-orm";
import Decimal from "decimal.js";
import type { Tx } from "@/db";
import { accounts, auditLog, journalEntries, journalLines, periods, sequences } from "@/db/schema";
import { D } from "@/lib/money";

export class AccountingError extends Error {}

export type LineInput = {
  accountId: string;
  debit?: string;
  credit?: string;
  memo?: string | null;
  costCenterId?: string | null;
};

export type EntryInput = {
  companyId: string;
  userId: string | null;
  date: string; // YYYY-MM-DD
  concept: string;
  source: string; // MANUAL | CP | CC | BANCO | NOMINA | ANULACION ...
  sourceRef?: string | null;
  reversalOf?: string | null;
  lines: LineInput[];
};

export async function audit(
  tx: Tx,
  a: { companyId: string; userId: string | null; action: string; entity: string; entityId?: string; detail?: unknown },
) {
  await tx.insert(auditLog).values({
    companyId: a.companyId, userId: a.userId, action: a.action,
    entity: a.entity, entityId: a.entityId, detail: a.detail ?? null,
  });
}

function assertDate(date: string) {
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
  if (!ok) throw new AccountingError("La fecha del asiento no es válida.");
}

/**
 * Único punto de entrada para escribir en el libro diario.
 * Todos los módulos (compras, ventas, bancos, nómina) deben llamar a esta función
 * dentro de SU MISMA transacción, de modo que documento y asiento se guarden juntos o no se guarden.
 */
export async function postEntry(tx: Tx, input: EntryInput) {
  assertDate(input.date);
  const concept = input.concept.trim();
  if (concept.length < 3) throw new AccountingError("El concepto del asiento es obligatorio.");

  // 1. Validar líneas y cuadre (debe = haber), con aritmética decimal exacta.
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);
  const lines = input.lines.map((l, i) => {
    const debit = D(l.debit || 0);
    const credit = D(l.credit || 0);
    const n = i + 1;
    if (debit.isNaN() || credit.isNaN()) throw new AccountingError(`Línea ${n}: monto no válido.`);
    if (debit.decimalPlaces() > 2 || credit.decimalPlaces() > 2) throw new AccountingError(`Línea ${n}: máximo 2 decimales.`);
    if (debit.isNegative() || credit.isNegative()) throw new AccountingError(`Línea ${n}: los montos no pueden ser negativos.`);
    if (debit.gt(0) === credit.gt(0)) throw new AccountingError(`Línea ${n}: indique un monto en el debe o en el haber, no en ambos ni en ninguno.`);
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
    return { ...l, debit: debit.toFixed(2), credit: credit.toFixed(2) };
  });
  if (lines.length < 2) throw new AccountingError("Un asiento necesita al menos dos líneas.");
  if (!totalDebit.equals(totalCredit)) {
    throw new AccountingError(`El asiento no cuadra: debe ${totalDebit.toFixed(2)} ≠ haber ${totalCredit.toFixed(2)}.`);
  }

  // 2. Las cuentas deben existir en la empresa, estar activas y aceptar movimientos.
  const ids = [...new Set(lines.map((l) => l.accountId))];
  const found = await tx.select().from(accounts).where(and(eq(accounts.companyId, input.companyId), inArray(accounts.id, ids)));
  if (found.length !== ids.length) throw new AccountingError("Una de las cuentas no existe en esta empresa.");
  for (const a of found) {
    if (!a.active) throw new AccountingError(`La cuenta ${a.code} ${a.name} está inactiva.`);
    if (!a.postable) throw new AccountingError(`La cuenta ${a.code} ${a.name} es de agrupación y no acepta movimientos.`);
  }

  // 3. El período contable debe estar abierto (se crea abierto si aún no existe).
  const [year, month] = input.date.split("-").map(Number);
  await tx.insert(periods).values({ companyId: input.companyId, year, month }).onConflictDoNothing();
  const [period] = await tx.select().from(periods).where(
    and(eq(periods.companyId, input.companyId), eq(periods.year, year), eq(periods.month, month)),
  );
  if (period.status === "cerrado") {
    throw new AccountingError(`El período ${String(month).padStart(2, "0")}/${year} está cerrado. Reábralo o use otra fecha.`);
  }

  // 4. Numeración correlativa sin saltos ni duplicados (bloqueo de fila por upsert).
  const key = `AS-${year}`;
  const [seq] = await tx.insert(sequences)
    .values({ companyId: input.companyId, key, value: 1 })
    .onConflictDoUpdate({ target: [sequences.companyId, sequences.key], set: { value: sql`${sequences.value} + 1` } })
    .returning({ v: sequences.value });
  const number = `${key}-${String(seq.v).padStart(6, "0")}`;

  // 5. Guardar cabecera y líneas.
  const [entry] = await tx.insert(journalEntries).values({
    companyId: input.companyId, number, date: input.date, periodId: period.id, concept,
    source: input.source, sourceRef: input.sourceRef ?? null, reversalOf: input.reversalOf ?? null,
    createdBy: input.userId,
  }).returning();

  await tx.insert(journalLines).values(lines.map((l) => ({
    entryId: entry.id, accountId: l.accountId, debit: l.debit, credit: l.credit,
    memo: l.memo ?? null, costCenterId: l.costCenterId ?? null,
  })));

  await audit(tx, {
    companyId: input.companyId, userId: input.userId, action: "CONTABILIZAR", entity: "journal_entries",
    entityId: entry.id, detail: { number, source: input.source, total: totalDebit.toFixed(2) },
  });
  return entry;
}

/**
 * Los asientos contabilizados no se editan ni se borran: se anulan con un asiento de reverso.
 * Así queda la huella completa para auditoría y para el SENIAT.
 */
export async function voidEntry(tx: Tx, a: { companyId: string; userId: string; entryId: string; date: string }) {
  const [orig] = await tx.select().from(journalEntries)
    .where(and(eq(journalEntries.id, a.entryId), eq(journalEntries.companyId, a.companyId)));
  if (!orig) throw new AccountingError("El asiento no existe.");
  if (orig.status === "anulado") throw new AccountingError("El asiento ya está anulado.");
  if (orig.reversalOf) throw new AccountingError("Un asiento de anulación no se puede anular.");

  const lines = await tx.select().from(journalLines).where(eq(journalLines.entryId, orig.id));
  const reversal = await postEntry(tx, {
    companyId: a.companyId, userId: a.userId, date: a.date, source: "ANULACION",
    sourceRef: orig.number, reversalOf: orig.id, concept: `Anulación del asiento ${orig.number}: ${orig.concept}`,
    lines: lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, memo: l.memo, costCenterId: l.costCenterId })),
  });
  await tx.update(journalEntries).set({ status: "anulado" }).where(eq(journalEntries.id, orig.id));
  await audit(tx, {
    companyId: a.companyId, userId: a.userId, action: "ANULAR", entity: "journal_entries",
    entityId: orig.id, detail: { number: orig.number, reversal: reversal.number },
  });
  return reversal;
}
