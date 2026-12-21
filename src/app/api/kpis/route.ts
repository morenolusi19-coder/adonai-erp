import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dashboardKpis } from "@/lib/accounting/reports";
import { today } from "@/lib/money";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await auth();
  if (!s?.user?.companyId) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return NextResponse.json(await dashboardKpis(s.user.companyId, today()));
}
