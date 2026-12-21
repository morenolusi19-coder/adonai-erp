"use server";
import { and, eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { accounts, journalLines } from "@/db/schema";
import { audit } from "@/lib/accounting/engine";
import { parentCode } from "@/lib/accounting/chart";
import { requireUser, WRITERS } from "@/lib/session";

const schema = z.object({
  code: z.string().regex(/^\d+(\.\d+)*$/, "El código solo lleva números y puntos (ej. 1.1.08)."),
  name: z.string().trim().min(3, "El nombre es muy corto."),
  type: z.enum(["activo", "pasivo", "patrimonio", "ingreso", "costo", "gasto"]),
});

export async function createAccount(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/plan-de-cuentas?error=${encodeURIComponent(m)}`);
  if (!WRITERS.includes(u.role)) fail("Su rol no permite modificar el plan de cuentas.");
  const p = schema.safeParse(Object.fromEntries(fd));
  if (!p.success) fail(p.error.issues[0].message);
  const d = schema.parse(Object.fromEntries(fd));

  const pc = parentCode(d.code);
  let parent: typeof accounts.$inferSelect | undefined;
  if (pc) {
    [parent] = await db.select().from(accounts).where(and(eq(accounts.companyId, u.companyId), eq(accounts.code, pc)));
    if (!parent) fail(`Primero cree la cuenta padre ${pc}.`);
    if (parent!.type !== d.type) fail("La cuenta debe ser del mismo tipo que su cuenta padre.");
    const [used] = await db.select({ n: sql<number>`count(*)::int` }).from(journalLines).where(eq(journalLines.accountId, parent!.id));
    if (used.n > 0) fail(`La cuenta ${pc} ya tiene movimientos y no puede convertirse en agrupación.`);
  }
  const [dup] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.companyId, u.companyId), eq(accounts.code, d.code)));
  if (dup) fail(`El código ${d.code} ya existe.`);

  await db.transaction(async (tx) => {
    const [row] = await tx.insert(accounts).values({
      companyId: u.companyId, code: d.code, name: d.name, type: d.type, parentId: parent?.id ?? null,
    }).returning();
    if (parent) await tx.update(accounts).set({ postable: false }).where(eq(accounts.id, parent.id));
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "CREAR", entity: "accounts", entityId: row.id, detail: d });
  });
  revalidatePath("/plan-de-cuentas");
  redirect("/plan-de-cuentas?ok=1");
}
