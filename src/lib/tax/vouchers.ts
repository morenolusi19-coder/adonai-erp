import { sql } from "drizzle-orm";
import type { Tx } from "@/db";
import { sequences } from "@/db/schema";
import { nextSequence } from "@/lib/accounting/sequence";

export type VoucherMode = "continuo" | "mensual";

/**
 * Número de comprobante de retención: AAAAMMSSSSSSSS (año, mes y secuencial de 8 dígitos), igual para IVA e ISLR.
 * La Providencia SNAT/2026/00093 (vigente desde el 19/04/2027) lo exige consecutivo, reiniciándolo solo si supera 99.999.999.
 * - "continuo": un solo correlativo por impuesto (modo recomendado).
 * - "mensual": el secuencial vuelve a 00000001 cada mes.
 * En modo continuo, si ya existían comprobantes de 14 dígitos, la serie arranca después del mayor secuencial usado.
 */
export async function issueVoucher(tx: Tx, companyId: string, tax: "iva" | "islr", date: string, mode: VoucherMode) {
  const ym = date.slice(0, 4) + date.slice(5, 7);
  const base = tax === "iva" ? "RIVA" : "RISLR";
  const key = mode === "mensual" ? `${base}-${ym}` : base;
  if (mode === "continuo") {
    const col = sql.raw(tax === "iva" ? "iva_voucher" : "islr_voucher");
    await tx.insert(sequences).values({ companyId, key, value: 0 }).onConflictDoNothing();
    await tx.execute(sql`update sequences set value = greatest(value, coalesce((select max(substr(${col}, 7, 8)::int) from tax_documents where company_id = ${companyId} and kind = 'compra' and ${col} ~ '^[0-9]{14}$'), 0)) where company_id = ${companyId} and key = ${key} and value = 0`);
  }
  const seq = await nextSequence(tx, companyId, key, 99_999_999);
  return `${ym}${String(seq).padStart(8, "0")}`;
}
