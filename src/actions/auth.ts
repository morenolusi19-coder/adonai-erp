"use server";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/db";
import { memberships, users } from "@/db/schema";
import { signIn, signOut } from "@/auth";
import { requireUser } from "@/lib/session";
import { audit } from "@/lib/accounting/engine";
import { passwordProblem } from "@/lib/password";

export async function login(fd: FormData) {
  try {
    // Auth.js v5 Server Action: dejar que signIn gestione la redirección
    // solo después de autenticar correctamente.
    await signIn("credentials", {
      username: String(fd.get("username") ?? "").trim(),
      password: String(fd.get("password") ?? ""),
      redirectTo: "/dashboard",
    });
  } catch (e) {
    if (e instanceof AuthError) redirect("/login?error=1");
    throw e;
  }
}

export async function logout() {
  await signOut({ redirectTo: "/login" });
}

export async function changeOwnPassword(fd: FormData) {
  const u = await requireUser();
  const currentPassword = String(fd.get("currentPassword") ?? "");
  const newPassword = String(fd.get("newPassword") ?? "");
  const confirmPassword = String(fd.get("confirmPassword") ?? "");
  const fail = (m: string): never => redirect(`/usuarios?passwordError=${encodeURIComponent(m)}`);
  const [record] = await db.select().from(users).where(eq(users.id, u.id)).limit(1);
  const problem = passwordProblem(newPassword, record?.username);
  if (problem) fail(problem);
  if (newPassword !== confirmPassword) fail("La confirmación no coincide.");
  if (!record || !(await bcrypt.compare(currentPassword, record.passwordHash))) fail("La contraseña actual es incorrecta.");
  const hash = await bcrypt.hash(newPassword, 12);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: hash }).where(eq(users.id, u.id));
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "CAMBIAR_CLAVE", entity: "users", entityId: u.id });
  });
  revalidatePath("/usuarios");
  redirect("/usuarios?passwordOk=1");
}

/** Cuántos administradores activos quedarían en la empresa sin contar a `exceptId`. */
async function otherActiveAdmins(companyId: string, exceptId: string) {
  const rows = await db.select({ id: users.id }).from(users).innerJoin(memberships, eq(memberships.userId, users.id))
    .where(and(eq(memberships.companyId, companyId), eq(memberships.role, "admin"), eq(users.active, true)));
  return rows.filter((r) => r.id !== exceptId).length;
}

export async function createUser(fd: FormData) {
  const admin = await requireUser();
  const fail = (m: string): never => redirect(`/usuarios?error=${encodeURIComponent(m)}`);
  if (admin.role !== "admin") fail("Solo el administrador puede crear usuarios.");
  const parsed = z.object({
    username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/, "Use letras, números, punto, guion o guion bajo."),
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().optional().or(z.literal("")),
    password: z.string(),
    role: z.enum(["admin", "contador", "operador", "lector"]),
  }).safeParse(Object.fromEntries(fd));
  if (parsed.success === false) {
    redirect(`/usuarios?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Datos inválidos.")}`);
  }
  const d = parsed.data;
  const problem = passwordProblem(d.password, d.username);
  if (problem) fail(problem);
  try {
    await db.transaction(async (tx) => {
      const [created] = await tx.insert(users).values({
        username: d.username, name: d.name, email: d.email || null,
        passwordHash: await bcrypt.hash(d.password, 12),
      }).returning({ id: users.id });
      await tx.insert(memberships).values({ userId: created.id, companyId: admin.companyId, role: d.role });
      await audit(tx, { companyId: admin.companyId, userId: admin.id, action: "CREAR_USUARIO", entity: "users", entityId: created.id, detail: { username: d.username, role: d.role } });
    });
  } catch (e) {
    if (String(e).includes("unique")) fail("El usuario o correo ya está registrado.");
    throw e;
  }
  revalidatePath("/usuarios");
  redirect("/usuarios?created=1");
}

export async function setUserActive(fd: FormData) {
  const admin = await requireUser();
  const fail = (m: string): never => redirect(`/usuarios?error=${encodeURIComponent(m)}`);
  if (admin.role !== "admin") fail("No autorizado.");
  const id = String(fd.get("userId") ?? "");
  const active = String(fd.get("active") ?? "") === "true";
  if (!id || id === admin.id) fail("No puedes desactivar tu propia cuenta.");
  const [target] = await db.select({ role: memberships.role }).from(memberships)
    .where(and(eq(memberships.userId, id), eq(memberships.companyId, admin.companyId))).limit(1);
  if (!target) fail("Usuario no encontrado.");
  if (!active && target.role === "admin" && (await otherActiveAdmins(admin.companyId, id)) === 0) fail("No se puede desactivar al último administrador activo.");
  await db.transaction(async (tx) => {
    await tx.update(users).set({ active }).where(eq(users.id, id));
    await audit(tx, { companyId: admin.companyId, userId: admin.id, action: active ? "ACTIVAR_USUARIO" : "DESACTIVAR_USUARIO", entity: "users", entityId: id });
  });
  revalidatePath("/usuarios");
  redirect("/usuarios?updated=1");
}

export async function setUserRole(fd: FormData) {
  const admin = await requireUser();
  const fail = (m: string): never => redirect(`/usuarios?error=${encodeURIComponent(m)}`);
  if (admin.role !== "admin") fail("No autorizado.");
  const id = String(fd.get("userId") ?? "");
  const role = z.enum(["admin", "contador", "operador", "lector"]).safeParse(fd.get("role"));
  if (!role.success || !id) fail("Rol no válido.");
  if (id === admin.id) fail("No puedes cambiar tu propio rol.");
  const [target] = await db.select({ role: memberships.role }).from(memberships)
    .where(and(eq(memberships.userId, id), eq(memberships.companyId, admin.companyId))).limit(1);
  if (!target) fail("Usuario no encontrado.");
  const newRole = role.success ? role.data : target.role;
  if (target.role === "admin" && newRole !== "admin" && (await otherActiveAdmins(admin.companyId, id)) === 0) fail("No se puede quitar el rol al último administrador activo.");
  await db.transaction(async (tx) => {
    await tx.update(memberships).set({ role: newRole }).where(and(eq(memberships.userId, id), eq(memberships.companyId, admin.companyId)));
    await audit(tx, { companyId: admin.companyId, userId: admin.id, action: "CAMBIAR_ROL", entity: "users", entityId: id, detail: { from: target.role, to: newRole } });
  });
  revalidatePath("/usuarios");
  redirect("/usuarios?roleChanged=1");
}

export async function resetUserPassword(fd: FormData) {
  const admin = await requireUser();
  const fail = (m: string): never => redirect(`/usuarios?error=${encodeURIComponent(m)}`);
  if (admin.role !== "admin") fail("No autorizado.");
  const id = String(fd.get("userId") ?? "");
  const password = String(fd.get("password") ?? "");
  const [target] = await db.select({ username: users.username }).from(users).innerJoin(memberships, eq(memberships.userId, users.id))
    .where(and(eq(users.id, id), eq(memberships.companyId, admin.companyId))).limit(1);
  if (!target) fail("Usuario no encontrado.");
  const problem = passwordProblem(password, target.username);
  if (problem) fail(problem);
  const hash = await bcrypt.hash(password, 12);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: hash }).where(eq(users.id, id));
    await audit(tx, { companyId: admin.companyId, userId: admin.id, action: "RESTABLECER_CLAVE", entity: "users", entityId: id });
  });
  revalidatePath("/usuarios");
  redirect("/usuarios?reset=1");
}
