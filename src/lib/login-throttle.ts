import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { loginAttempts } from "@/db/schema";

const MAX_FAILS = 8;   // intentos fallidos permitidos
const WINDOW = sql`now() - interval '15 minutes'`;

/** Bloqueo temporal por usuario tras fallos repetidos. Si la tabla aún no existe (antes de actualizar la base), no bloquea. */
export async function isLockedOut(username: string) {
  try {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(loginAttempts)
      .where(and(eq(loginAttempts.username, username), eq(loginAttempts.ok, false), gte(loginAttempts.at, WINDOW)));
    return r.n >= MAX_FAILS;
  } catch { return false; }
}

export async function recordAttempt(username: string, ok: boolean) {
  try {
    if (ok) {
      await db.delete(loginAttempts).where(eq(loginAttempts.username, username)); // un acceso correcto borra los fallos
      await db.delete(loginAttempts).where(sql`${loginAttempts.at} < now() - interval '7 days'`);
    } else {
      await db.insert(loginAttempts).values({ username, ok: false });
    }
  } catch { /* la tabla puede no existir todavía */ }
}
