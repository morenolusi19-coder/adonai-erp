"use server";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { periods } from "@/db/schema";
import { audit } from "@/lib/accounting/engine";
import { requireUser, WRITERS } from "@/lib/session";

export async function setPeriodStatus(fd: FormData) {
  const u = await requireUser();
  const year = Number(fd.get("year")), month = Number(fd.get("month"));
  const status = fd.get("status") === "cerrado" ? "cerrado" : "abierto";
  const back = `/periodos?year=${year}`;
  if (!WRITERS.includes(u.role)) redirect(`${back}&error=${encodeURIComponent("Su rol no permite cambiar períodos.")}`);
  if (status === "abierto" && u.role !== "admin") redirect(`${back}&error=${encodeURIComponent("Solo un administrador puede reabrir un período cerrado.")}`);

  await db.transaction(async (tx) => {
    await tx.insert(periods).values({ companyId: u.companyId, year, month }).onConflictDoNothing();
    await tx.update(periods).set({ status, closedAt: status === "cerrado" ? new Date() : null })
      .where(and(eq(periods.companyId, u.companyId), eq(periods.year, year), eq(periods.month, month)));
    await audit(tx, { companyId: u.companyId, userId: u.id, action: status === "cerrado" ? "CERRAR_PERIODO" : "REABRIR_PERIODO", entity: "periods", entityId: `${year}-${month}` });
  });
  revalidatePath("/periodos");
  redirect(back);
}
