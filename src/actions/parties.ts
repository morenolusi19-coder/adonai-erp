"use server";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { thirdParties } from "@/db/schema";
import { audit } from "@/lib/accounting/engine";
import { requireUser, type Role } from "@/lib/session";

const ALLOWED: Role[] = ["admin", "contador", "operador"];
const schema = z.object({
  rif: z.string().transform((v) => v.toUpperCase().replace(/[-\s]/g, "")).pipe(z.string().regex(/^[VEJPGC]\d{7,10}$/, "RIF no válido (ej. J-123456789).")),
  name: z.string().trim().min(3, "El nombre es muy corto.").max(200),
  address: z.string().trim().max(300).default(""),
  email: z.string().trim().max(120).email("Correo no válido.").or(z.literal("")).default(""),
  category: z.enum(["proveedor", "cliente", "ambos"]),
  personType: z.enum(["Jurídica Domiciliada", "Natural Residente", "Jurídica No Domiciliada", "Natural No Residente", "Gubernamental"]),
  taxpayerType: z.enum(["Especial", "Ordinario", "Formal", "Exento"]),
  retIvaPct: z.coerce.number().refine((v) => [0, 75, 100].includes(v), "La retención de IVA es 0, 75 o 100."),
  retIslrPct: z.coerce.number().min(0).max(100),
});

export async function createParty(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/terceros?error=${encodeURIComponent(m)}`);
  if (!ALLOWED.includes(u.role)) fail("Su rol no permite registrar terceros.");
  const p = schema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  const [dup] = await db.select({ id: thirdParties.id }).from(thirdParties).where(and(eq(thirdParties.companyId, u.companyId), eq(thirdParties.rif, d.rif)));
  if (dup) return fail(`El RIF ${d.rif} ya está registrado.`);
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(thirdParties).values({ ...d, retIslrPct: String(d.retIslrPct), companyId: u.companyId }).returning();
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "CREAR", entity: "third_parties", entityId: row.id, detail: { rif: d.rif, name: d.name } });
  });
  revalidatePath("/terceros");
  redirect("/terceros?ok=1");
}
