import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { thirdParties } from "@/db/schema";
import { createParty } from "@/actions/parties";
import Notice from "@/components/Notice";
import { requireUser } from "@/lib/session";

export default async function Terceros({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const list = await db.select().from(thirdParties).where(eq(thirdParties.companyId, u.companyId)).orderBy(asc(thirdParties.name)).limit(500);
  const canWrite = u.role !== "lector";
  return (
    <>
      <h1>Clientes y proveedores</h1>
      <p className="lead">Las retenciones indicadas aquí se proponen automáticamente al registrar compras y ventas; se pueden ajustar en cada documento.</p>
      <Notice error={sp.error} ok={sp.ok} />
      {canWrite && <p><Link className="btn" href="/terceros/importar" style={{ background: "var(--cover)" }}>Importar desde Excel</Link></p>}
      {canWrite && (
        <form action={createParty} className="panel" style={{ display: "grid", gap: "1rem", marginBottom: "1.5rem" }}>
          <div className="grid2">
            <label>RIF<input name="rif" placeholder="J-123456789" required /></label>
            <label>Razón social o nombre<input name="name" required /></label>
            <label>Categoría<select name="category" defaultValue="proveedor"><option value="proveedor">Proveedor</option><option value="cliente">Cliente</option><option value="ambos">Ambos</option></select></label>
            <label>Tipo de persona<select name="personType" defaultValue="Jurídica Domiciliada">
              {["Jurídica Domiciliada", "Natural Residente", "Jurídica No Domiciliada", "Natural No Residente", "Gubernamental"].map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Contribuyente<select name="taxpayerType" defaultValue="Ordinario">{["Especial", "Ordinario", "Formal", "Exento"].map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Retención de IVA<select name="retIvaPct" defaultValue="0"><option value="0">Sin retención</option><option value="75">75%</option><option value="100">100%</option></select></label>
            <label>Retención de ISLR (%)<input className="n" name="retIslrPct" defaultValue="0" inputMode="decimal" /></label>
          </div>
          <label>Dirección fiscal<input name="address" /></label>
          <label>Correo electrónico <span className="muted">(se imprime en los comprobantes de retención)</span><input name="email" type="email" maxLength={120} /></label>
          <div><button className="primary" type="submit">Guardar</button></div>
        </form>
      )}
      <div className="scroll"><table>
        <thead><tr><th>RIF</th><th>Nombre</th><th>Categoría</th><th>Persona</th><th>Contribuyente</th><th className="n">Ret. IVA</th><th className="n">Ret. ISLR</th></tr></thead>
        <tbody>
          {list.length === 0 && <tr><td colSpan={7}>Aún no hay terceros. Registre el primero arriba.</td></tr>}
          {list.map((p) => (
            <tr key={p.id}><td className="mono">{p.rif}</td><td>{p.name}</td><td>{p.category}</td><td>{p.personType}</td><td>{p.taxpayerType}</td>
              <td className="n">{p.retIvaPct}%</td><td className="n">{Number(p.retIslrPct)}%</td></tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
