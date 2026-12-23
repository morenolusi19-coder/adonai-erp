// Ejecuta las pruebas contra un Postgres en memoria (PGlite), sin tocar Neon ni su base real.
// Copia el código a una carpeta temporal, cambia la conexión y la sesión por versiones de prueba, y corre cada suite.
import { cpSync, rmSync, mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = process.cwd(), tmp = join(root, ".test-tmp");
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
cpSync(join(root, "src"), join(tmp, "src"), { recursive: true });
cpSync(join(root, "tsconfig.json"), join(tmp, "tsconfig.json"));
cpSync(join(root, "tests/fixtures"), join(tmp, "fixtures"), { recursive: true });
mkdirSync(join(tmp, "src/stubs"), { recursive: true });

writeFileSync(join(tmp, "src/db/index.ts"), `import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema";
export const client = new PGlite();
export const db = drizzle(client, { schema });
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
`);
writeFileSync(join(tmp, "src/lib/session.ts"), `export type Role = "admin" | "contador" | "operador" | "lector";
export const WRITERS: Role[] = ["admin", "contador"];
const cur = () => (globalThis as any).__user as { id: string; companyId: string; role: Role; name: string; email: string };
export async function getSessionUser() { return cur() ?? null; }
export async function requireUser() { return cur(); }
`);
writeFileSync(join(tmp, "src/stubs/cache.ts"), `export function revalidatePath(_: string, __?: string) {}\n`);
writeFileSync(join(tmp, "src/stubs/nav.ts"), `export class Redirect extends Error { constructor(public url: string) { super("REDIRECT " + url); } }
export function redirect(url: string): never { throw new Redirect(url); }
export function notFound(): never { throw new Error("notFound"); }
`);
for (const dir of ["src/actions"]) for (const f of readdirSync(join(tmp, dir))) {
  const p = join(tmp, dir, f);
  writeFileSync(p, readFileSync(p, "utf8").replaceAll('from "next/cache"', 'from "@/stubs/cache"').replaceAll('from "next/navigation"', 'from "@/stubs/nav"'));
}

const suites = readdirSync(join(root, "tests")).filter((f) => f.endsWith(".test.mts")).sort();
let failed = 0, total = 0;
for (const f of suites) {
  cpSync(join(root, "tests", f), join(tmp, f));
  console.log(`\n=== ${f} ===`);
  const r = spawnSync("npx", ["tsx", f], { cwd: tmp, encoding: "utf8", env: { ...process.env, NODE_PATH: join(root, "node_modules") } });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr);
  const m = (r.stdout ?? "").match(/(\d+) correctas, (\d+) fallidas/);
  if (m) { total += +m[1] + +m[2]; failed += +m[2]; } else failed++;
  if (r.status !== 0 && !m) console.log("  (la suite terminó con error)");
}
if (!process.env.KEEP_TEST_TMP) rmSync(tmp, { recursive: true, force: true });
console.log(`\nResumen: ${total - failed} de ${total} comprobaciones correctas.`);
process.exit(failed ? 1 : 0);
