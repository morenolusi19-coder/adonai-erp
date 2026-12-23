import { redirect } from "next/navigation";
import { isDatabaseInitialized } from "@/db/bootstrap";
import { setupApplication } from "@/actions/setup";

export const dynamic = "force-dynamic";

export default async function InstallationPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isDatabaseInitialized()) redirect("/login");
  const { error } = await searchParams;
  const tokenConfigured = (process.env.SETUP_TOKEN ?? "").length >= 16;
  return (
    <main className="setup-page">
      <section className="setup-card">
        <img className="setup-logo" src="/adonai-logo-completo.png" alt="ADONAI Industrial Group" />
        <div className="setup-kicker">CONFIGURACIÓN INICIAL</div>
        <h1>Bienvenido a Adonai ERP</h1>
        <p className="setup-intro">Completa los datos de tu empresa y crea la cuenta administradora. Esta pantalla estará disponible únicamente durante la primera configuración.</p>
        {error && <p className="msg err" role="alert">{error}</p>}
        {!tokenConfigured && <p className="msg err" role="alert">El instalador está desactivado. En Vercel, defina la variable <strong>SETUP_TOKEN</strong> (mínimo 16 caracteres, inventada por usted), redespliegue y vuelva a abrir esta página.</p>}
        <form action={setupApplication} className="setup-form">
          <h2>Autorización</h2>
          <label>Código de instalación <span className="muted">(el valor de SETUP_TOKEN)</span><input name="setupToken" type="password" required autoComplete="off" /></label>
          <h2>Datos de la empresa</h2>
          <label>Razón social<input name="companyName" defaultValue="ADONAI INDUSTRIAL GROUP" required minLength={2} /></label>
          <label>RIF<input name="rif" placeholder="Ej. J-12345678-9" required minLength={5} /></label>
          <h2>Administrador principal</h2>
          <label>Nombre y apellido<input name="adminName" placeholder="Nombre del administrador" required minLength={2} /></label>
          <label>Usuario de acceso<input name="username" required minLength={3} autoComplete="username" placeholder="Ej. admin" /></label>
          <label>Correo electrónico <span className="muted">(opcional)</span><input name="email" type="email" autoComplete="email" /></label>
          <div className="setup-two">
            <label>Contraseña inicial<input name="password" type="password" required minLength={10} autoComplete="new-password" /></label>
            <label>Confirmar contraseña<input name="confirmPassword" type="password" required minLength={10} autoComplete="new-password" /></label>
          </div>
          <p className="setup-security">La contraseña debe tener al menos 10 caracteres. Se guardará cifrada; no se almacena en texto plano.</p>
          <button className="primary setup-submit" type="submit" disabled={!tokenConfigured}>INICIALIZAR ADONAI ERP</button>
        </form>
        <footer>ADONAI INDUSTRIAL GROUP · Sistema de Gestión Empresarial</footer>
      </section>
    </main>
  );
}
