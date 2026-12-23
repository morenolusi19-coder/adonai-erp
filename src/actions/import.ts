"use server";
import { readSheet } from "read-excel-file/node";
import { eq, inArray, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { thirdParties } from "@/db/schema";
import { audit } from "@/lib/accounting/engine";
import { requireUser, type Role } from "@/lib/session";

const ALLOWED: Role[] = ["admin", "contador", "operador"];
const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const enc = encodeURIComponent;

/** Importa clientes o proveedores desde Excel (columnas RIF, Nombre y, opcional, Dirección). Si el RIF existe, lo actualiza. */
export async function importParties(fd: FormData) {
  const u = await requireUser();
  const back = "/terceros/importar";
  if (!ALLOWED.includes(u.role)) redirect(`${back}?error=${enc("Su rol no permite importar terceros.")}`);
  const cat = String(fd.get("category"));
  if (cat !== "cliente" && cat !== "proveedor" && cat !== "ambos") redirect(`${back}?error=${enc("Elija la categoría.")}`);
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) redirect(`${back}?error=${enc("Elija un archivo .xlsx.")}`);
  if (!file.name.toLowerCase().endsWith(".xlsx")) redirect(`${back}?error=${enc("Use un archivo .xlsx.")}`);
  if (file.size > 2_000_000) redirect(`${back}?error=${enc("El archivo supera 2 MB.")}`);

  let grid: unknown[][];
  try { grid = (await readSheet(Buffer.from(await file.arrayBuffer()))) as unknown as unknown[][]; }
  catch { redirect(`${back}?error=${enc("No se pudo leer el archivo. ¿Es un .xlsx válido?")}`); }
  const h = grid.findIndex((r) => r.some((c) => norm(c) === "rif") && r.some((c) => /nombre|razon/.test(norm(c))));
  if (h < 0) redirect(`${back}?error=${enc("No se encontró la fila de encabezados: se esperan las columnas RIF y Nombre.")}`);
  const head = grid[h].map(norm);
  const cRif = head.indexOf("rif"), cName = head.findIndex((c) => /nombre|razon/.test(c)), cAddr = head.findIndex((c) => /direccion/.test(c)), cMail = head.findIndex((c) => /correo|email|e-mail/.test(c));

  const byRif = new Map<string, { rif: string; name: string; address: string; email: string }>();
  const errors: string[] = [];
  grid.slice(h + 1).forEach((r, i) => {
    if (!r.some((c) => String(c ?? "").trim())) return;
    const rif = String(r[cRif] ?? "").toUpperCase().replace(/[-\s.]/g, "");
    const name = String(r[cName] ?? "").trim().slice(0, 200);
    if (!/^[VEJPGC]\d{7,10}$/.test(rif)) return void errors.push(`fila ${h + i + 2}: RIF no válido`);
    if (name.length < 3) return void errors.push(`fila ${h + i + 2}: nombre vacío`);
    const mail = cMail >= 0 ? String(r[cMail] ?? "").trim().slice(0, 120) : "";
    byRif.set(rif, { rif, name, address: cAddr >= 0 ? String(r[cAddr] ?? "").trim().slice(0, 300) : "", email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) ? mail : "" });
  });
  const list = [...byRif.values()];
  if (list.length === 0) redirect(`${back}?error=${enc(errors[0] ?? "El archivo no tiene filas.")}`);
  if (list.length > 5000) redirect(`${back}?error=${enc("Máximo 5.000 filas por archivo.")}`);

  let created = 0, updated = 0;
  await db.transaction(async (tx) => {
    const existing = new Set<string>();
    for (let i = 0; i < list.length; i += 500) {
      const rows = await tx.select({ rif: thirdParties.rif }).from(thirdParties)
        .where(sql`${thirdParties.companyId} = ${u.companyId} and ${inArray(thirdParties.rif, list.slice(i, i + 500).map((x) => x.rif))}`);
      rows.forEach((r) => existing.add(r.rif));
    }
    for (let i = 0; i < list.length; i += 500) {
      await tx.insert(thirdParties).values(list.slice(i, i + 500).map((x) => ({ ...x, companyId: u.companyId, category: cat as "cliente" | "proveedor" | "ambos" })))
        .onConflictDoUpdate({
          target: [thirdParties.companyId, thirdParties.rif],
          set: {
            name: sql`excluded.name`,
            address: sql`case when excluded.address <> '' then excluded.address else ${thirdParties.address} end`,
            email: sql`case when excluded.email <> '' then excluded.email else ${thirdParties.email} end`,
            category: sql`case when ${thirdParties.category} = ${cat}::party_category then ${thirdParties.category} else 'ambos'::party_category end`,
          },
        });
    }
    created = list.filter((x) => !existing.has(x.rif)).length;
    updated = list.length - created;
    await audit(tx, { companyId: u.companyId, userId: u.id, action: "IMPORTAR", entity: "third_parties", detail: { created, updated, errors: errors.length, file: file.name } });
  });
  revalidatePath("/terceros");
  const msg = `${created} creados, ${updated} actualizados${errors.length ? `, ${errors.length} filas omitidas (${errors.slice(0, 3).join("; ")}${errors.length > 3 ? "…" : ""})` : ""}.`;
  redirect(`${back}?ok=${enc(msg)}`);
}
