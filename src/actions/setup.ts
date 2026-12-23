"use server";
import bcrypt from "bcryptjs";
import { timingSafeEqual } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { companies, fiscalParams, memberships, periods, users } from "@/db/schema";
import { initializeDatabase, isDatabaseInitialized } from "@/db/bootstrap";
import { seedChart } from "@/lib/accounting/chart";
import { passwordProblem } from "@/lib/password";

const formSchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  rif: z.string().trim().min(5).max(30),
  adminName: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(10).max(100),
  confirmPassword: z.string().min(10).max(100),
  email: z.string().trim().email().optional().or(z.literal("")),
});

/** El instalador solo funciona si el dueño definió SETUP_TOKEN en Vercel y lo escribe aquí: así nadie más puede reclamar una instalación vacía. */
function setupTokenOk(given: string) {
  const expected = process.env.SETUP_TOKEN ?? "";
  if (expected.length < 16) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function setupApplication(formData: FormData) {
  if (!process.env.SETUP_TOKEN || process.env.SETUP_TOKEN.length < 16) redirect(`/instalacion?error=${encodeURIComponent("El instalador está desactivado: defina SETUP_TOKEN (mínimo 16 caracteres) en las variables de entorno.")}`);
  if (!setupTokenOk(String(formData.get("setupToken") ?? ""))) redirect(`/instalacion?error=${encodeURIComponent("Código de instalación incorrecto.")}`);
  const parsed = formSchema.safeParse(Object.fromEntries(formData));
  if (parsed.success === false) redirect(`/instalacion?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Revisa los datos.")}`);
  const data = parsed.data;
  if (data.password !== data.confirmPassword) redirect("/instalacion?error=Las+claves+no+coinciden");
  const weak = passwordProblem(data.password, data.username);
  if (weak) redirect(`/instalacion?error=${encodeURIComponent(weak)}`);
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(19840721)`);
      if (await isDatabaseInitialized(tx)) return;
      await initializeDatabase(tx);
      const [company] = await tx.insert(companies).values({ name: data.companyName, rif: data.rif }).returning();
      const [admin] = await tx.insert(users).values({
        username: data.username,
        name: data.adminName,
        email: data.email || null,
        passwordHash: await bcrypt.hash(data.password, 12),
      }).returning();
      await tx.insert(memberships).values({ userId: admin.id, companyId: company.id, role: "admin" });
      await tx.insert(fiscalParams).values({ companyId: company.id });
      const year = new Date().getFullYear();
      await tx.insert(periods).values(Array.from({ length: 12 }, (_, i) => ({ companyId: company.id, year, month: i + 1 })));
      await seedChart(tx, company.id);
    });
  } catch (error) {
    console.error("Error durante la configuración inicial de Adonai ERP", error);
    redirect(`/instalacion?error=${encodeURIComponent("No se pudo completar la instalación. Verifica la conexión de Neon y solicita asistencia con el detalle del error.")}`);
  }
  redirect("/login?setup=complete");
}
