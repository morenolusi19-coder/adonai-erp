import { login } from "@/actions/auth";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="login">
      <form action={login}>
        <h1>Adonai ERP</h1>
        {error && <p className="msg err" role="alert">Correo o contraseña incorrectos.</p>}
        <label>Correo<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="primary" type="submit">Entrar</button>
      </form>
    </div>
  );
}
