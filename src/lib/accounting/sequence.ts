import { sql } from "drizzle-orm";
import type { Tx } from "@/db";
import { sequences } from "@/db/schema";

/** Siguiente número de una serie. Si se indica `max`, la serie vuelve a 1 al superarlo. */
export async function nextSequence(tx: Tx, companyId: string, key: string, max?: number) {
  const bump = max ? sql`case when ${sequences.value} + 1 > ${max} then 1 else ${sequences.value} + 1 end` : sql`${sequences.value} + 1`;
  const [r] = await tx.insert(sequences).values({ companyId, key, value: 1 })
    .onConflictDoUpdate({ target: [sequences.companyId, sequences.key], set: { value: bump } })
    .returning({ v: sequences.value });
  return r.v;
}
