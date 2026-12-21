import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { logout } from "@/actions/auth";
import Nav from "@/components/Nav";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [co] = await db.select({ name: companies.name, rif: companies.rif }).from(companies).where(eq(companies.id, user.companyId));
  return (
    <div className="shell">
      <aside>
        <div className="brand"><div className="brand-lockup"><span className="brand-mark brand-mark-small">A</span><span>ADONAI<small>INDUSTRIAL GROUP</small></span></div><div className="brand-company">{co?.name}<small>{co?.rif}</small></div></div>
        <Nav />
        <div className="who">
          <strong>{user.name}</strong>
          {user.role}
          <form action={logout}><button type="submit">Cerrar sesión</button></form>
        </div>
      </aside>
      <main>{children}</main>
    </div>
  );
}
