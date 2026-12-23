// Verifica que el SQL del instalador (src/db/bootstrap.ts) y el esquema de Drizzle (src/db/schema.ts) crean la misma base.
// Uso: npm run check:bootstrap   (corre antes de publicar si tocó el esquema)
import { PGlite } from "@electric-sql/pglite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const src = readFileSync("src/db/bootstrap.ts", "utf8");
const start = src.indexOf("const statements = [");
const stmts = [...src.slice(start, src.indexOf("\n];", start)).matchAll(/`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1]);
const out = mkdtempSync(join(tmpdir(), "drz-"));
execFileSync("npx", ["drizzle-kit", "generate", "--dialect", "postgresql", "--schema", "./src/db/schema.ts", "--out", out], { stdio: "ignore", env: { ...process.env, DATABASE_URL: "postgresql://x" } });

const A = new PGlite(), B = new PGlite();
for (const s of stmts) await A.exec(s);
for (const f of readdirSync(out).filter((f) => f.endsWith(".sql"))) for (const s of readFileSync(join(out, f), "utf8").split("--> statement-breakpoint")) await B.exec(s);

const norm = (v: unknown) => String(v ?? "").replace(/'([^']*)'::numeric/g, "$1").replace(/public\./g, "");
const queries: Record<string, string> = {
  columnas: `select table_name t, column_name c, data_type d, is_nullable n, coalesce(column_default,'') df, coalesce(numeric_precision::text,'') p, coalesce(numeric_scale::text,'') s from information_schema.columns where table_schema='public' order by 1,2`,
  indices: `select t.relname tbl, regexp_replace(pg_get_indexdef(i.indexrelid), 'INDEX \\S+ ON', 'INDEX ON') def from pg_index i join pg_class t on t.oid=i.indrelid join pg_namespace n on n.oid=t.relnamespace where n.nspname='public' and not i.indisprimary order by 1,2`,
  restricciones: `select conrelid::regclass::text t, contype ty, pg_get_constraintdef(oid) d from pg_constraint where connamespace='public'::regnamespace and contype in ('c','f','p') order by 1,2,3`,
  enumeraciones: `select t.typname n, string_agg(e.enumlabel, ',' order by e.enumsortorder) v from pg_type t join pg_enum e on e.enumtypid=t.oid group by 1 order by 1`,
};
let diffs = 0;
for (const [name, q] of Object.entries(queries)) {
  const keyOf = (r: Record<string, unknown>) => JSON.stringify(Object.values(r).map(norm));
  const ra = (await A.query(q)).rows as Record<string, unknown>[], rb = (await B.query(q)).rows as Record<string, unknown>[];
  const ka = new Set(ra.map(keyOf)), kb = new Set(rb.map(keyOf));
  const onlyA = ra.filter((r) => !kb.has(keyOf(r))), onlyB = rb.filter((r) => !ka.has(keyOf(r)));
  console.log(`${name}: instalador ${ra.length}, esquema ${rb.length}, diferencias ${onlyA.length + onlyB.length}`);
  onlyA.forEach((r) => console.log("   solo en el instalador:", keyOf(r)));
  onlyB.forEach((r) => console.log("   solo en el esquema   :", keyOf(r)));
  diffs += onlyA.length + onlyB.length;
}
console.log(diffs ? "\nHAY DIFERENCIAS: actualice src/db/bootstrap.ts para que coincida con src/db/schema.ts." : "\nIDÉNTICOS: el instalador y el esquema coinciden.");
process.exit(diffs ? 1 : 0);
