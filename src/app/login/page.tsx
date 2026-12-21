import { login } from "@/actions/auth";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="login">
      <section className="login-card">
        <div className="login-brand">
          <div className="brand-mark" aria-hidden="true">A</div>
          <div className="brand-name">ADONAI</div>
          <div className="brand-subtitle">INDUSTRIAL GROUP</div>
          <div className="brand-rule" />
          <p>Sistema de Gestión Empresarial</p>
        </div>
        <form action={login}>
          <h1>Iniciar sesión</h1>
          <p className="login-hint">Ingrese sus credenciales autorizadas.</p>
          {error && <p className="msg err" role="alert">Usuario o contraseña incorrectos.</p>}
          <label>Usuario<input name="username" type="text" autoComplete="username" required autoFocus /></label>
          <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="primary login-submit" type="submit">INGRESAR</button>
        </form>
        <div className="login-foot">Acceso exclusivo para personal autorizado</div>
      </section>
    </main>
  );
}
