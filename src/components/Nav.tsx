"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const GROUPS = [
  { title: "GENERAL", items: [["/dashboard", "Panel principal"]] },
  { title: "OPERACIONES", items: [["/compras", "Compras"], ["/ventas", "Ventas"], ["/terceros", "Clientes y proveedores"], ["/pagos", "Pagos y cobros"], ["/partidas-abiertas", "Partidas abiertas"]] },
  { title: "NÓMINA", items: [["/nomina", "Nóminas"], ["/nomina/nueva", "Nueva nómina"], ["/nomina/empleados", "Empleados"], ["/nomina/provisiones", "Provisiones laborales"], ["/nomina/parametros", "Parámetros de ley"]] },
  { title: "INVENTARIO", items: [["/inventario", "Artículos y existencias"], ["/inventario/movimiento", "Registrar movimiento"], ["/inventario/kardex", "Kardex"]] },
  { title: "TESORERÍA", items: [["/bancos", "Bancos"], ["/bancos/movimiento", "Movimientos bancarios"]] },
  { title: "CONTABILIDAD", items: [["/diario", "Libro diario"], ["/diario/nuevo", "Nuevo asiento"], ["/mayor", "Libro mayor"], ["/balance", "Balance de comprobación"], ["/estados/resultados", "Estado de resultados"], ["/estados/balance", "Balance general"], ["/activos", "Activos fijos"], ["/activos/depreciacion", "Depreciación"], ["/plan-de-cuentas", "Plan de cuentas"], ["/periodos", "Períodos contables"], ["/cierre", "Cierre del ejercicio"]] },
  { title: "ADMINISTRACIÓN", items: [["/configuracion", "Configuración"], ["/usuarios", "Usuarios y accesos"], ["/auditoria", "Auditoría"], ["/mantenimiento", "Mantenimiento"]] },
] as const;

const ONLY: Record<string, string[]> = {
  "/auditoria": ["admin", "contador"], "/mantenimiento": ["admin"],
  // La nómina contiene sueldos: solo administradores y contadores.
  "/nomina": ["admin", "contador"], "/nomina/nueva": ["admin", "contador"], "/nomina/empleados": ["admin", "contador"], "/nomina/provisiones": ["admin", "contador"], "/nomina/parametros": ["admin", "contador"],
};

export default function Nav({ role }: { role: string }) {
  const path = usePathname();
  const all = GROUPS.flatMap((g) => g.items.map(([href]) => href as string));
  // Se resalta solo la opción más específica que coincide con la dirección actual.
  const current = all.filter((h) => path === h || path.startsWith(h + "/")).sort((a, b) => b.length - a.length)[0];
  const allowed = (href: string) => !ONLY[href] || ONLY[href].includes(role);
  return (
    <nav className="app-nav" aria-label="Navegación principal">
      {GROUPS.map((group) => {
        const items = group.items.filter(([href]) => allowed(href));
        if (items.length === 0) return null;
        const active = items.some(([href]) => href === current);
        return <details className="nav-group" key={group.title} open={active || group.title === "GENERAL"}>
          <summary>{group.title}<span aria-hidden="true">⌄</span></summary>
          <div className="nav-group-items">
            {items.map(([href, label]) => <Link key={href} href={href} aria-current={href === current ? "page" : undefined}>{label}</Link>)}
          </div>
        </details>;
      })}
    </nav>
  );
}
