import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, users } from "@/db/schema";

export type Role = "admin" | "contador" | "operador" | "lector";

/** Lee de la base al usuario de una sesión: null si fue desactivado o ya no pertenece a la empresa. El rol es el vigente, no el del token. */
export async function loadActiveUser(id: string, companyId: string) {
  const [r] = await db.select({ name: users.name, email: users.email, active: users.active, role: memberships.role })
    .from(users).innerJoin(memberships, eq(memberships.userId, users.id))
    .where(and(eq(users.id, id), eq(memberships.companyId, companyId))).limit(1);
  if (!r || !r.active) return null;
  return { id, companyId, role: r.role as Role, name: r.name, email: r.email ?? "" };
}
