import Link from "next/link";
import { importParties } from "@/actions/import";
import Notice from "@/components/Notice";
import { requireUser } from "@/lib/session";

export default async function Importar({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  return (
    <>
      <h1>Importar clientes o proveedores</h1>
      <p className="lead"><Link href="/terceros">← Clientes y proveedores</Link> · Suba un Excel (.xlsx) con las columnas <strong>RIF</strong>, <strong>Nombre</strong> y, si desea, <strong>Dirección</strong> y <strong>Correo</strong>. Si un RIF ya existe se actualiza; si ya estaba con otra categoría pasa a «ambos».</p>
      <Notice error={sp.error} ok={sp.ok} />
      {u.role === "lector" ? <p className="msg err">Su rol no permite importar.</p> : (
        <form action={importParties} className="panel" style={{ display: "grid", gap: "1rem", maxWidth: 520 }} encType="multipart/form-data">
          <label>Categoría de los registros<select name="category" defaultValue="proveedor"><option value="proveedor">Proveedores</option><option value="cliente">Clientes</option><option value="ambos">Ambos</option></select></label>
          <label>Archivo<input type="file" name="file" accept=".xlsx" required /></label>
          <div><button className="primary" type="submit">Importar</button></div>
          <small>Después de importar, revise las retenciones de cada tercero: el Excel no las trae y quedan en 0.</small>
        </form>
      )}
    </>
  );
}
