import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { dashboardKpis } from "@/lib/accounting/reports";
import { today } from "@/lib/money";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return NextResponse.json(await dashboardKpis(u.companyId, today()));
}
