import Decimal from "decimal.js";

export const D = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0);

const nf = new Intl.NumberFormat("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmt = (v: Decimal.Value | null | undefined) => nf.format(D(v).toNumber());
export const fmtOrDash = (v: Decimal.Value | null | undefined) => (D(v).isZero() ? "" : fmt(v));

export const today = () => new Date().toISOString().slice(0, 10);
export const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
