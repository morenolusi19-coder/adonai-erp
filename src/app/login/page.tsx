import { login } from "@/actions/auth";
import { isDatabaseInitialized } from "@/db/bootstrap";
import { redirect } from "next/navigation";
import PasswordInput from "@/components/PasswordInput";

// Esta página consulta Neon y depende de la sesión/cookies de NextAuth.
// Evita que Next.js intente prerenderizarla estáticamente.
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!(await isDatabaseInitialized())) redirect("/instalacion");
  const { error } = await searchParams;
  return (
    <main className="login">
      <section className="login-card">
        <div className="login-brand">
          <img className="login-logo" src="/adonai-logo-completo.png" alt="ADONAI Industrial Group" />
          <p>Sistema de Gestión Empresarial</p>
        </div>
        <form action={login}>
          <h1>Iniciar sesión</h1>
          <p className="login-hint">Ingrese sus credenciales autorizadas.</p>
          {error && <p className="msg err" role="alert">Usuario o contraseña incorrectos.</p>}
          <label>Usuario<input name="username" type="text" autoComplete="username" required autoFocus /></label>
          <label>Contraseña<PasswordInput name="password" /></label>
          <button className="primary login-submit" type="submit">INGRESAR</button>
        </form>
        <div className="login-foot">Acceso exclusivo para personal autorizado</div>
      </section>
    </main>
  );
}
