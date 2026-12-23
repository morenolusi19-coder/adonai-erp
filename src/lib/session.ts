import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { loadActiveUser, type Role } from "@/lib/session-user";

export type { Role };
export const WRITERS: Role[] = ["admin", "contador"];

/**
 * Usuario de la sesión, verificado contra la base de datos en cada petición:
 * si lo desactivan o le cambian el rol, el efecto es inmediato (no espera a que venza el token de 8 horas).
 */
export async function getSessionUser() {
  const s = await auth();
  const id = s?.user?.id, companyId = s?.user?.companyId;
  if (!id || !companyId) return null;
  return loadActiveUser(id, companyId);
}

export async function requireUser() {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  return u;
}
