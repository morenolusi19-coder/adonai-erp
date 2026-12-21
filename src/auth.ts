import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { memberships, users } from "@/db/schema";

const creds = z.object({ username: z.string().trim().min(1).max(80), password: z.string().min(1) });

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 8 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: { username: { label: "Usuario", type: "text" }, password: { label: "Contraseña", type: "password" } },
      async authorize(raw) {
        const p = creds.safeParse(raw);
        if (!p.success) return null;
        const [user] = await db.select().from(users).where(eq(users.username, p.data.username));
        if (!user || !user.active) return null;
        if (!(await bcrypt.compare(p.data.password, user.passwordHash))) return null;
        const [m] = await db.select().from(memberships).where(eq(memberships.userId, user.id)).limit(1);
        if (!m) return null;
        return { id: user.id, name: user.name, email: user.email, companyId: m.companyId, role: m.role };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) { token.uid = user.id; token.companyId = user.companyId; token.role = user.role; }
      return token;
    },
    session({ session, token }) {
      const t = token as { uid?: string; companyId?: string; role?: "admin" | "contador" | "operador" | "lector" };
      session.user.id = t.uid ?? "";
      session.user.companyId = t.companyId ?? "";
      session.user.role = t.role ?? "lector";
      return session;
    },
  },
});
