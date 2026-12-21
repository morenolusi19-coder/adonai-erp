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
  if (newPassword.length < 10) fail("La nueva contraseña debe tener al menos 10 caracteres.");
  if (newPassword !== confirmPassword) fail("La confirmación no coincide.");
  const [record] = await db.select().from(users).where(eq(users.id, u.id)).limit(1);
  if (!record || !(await bcrypt.compare(currentPassword, record.passwordHash))) fail("La contraseña actual es incorrecta.");
  await db.update(users).set({ passwordHash: await bcrypt.hash(newPassword, 12) }).where(eq(users.id, u.id));
  revalidatePath("/usuarios");
  redirect("/usuarios?passwordOk=1");
}

export async function createUser(fd: FormData) {
  const admin = await requireUser();
  const fail = (m: string): never => redirect(`/usuarios?error=${encodeURIComponent(m)}`);
  if (admin.role !== "admin") fail("Solo el administrador puede crear usuarios.");
  const parsed = z.object({
    username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/, "Use letras, números, punto, guion o guion bajo."),
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().optional().or(z.literal("")),
    password: z.string().min(10, "La contraseña debe tener al menos 10 caracteres."),
    role: z.enum(["admin", "contador", "operador", "lector"]),
  }).safeParse(Object.fromEntries(fd));
  if (parsed.success === false) {
    redirect(`/usuarios?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Datos inválidos.")}`);
  }
  const d = parsed.data;
  try {
    await db.transaction(async (tx) => {
      const [created] = await tx.insert(users).values({
        username: d.username, name: d.name, email: d.email || null,
        passwordHash: await bcrypt.hash(d.password, 12),
      }).returning({ id: users.id });
      await tx.insert(memberships).values({ userId: created.id, companyId: admin.companyId, role: d.role });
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
  if (admin.role !== "admin") redirect("/usuarios?error=No autorizado");
  const id = String(fd.get("userId") ?? "");
  const active = String(fd.get("active") ?? "") === "true";
  if (!id || id === admin.id) redirect("/usuarios?error=No puedes desactivar tu propia cuenta.");
  const membershipRows = await db.select({ userId: memberships.userId }).from(memberships)
    .where(and(eq(memberships.userId, id), eq(memberships.companyId, admin.companyId))).limit(1);
  if (!membershipRows.length) redirect("/usuarios?error=Usuario no encontrado.");
  await db.update(users).set({ active }).where(eq(users.id, id));
  revalidatePath("/usuarios");
  redirect("/usuarios?updated=1");
}

export async function resetUserPassword(fd: FormData) {
  const admin = await requireUser();
  if (admin.role !== "admin") redirect("/usuarios?error=No autorizado");
  const id = String(fd.get("userId") ?? "");
  const password = String(fd.get("password") ?? "");
  if (!id || password.length < 10) redirect("/usuarios?error=La clave temporal debe tener al menos 10 caracteres.");
  const rows = await db.select({ userId: memberships.userId }).from(memberships)
    .where(and(eq(memberships.userId, id), eq(memberships.companyId, admin.companyId))).limit(1);
  if (!rows.length) redirect("/usuarios?error=Usuario no encontrado.");
  await db.update(users).set({ passwordHash: await bcrypt.hash(password, 12) }).where(eq(users.id, id));
  revalidatePath("/usuarios");
  redirect("/usuarios?reset=1");
}
