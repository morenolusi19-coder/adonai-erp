import { redirect } from "next/navigation";
import { auth } from "@/auth";

export type Role = "admin" | "contador" | "operador" | "lector";
export const WRITERS: Role[] = ["admin", "contador"];

export async function requireUser() {
  const s = await auth();
  if (!s?.user?.id || !s.user.companyId) redirect("/login");
  return { ...s.user, name: s.user.name ?? s.user.email ?? "" };
}
