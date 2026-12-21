import { sql } from "drizzle-orm";
import type { Tx } from "@/db";
import { sequences } from "@/db/schema";

export async function nextSequence(tx: Tx, companyId: string, key: string) {
  const [r] = await tx.insert(sequences).values({ companyId, key, value: 1 })
    .onConflictDoUpdate({ target: [sequences.companyId, sequences.key], set: { value: sql`${sequences.value} + 1` } })
    .returning({ v: sequences.value });
  return r.v;
}
