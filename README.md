# Adonai ERP — fases 1 a 5

Next.js 15 + TypeScript + Neon (Postgres) + Drizzle + Auth.js, listo para Vercel.

**Incluye**
- Fase 1 (base): login por nombre de usuario y contraseña bcrypt, administración de usuarios, empresa, roles (admin, contador, operador, lector), parámetros fiscales (UT, IVA, IGTF, sustraendo), tasa de cambio, auditoría.
- Fase 2 (contabilidad núcleo): plan de cuentas, libro diario, libro mayor, balance de comprobación, cierre de períodos y panel que se refresca solo cada 5 s.
- Motor de asientos (`src/lib/accounting/engine.ts`): único punto de escritura contable. Exige debe = haber, cuentas activas y de movimiento, período abierto y numeración correlativa. Los asientos no se editan: se anulan con reverso.

## Fase 3: compras, ventas y libros legales
- **Clientes y proveedores** (`/terceros`): RIF validado, tipo de persona y retenciones por defecto.
- **Compras y ventas** (`/compras`, `/ventas`): facturas, notas de crédito y de débito. Al registrar, en una sola transacción se guardan el documento, el cálculo fiscal y el asiento contable (origen `CP` o `CV`). Un duplicado, un período cerrado o un asiento descuadrado cancelan todo.
- **Cálculo fiscal** (`src/lib/tax/calc.ts`): IVA por alícuota general, reducida y de lujo (general + adicional), retención de IVA (75 % o 100 %, solo contribuyentes especiales), retención de ISLR con sustraendo y IGTF sobre cobros en divisas. El mismo código calcula la vista previa del formulario y el valor guardado.
- **Comprobantes de retención** con correlativo propio (IVA: `AAAAMM` + 8 dígitos; ISLR: `ISLR-AAAA-######`).
- **Libros de compras y ventas** por mes, con totales (las notas de crédito restan, los anulados no suman) y descarga en CSV para Excel.
- **Cuentas de enlace** (Configuración): qué cuenta usa cada módulo para CxP, CxC, IVA, retenciones e IGTF.
- Anular un documento genera el asiento de reverso con fecha de hoy.

Aún no incluye el formato oficial de archivo TXT del SENIAT.

## Fase 4: tesorería y utilidades
- **Bancos** (`/bancos`): cada cuenta bancaria se lleva en su propia cuenta contable de activo. Movimientos sin factura (comisiones, intereses, traspasos) en `/bancos/movimiento`.
- **Pagos y cobros** (`/pagos`): se aplican a una o varias facturas, con control de saldo por documento y bloqueo contra sobre-aplicación. Cada uno genera su asiento (origen `TES`). Si se paga en divisas se registra el IGTF como gasto. Al anular, el asiento se revierte y las facturas vuelven a quedar pendientes. Incluye la lista de saldos pendientes con días de antigüedad.
- **Conciliación bancaria** (`/bancos/[id]/conciliacion`): importa el estado de cuenta en `.xlsx` o `.csv` (detecta columnas Fecha, Monto o Débito/Crédito, Referencia, Descripción; acepta formatos 1.234,56 y 1,234.56), concilia automáticamente por monto exacto y fecha cercana (hasta 5 días), permite conciliar a mano y deshacer. Reimportar el mismo archivo no duplica movimientos.
- **Comprobantes de retención en PDF** (IVA e ISLR) desde el libro de compras. Usan solo fuentes estándar, sin archivos extra en el servidor.
- **Importación de clientes y proveedores desde Excel** (`/terceros/importar`): columnas RIF, Nombre y Dirección; si el RIF existe se actualiza.

Limitaciones conocidas: las cuentas en dólares se llevan por su equivalente en bolívares y no hay cálculo de diferencial cambiario; las notas de crédito no se aplican contra facturas (solo ajustan el libro y la contabilidad); no hay vencimientos ni condiciones de pago.

## Fase 5: estados financieros y cierre del ejercicio
- **Estado de resultados** (`/estados/resultados`): ingresos, costos, utilidad bruta, gastos y utilidad neta por rango de fechas, con subtotales por grupo de cuentas y comparativo contra el año anterior.
- **Balance general** (`/estados/balance`): activo, pasivo y patrimonio a una fecha, con comparativo y verificación de que activo = pasivo + patrimonio. El resultado de ejercicios sin cerrar aparece dentro del patrimonio.
- Ambos se pueden imprimir o guardar como PDF desde el navegador y descargar en CSV para Excel.
- **Cierre del ejercicio** (`/cierre`): un asiento del 31 de diciembre deja en cero ingresos, costos y gastos del año y traslada la utilidad o pérdida a la cuenta de enlace «Resultados acumulados»; luego cierra los 12 períodos. Se cierran los años en orden y solo un administrador puede reabrir (el reabrir anula el asiento de cierre y deja abierto solo diciembre).
- Los asientos de cierre se excluyen del estado de resultados y del panel, para que el año cerrado siga mostrando su resultado.

## Pruebas
El motor contable, los reportes, el cierre, las compras y ventas, los pagos, la conciliación y las importaciones se probaron contra un Postgres en memoria (PGlite): 60 comprobaciones, todas correctas. Esas pruebas no están incluidas en este paquete.

## Puesta en marcha

1. **Cree una branch en Neon** (recomendado) para no mezclar con las tablas de Streamlit. Las tablas nuevas no chocan con las viejas, pero así puede probar sin riesgo.
2. `cp .env.example .env.local` y complete `DATABASE_URL`, `AUTH_SECRET` (`openssl rand -base64 32`) y los datos `SEED_*`. El usuario administrador inicial se define con `SEED_ADMIN_USERNAME` (por ejemplo `Lgonzalez`) y una contraseña segura en `SEED_ADMIN_PASSWORD`; no use una clave publicada en un chat ni la suba a GitHub.
3. `npm install`
4. Esta entrega está preparada para una base Neon completamente nueva. Configure en `.env.local` la URL de conexión de esa base, `AUTH_SECRET` y los valores `SEED_*`. Para el primer acceso use temporalmente `SEED_ADMIN_USERNAME="Lgonzalez"` y `SEED_ADMIN_PASSWORD="Adonai2026!"`. Esta clave es solo de arranque: cámbiela inmediatamente después de iniciar sesión desde **Usuarios y accesos**. No la coloque en GitHub ni la deje como clave permanente.
5. Ejecute `npm run db:setup`. Este comando crea todas las tablas y tipos del esquema con Drizzle y, al terminar, registra la empresa, el usuario administrador, los parámetros fiscales, los períodos y el plan de cuentas inicial. Debe ejecutarse desde su PC, dentro de la carpeta del proyecto y apuntando a la base Neon correcta. Úselo una sola vez sobre la base vacía; no repita el seed sobre una instalación ya inicializada.
6. `npm run dev` → http://localhost:3000

## Vercel

1. Suba el proyecto a GitHub e impórtelo en Vercel.
2. Variables de entorno: `DATABASE_URL` y `AUTH_SECRET`.
3. Antes de iniciar sesión, ejecute `npm run db:setup` desde su PC con `.env.local` apuntando a esa misma base Neon. Vercel no crea automáticamente las tablas ni el primer usuario. Después despliegue o redepliegue la aplicación.

## Cómo se atan los módulos a contabilidad (fase 3 en adelante)

Cada documento (factura de compra, de venta, pago, nómina) debe guardarse y contabilizarse en la misma transacción:

```ts
await db.transaction(async (tx) => {
  const [doc] = await tx.insert(purchases).values({ ... }).returning();
  await postEntry(tx, { companyId, userId, date, source: "CP", sourceRef: doc.number, concept, lines });
});
```
Si el asiento falla (no cuadra, período cerrado), el documento tampoco se guarda.

## Pendiente (fases siguientes)
Inventario, activos fijos con depreciación, nómina, cotizaciones en PDF, TXT del SENIAT y migración de datos desde Streamlit.

## Para validar con su contador
Valor vigente de la UT, alícuotas de IVA, porcentaje del IGTF, factor del sustraendo, formato de numeración de los comprobantes de retención, columnas del libro legal y las cuentas del plan base. Están en Configuración y en `src/lib/accounting/chart.ts` y son solo valores iniciales.

## Seguridad
- Cambie la clave inicial después del primer ingreso y no use `admin123` ni claves antiguas.
- Cada acción de servidor valida sesión, empresa y rol; no confíe solo en ocultar botones.
