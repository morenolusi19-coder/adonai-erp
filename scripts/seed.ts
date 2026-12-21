import bcrypt from "bcryptjs";
import { db } from "../src/db";
import { companies, fiscalParams, memberships, periods, users } from "../src/db/schema";
import { seedChart } from "../src/lib/accounting/chart";

async function main() {
  const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`Falta ${k} en .env.local`); return v; };
  const username = need("SEED_ADMIN_USERNAME").trim();
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) throw new Error("SEED_ADMIN_USERNAME debe tener entre 3 y 40 caracteres: letras, números, punto, guion o guion bajo.");
  const password = need("SEED_ADMIN_PASSWORD");
  if (password.length < 10) throw new Error("SEED_ADMIN_PASSWORD debe tener al menos 10 caracteres.");

  await db.transaction(async (tx) => {
    const [company] = await tx.insert(companies).values({ name: need("SEED_COMPANY_NAME"), rif: need("SEED_COMPANY_RIF") }).returning();
    const [user] = await tx.insert(users).values({
      username, email: process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || null,
      name: need("SEED_ADMIN_NAME"), passwordHash: await bcrypt.hash(password, 12),
    }).returning();
    await tx.insert(memberships).values({ userId: user.id, companyId: company.id, role: "admin" });
    await tx.insert(fiscalParams).values({ companyId: company.id });
    const y = new Date().getFullYear();
    await tx.insert(periods).values(Array.from({ length: 12 }, (_, i) => ({ companyId: company.id, year: y, month: i + 1 })));
    await seedChart(tx, company.id);
    console.log(`Listo: empresa "${company.name}" y administrador ${username}.`);
  });
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
