"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { AccountingError, postEntry, voidEntry } from "@/lib/accounting/engine";
import { requireUser, WRITERS } from "@/lib/session";

const payload = z.object({
  date: z.string(),
  concept: z.string().min(3),
  lines: z.array(z.object({
    accountId: z.string().uuid(), debit: z.string().default("0"), credit: z.string().default("0"), memo: z.string().optional(),
  })).min(2),
});

export async function createEntry(raw: unknown): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) return { ok: false, error: "Su rol no permite registrar asientos." };
  const p = payload.safeParse(raw);
  if (!p.success) return { ok: false, error: "Faltan datos: revise fecha, concepto y cuentas." };
  try {
    const e = await db.transaction((tx) => postEntry(tx, { ...p.data, companyId: u.companyId, userId: u.id, source: "MANUAL" }));
    revalidatePath("/diario");
    return { ok: true, id: e.id };
  } catch (err) {
    if (err instanceof AccountingError) return { ok: false, error: err.message };
    throw err;
  }
}

export async function voidEntryAction(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("id"));
  const date = String(fd.get("date"));
  if (!WRITERS.includes(u.role)) redirect(`/diario/${id}?error=${encodeURIComponent("Su rol no permite anular asientos.")}`);
  let error: string | null = null;
  try {
    await db.transaction((tx) => voidEntry(tx, { companyId: u.companyId, userId: u.id, entryId: id, date }));
  } catch (err) {
    if (err instanceof AccountingError) error = err.message; else throw err;
  }
  revalidatePath("/diario");
  redirect(error ? `/diario/${id}?error=${encodeURIComponent(error)}` : `/diario/${id}?ok=1`);
}
