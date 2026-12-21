"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const GROUPS = [
  { title: "GENERAL", items: [["/dashboard", "Panel principal"]] },
  { title: "OPERACIONES", items: [["/compras", "Compras"], ["/ventas", "Ventas"], ["/terceros", "Clientes y proveedores"], ["/pagos", "Pagos y cobros"]] },
  { title: "TESORERÍA", items: [["/bancos", "Bancos"], ["/bancos/movimiento", "Movimientos bancarios"]] },
  { title: "CONTABILIDAD", items: [["/diario", "Libro diario"], ["/diario/nuevo", "Nuevo asiento"], ["/mayor", "Libro mayor"], ["/balance", "Balance de comprobación"], ["/estados/resultados", "Estado de resultados"], ["/estados/balance", "Balance general"], ["/plan-de-cuentas", "Plan de cuentas"], ["/periodos", "Períodos contables"], ["/cierre", "Cierre del ejercicio"]] },
  { title: "ADMINISTRACIÓN", items: [["/configuracion", "Configuración"], ["/usuarios", "Usuarios y accesos"]] },
] as const;

export default function Nav() {
  const path = usePathname();
  return (
    <nav className="app-nav" aria-label="Navegación principal">
      {GROUPS.map((group) => {
        const active = group.items.some(([href]) => path === href || path.startsWith(href + "/"));
        return <details className="nav-group" key={group.title} open={active || group.title === "GENERAL"}>
          <summary>{group.title}<span aria-hidden="true">⌄</span></summary>
          <div className="nav-group-items">
            {group.items.map(([href, label]) => <Link key={href} href={href} aria-current={path === href || (href !== "/diario" && path.startsWith(href + "/")) ? "page" : undefined}>{label}</Link>)}
          </div>
        </details>;
      })}
    </nav>
  );
}
