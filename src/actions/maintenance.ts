"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { initializeDatabase, pendingTables } from "@/db/bootstrap";
import { audit } from "@/lib/accounting/engine";
import { seedChart } from "@/lib/accounting/chart";
import { requireUser } from "@/lib/session";

/** Aplica las sentencias del instalador (todas son idempotentes: crean solo lo que falta y no tocan datos). */
export async function applyDatabaseUpdates() {
  const u = await requireUser();
  if (u.role !== "admin") redirect("/mantenimiento?error=" + encodeURIComponent("Solo un administrador puede actualizar la base de datos."));
  let created: string[] = [];
  try {
    await db.transaction(async (tx) => {
      const before = await pendingTables(tx);
      await initializeDatabase(tx);
      await seedChart(tx, u.companyId); // agrega las cuentas base nuevas (nómina, inventario) sin tocar las existentes
      created = before;
      await audit(tx, { companyId: u.companyId, userId: u.id, action: "ACTUALIZAR_BD", entity: "mantenimiento", detail: { tablasNuevas: before } });
    });
  } catch (e) {
    console.error("Error al actualizar la base de datos", e);
    redirect("/mantenimiento?error=" + encodeURIComponent("No se pudo actualizar la base de datos. No se hizo ningún cambio parcial."));
  }
  revalidatePath("/", "layout");
  redirect("/mantenimiento?ok=" + encodeURIComponent(created.length ? `Base actualizada: se crearon ${created.length} tablas nuevas.` : "La base ya estaba al día."));
}
