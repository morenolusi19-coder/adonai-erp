import Decimal from "decimal.js";
import { D } from "@/lib/money";

export type Rates = { general: number; reducida: number; lujo: number; igtf: number; ut: number; sustraendoFactor: number };

export type DocAmounts = {
  baseGeneral: string; baseReducida: string; baseLujo: string; exento: string;
  ivaRetPct: number; islrPct: number; applySustraendo: boolean;
  /** Monto cobrado en divisas, expresado en bolívares (solo ventas; base del IGTF). */
  foreignPaid: string;
};

const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const nn = (v: string) => { const d = D(v || 0); return d.isNaN() || d.isNegative() ? D(0) : d; };

/**
 * Cálculo fiscal de un documento. Se usa tanto en el formulario (vista previa)
 * como en el servidor (valor definitivo), para que nunca haya dos resultados distintos.
 */
export function computeDoc(kind: "compra" | "venta", i: DocAmounts, rates: Rates) {
  const bg = nn(i.baseGeneral), br = nn(i.baseReducida), bl = nn(i.baseLujo), ex = nn(i.exento);
  const ivaG = r2(bg.times(rates.general).div(100));
  const ivaR = r2(br.times(rates.reducida).div(100));
  // Bienes de lujo: alícuota general + alícuota adicional.
  const ivaL = r2(bl.times(D(rates.general).plus(rates.lujo)).div(100));
  const iva = ivaG.plus(ivaR).plus(ivaL);
  const bases = bg.plus(br).plus(bl).plus(ex);
  const total = bases.plus(iva);

  const ivaRet = r2(iva.times(i.ivaRetPct).div(100));
  const sustraendo = i.applySustraendo && i.islrPct > 0 ? r2(D(rates.ut).times(rates.sustraendoFactor).times(i.islrPct).div(100)) : D(0);
  const islrRet = i.islrPct > 0 ? Decimal.max(0, r2(bases.times(i.islrPct).div(100)).minus(sustraendo)) : D(0);
  const igtf = kind === "venta" ? r2(nn(i.foreignPaid).times(rates.igtf).div(100)) : D(0);
  const payable = total.minus(ivaRet).minus(islrRet).plus(igtf);

  return { bg, br, bl, ex, ivaG, ivaR, ivaL, iva, bases, total, ivaRet, sustraendo, islrRet, igtf, payable };
}
export type DocCalc = ReturnType<typeof computeDoc>;
