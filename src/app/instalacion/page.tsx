import { redirect } from "next/navigation";
import { isDatabaseInitialized } from "@/db/bootstrap";
import { setupApplication } from "@/actions/setup";

export const dynamic = "force-dynamic";

export default async function InstallationPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isDatabaseInitialized()) redirect("/login");
  const { error } = await searchParams;
  return (
    <main className="setup-page">
      <section className="setup-card">
        <img className="setup-logo" src="/adonai-logo-completo.png" alt="ADONAI Industrial Group" />
        <div className="setup-kicker">CONFIGURACIÓN INICIAL</div>
        <h1>Bienvenido a Adonai ERP</h1>
        <p className="setup-intro">Completa los datos de tu empresa y crea la cuenta administradora. Esta pantalla estará disponible únicamente durante la primera configuración.</p>
        {error && <p className="msg err" role="alert">{error}</p>}
        <form action={setupApplication} className="setup-form">
          <h2>Datos de la empresa</h2>
          <label>Razón social<input name="companyName" defaultValue="ADONAI INDUSTRIAL GROUP" required minLength={2} /></label>
          <label>RIF<input name="rif" placeholder="Ej. J-12345678-9" required minLength={5} /></label>
          <h2>Administrador principal</h2>
          <label>Nombre y apellido<input name="adminName" placeholder="Nombre del administrador" required minLength={2} /></label>
          <label>Usuario de acceso<input name="username" defaultValue="Lgonzalez" required minLength={3} autoComplete="username" /></label>
          <label>Correo electrónico <span className="muted">(opcional)</span><input name="email" type="email" autoComplete="email" /></label>
          <div className="setup-two">
            <label>Contraseña inicial<input name="password" type="password" required minLength={10} autoComplete="new-password" /></label>
            <label>Confirmar contraseña<input name="confirmPassword" type="password" required minLength={10} autoComplete="new-password" /></label>
          </div>
          <p className="setup-security">La contraseña debe tener al menos 10 caracteres. Se guardará cifrada; no se almacena en texto plano.</p>
          <button className="primary setup-submit" type="submit">INICIALIZAR ADONAI ERP</button>
        </form>
        <footer>ADONAI INDUSTRIAL GROUP · Sistema de Gestión Empresarial</footer>
      </section>
    </main>
  );
}
