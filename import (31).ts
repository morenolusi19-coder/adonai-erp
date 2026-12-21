import { readSheet } from "read-excel-file/node";

export type StatementRow = { date: string; description: string; reference: string; amount: string };

const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function parseAmount(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let s = v.trim().replace(/[^\d,.\-()]/g, "");
  if (!s) return null;
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith("-")) { neg = true; s = s.slice(0, -1); }
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  const lc = s.lastIndexOf(","), ld = s.lastIndexOf(".");
  if (lc > -1 && ld > -1) {
    const dec = lc > ld ? "," : ".", th = dec === "," ? "." : ",";
    s = s.split(th).join("").replace(dec, ".");
  } else if (lc > -1) {
    s = s.split(",").length === 2 && /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.split(",").join("");
  } else if (ld > -1) {
    s = s.split(".").length === 2 && /\.\d{1,2}$/.test(s) ? s : s.split(".").join("");
  }
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

export function parseDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v !== "string") return null;
  const s = v.trim();
  let y: number, m: number, d: number;
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/))) { d = +r[1]; m = +r[2]; y = +r[3]; if (y < 100) y += 2000; }
  else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}

function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [";", "\t", ","].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Lee un estado de cuenta CSV o XLSX: busca la fila de encabezados y las columnas por nombre. */
export async function parseStatement(file: File): Promise<{ rows: StatementRow[]; errors: string[] }> {
  const name = file.name.toLowerCase();
  const buf = Buffer.from(await file.arrayBuffer());
  let grid: unknown[][];
  if (name.endsWith(".xlsx")) grid = (await readSheet(buf)) as unknown as unknown[][];
  else if (name.endsWith(".csv") || name.endsWith(".txt")) grid = parseCsv(buf.toString("utf8").replace(/^\uFEFF/, ""));
  else return { rows: [], errors: ["Formato no admitido: use .xlsx o .csv."] };

  const h = grid.findIndex((r) => r.some((c) => norm(c).startsWith("fecha")) && r.some((c) => /monto|importe|debe|debito|cargo|haber|credito|abono/.test(norm(c))));
  if (h < 0) return { rows: [], errors: ["No se encontró la fila de encabezados (se espera Fecha y Monto, o Débito y Crédito)."] };
  const head = grid[h].map(norm);
  const find = (re: RegExp) => head.findIndex((c) => re.test(c));
  const cDate = find(/^fecha/), cDesc = find(/descripcion|concepto|detalle|movimiento/), cRef = find(/referencia|^ref|numero|^nro/);
  const cAmt = find(/^(monto|importe)/), cDeb = find(/debe|debito|cargo|retiro|egreso/), cCre = find(/haber|credito|abono|deposito|ingreso/);
  if (cAmt < 0 && (cDeb < 0 || cCre < 0)) return { rows: [], errors: ["Faltan columnas de monto: use Monto, o Débito y Crédito."] };

  const rows: StatementRow[] = [], errors: string[] = [];
  grid.slice(h + 1).forEach((r, i) => {
    const line = h + i + 2;
    if (!r.some((c) => String(c ?? "").trim())) return;
    const date = parseDate(r[cDate]);
    let amount: number | null;
    if (cAmt >= 0) amount = parseAmount(r[cAmt]);
    else { const d = parseAmount(r[cDeb]) ?? 0, c = parseAmount(r[cCre]) ?? 0; amount = c - Math.abs(d); }
    if (!date) return void errors.push(`Fila ${line}: fecha no válida.`);
    if (amount === null || amount === 0) return void errors.push(`Fila ${line}: monto vacío o cero.`);
    rows.push({ date, description: String(r[cDesc] ?? "").trim().slice(0, 200), reference: String(r[cRef] ?? "").trim().slice(0, 60), amount: amount.toFixed(2) });
  });
  return { rows, errors };
}
