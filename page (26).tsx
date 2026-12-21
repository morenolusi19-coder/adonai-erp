import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts } from "@/db/schema";
import EntryForm from "@/components/EntryForm";
import { today } from "@/lib/money";
import { requireUser, WRITERS } from "@/lib/session";

export default async function NuevoAsiento() {
  const u = await requireUser();
  if (!WRITERS.includes(u.role)) redirect("/diario");
  const list = await db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts)
    .where(and(eq(accounts.companyId, u.companyId), eq(accounts.postable, true), eq(accounts.active, true))).orderBy(asc(accounts.code));
  return (
    <>
      <h1>Nuevo asiento</h1>
      <p className="lead">El asiento solo se puede contabilizar cuando el debe y el haber son iguales. Una vez contabilizado no se edita: se anula con un reverso.</p>
      <EntryForm accounts={list} defaultDate={today()} />
    </>
  );
}
