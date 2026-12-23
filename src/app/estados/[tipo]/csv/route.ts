import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { today } from "@/lib/money";
import { balanceStatement, resultsStatement, statementCsv } from "@/lib/accounting/statements";

export const dynamic = "force-dynamic";
const isDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function GET(req: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { tipo } = await params;
  const q = new URL(req.url).searchParams, compare = q.get("comparar") !== "0";
  let stmt;
  if (tipo === "resultados") stmt = await resultsStatement(u.companyId, isDate(q.get("desde")) ?? `${today().slice(0, 4)}-01-01`, isDate(q.get("hasta")) ?? today(), compare);
  else if (tipo === "balance") stmt = await balanceStatement(u.companyId, isDate(q.get("al")) ?? today(), compare);
  else return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return new NextResponse(statementCsv(stmt), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${tipo === "balance" ? "balance-general" : "estado-de-resultados"}.csv"`,
  } });
}
