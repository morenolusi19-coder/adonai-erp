"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { accountSettings, accounts, companies, exchangeRates, fiscalParams } from "@/db/schema";
import { LINKS } from "@/lib/accounting/links";
import { audit } from "@/lib/accounting/engine";
import { requireUser } from "@/lib/session";

const num = (max = 1e12) => z.coerce.number().min(0).max(max);
const schema = z.object({
  name: z.string().trim().min(3), rif: z.string().trim().toUpperCase().regex(/^[VJGPEC]-?\d{7,10}(-?\d)?$/, "RIF no válido (ej. J-123456789)."),
  address: z.string().trim(), taxpayerType: z.enum(["especial", "ordinario", "formal"]),
  utValue: num(), ivaGeneral: num(100), ivaReducida: num(100), ivaLujo: num(100), igtf: num(100), sustraendoFactor: num(),
  voucherSeqMode: z.enum(["continuo", "mensual"]).default("continuo"),
});

export async function saveSettings(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/configuracion?error=${encodeURIComponent(m)}`);
  if (u.role !== "admin") fail("Solo un administrador puede cambiar la configuración.");
  const p = schema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  await db.transaction(async (tx) => {
    await tx.update(companies).set({ name: d.name, rif: d.rif, address: d.address, taxpayerType: d.taxpayerType }).where(eq(companies.id, u.companyId));
    const fp = { utValue: String(d.utValue), ivaGeneral: String(d.ivaGeneral), ivaReducida: String(d.ivaReducida), ivaLujo: String(d.ivaLujo), igtf: String(d.igtf), sustraendoFactor: String(d.sustraendoFactor), voucherSeqMode: d.voucherSeqMode, updatedAt: new Date() };
    await tx.insert(fiscalParams).values({ companyId: u.companyId, ...fp }).onConflictDoUpdate({ target: fiscalParams.companyId, set: fp });
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "EDITAR", entity: "configuracion", detail: d });
  });
  revalidatePath("/configuracion");
  redirect("/configuracion?ok=1");
}

export async function addRate(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/configuracion?error=${encodeURIComponent(m)}`);
  if (u.role !== "admin" && u.role !== "contador") fail("Su rol no permite registrar tasas.");
  const p = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), rate: z.coerce.number().positive() }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail("Indique una fecha y una tasa mayor que cero.");
  await db.insert(exchangeRates).values({ companyId: u.companyId, date: p.data.date, currency: "USD", rate: String(p.data.rate) })
    .onConflictDoUpdate({ target: [exchangeRates.companyId, exchangeRates.date, exchangeRates.currency], set: { rate: String(p.data.rate) } });
  revalidatePath("/configuracion");
  redirect("/configuracion?ok=1");
}

export async function saveLinks(fd: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/configuracion?error=${encodeURIComponent(m)}`);
  if (u.role !== "admin") fail("Solo un administrador puede cambiar las cuentas de enlace.");
  const chosen = Object.keys(LINKS).map((k) => [k, String(fd.get(`link_${k}`) ?? "")] as const).filter(([, v]) => v);
  const ids = [...new Set(chosen.map(([, v]) => v))];
  const ok = ids.length ? await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.companyId, u.companyId), eq(accounts.postable, true), inArray(accounts.id, ids))) : [];
  if (ok.length !== ids.length) fail("Una de las cuentas elegidas no es válida.");
  await db.transaction(async (tx) => {
    for (const [key, accountId] of chosen) {
      await tx.insert(accountSettings).values({ companyId: u.companyId, key, accountId })
        .onConflictDoUpdate({ target: [accountSettings.companyId, accountSettings.key], set: { accountId } });
    }
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "EDITAR", entity: "account_settings", detail: Object.fromEntries(chosen) });
  });
  revalidatePath("/configuracion");
  redirect("/configuracion?ok=1");
}
