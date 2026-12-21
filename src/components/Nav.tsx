"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  ["/dashboard", "Panel"],
  ["/compras", "Compras"],
  ["/ventas", "Ventas"],
  ["/terceros", "Clientes y proveedores"],
  ["/pagos", "Pagos y cobros"],
  ["/bancos", "Bancos"],
  ["/diario", "Libro diario"],
  ["/diario/nuevo", "Nuevo asiento"],
  ["/mayor", "Libro mayor"],
  ["/balance", "Balance de comprobación"],
  ["/estados/resultados", "Estado de resultados"],
  ["/estados/balance", "Balance general"],
  ["/cierre", "Cierre del ejercicio"],
  ["/plan-de-cuentas", "Plan de cuentas"],
  ["/periodos", "Períodos contables"],
  ["/configuracion", "Configuración"],
  ["/usuarios", "Usuarios y accesos"],
] as const;

export default function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Principal">
      {ITEMS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={path === href || (href !== "/diario" && path.startsWith(href + "/")) ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
