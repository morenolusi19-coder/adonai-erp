# Adonai ERP

Sistema de gestión empresarial con contabilidad en tiempo real, ajustado a la normativa venezolana (IVA, retenciones de IVA e ISLR, IGTF, libros de compras y ventas).
Next.js 15 + TypeScript + Neon (Postgres) + Drizzle + Auth.js. Desplegable en Vercel.

## Módulos

| Área | Qué incluye |
|---|---|
| **Operaciones** | Compras y ventas (facturas, notas de crédito y débito) con cálculo de IVA por alícuota, retención de IVA 75 %/100 %, retención de ISLR con sustraendo e IGTF. Cada documento genera su asiento contable en la misma transacción. Clientes y proveedores con importación desde Excel. Pagos y cobros aplicados a facturas, con control de saldo. |
| **Partidas abiertas** | Auxiliar de cuentas por cobrar y pagar; pagos parciales; saldos disponibles de notas de crédito; compensación parcial o total entre nota de crédito y factura/nota de débito del mismo tercero; asiento de compensación, historial, auditoría y anulación con reverso. No genera movimiento bancario. |
| **Tesorería** | Bancos, movimientos bancarios, conciliación (importa estados de cuenta `.xlsx`/`.csv`, concilia automática y manualmente). |
| **Contabilidad** | Plan de cuentas, libro diario, mayor, balance de comprobación, estado de resultados, balance general (con comparativo), períodos, cierre del ejercicio, activos fijos con depreciación mensual en línea recta. |
| **Libros y comprobantes** | Libros de compras y ventas con la estructura de columnas del SENIAT (una fila por alícuota, tipo de transacción, notas de crédito en negativo), en pantalla, **PDF de oficio con folio** y CSV. Comprobantes de retención de IVA e ISLR en PDF con numeración de 14 dígitos (`AAAAMMSSSSSSSS`), correo del proveedor y fechas de emisión y entrega. |
| **Nómina** | Empleados, nóminas quincenales o mensuales con IVSS, paro forzoso, FAOV e ISLR del trabajador y aportes patronales (incluido INCES); recibos de pago en PDF; provisión mensual de prestaciones, vacaciones, bono vacacional y utilidades. Solo administradores y contadores. |
| **Inventario** | Artículos, entradas por compra (ligadas a la factura), salidas por venta o consumo, inventario inicial y ajustes, a costo promedio ponderado; Kardex; conciliación del auxiliar contra la cuenta de inventarios del mayor. |
| **Administración** | Usuarios con roles (administrador, contador, operador, lector), auditoría de cambios, configuración fiscal y cuentas de enlace, mantenimiento de la base de datos. |

El motor contable (`src/lib/accounting/engine.ts`) es el único punto de escritura: exige debe = haber, cuentas activas que acepten movimientos, período abierto y numeración correlativa. Los asientos no se editan: se anulan con un asiento de reverso.

## Puesta en marcha en Vercel (base Neon vacía)

1. Cree la base en Neon y copie su cadena de conexión.
2. En Vercel, importe el repositorio de GitHub y defina estas variables de entorno:
   - `DATABASE_URL`: la cadena de conexión de Neon.
   - `AUTH_SECRET`: una cadena aleatoria larga (`openssl rand -base64 32`).
   - `SETUP_TOKEN`: un código que usted invente, de 16 caracteres o más. Autoriza la pantalla de instalación; sin él, nadie puede inicializar el sistema.
3. Despliegue y abra la dirección de la aplicación. Aparece **Configuración inicial**: escriba el código de instalación, los datos de la empresa y cree al administrador con una contraseña que solo usted conozca (mínimo 10 caracteres, con letras y números).
4. Al terminar, entre con ese usuario. Puede borrar `SETUP_TOKEN` de Vercel.

**Nunca escriba contraseñas en el repositorio, en el README ni en chats.** Si alguna vez publicó una contraseña real, cámbiela desde *Usuarios y accesos*: borrarla del archivo no la quita del historial de GitHub.

## Instalar en su computadora (opcional)

```
cp .env.example .env.local     # complete DATABASE_URL y AUTH_SECRET
npm install
npm run dev                    # http://localhost:3000 → pantalla de configuración inicial
```

## Actualizar a una versión nueva

1. Reemplace los archivos del repositorio y súbalos a `main`; Vercel despliega solo.
2. Entre como administrador. Si la versión trae tablas, columnas o cuentas nuevas, el sistema muestra una pantalla de **actualización pendiente** con un botón: púlselo. Solo crea lo que falta y no toca sus datos (los demás usuarios ven un aviso hasta que se aplique).

## Pruebas

```
npm test                  # pruebas funcionales contra un Postgres en memoria (no toca Neon)
npm run check:bootstrap   # verifica que el instalador SQL coincide con el esquema (correr si cambia src/db/schema.ts)
```

Cubren el motor contable, estados financieros, cierre, compras y ventas, comprobantes y libros, pagos, compensaciones de partidas abiertas, conciliación, importaciones, instalador, actualización de una base existente, bloqueo de intentos, usuarios, auditoría, activos fijos, nómina e inventario.
**Si agrega una tabla**, añádala al esquema (`src/db/schema.ts`) **y** al instalador (`src/db/bootstrap.ts`), y a `REQUIRED_TABLES` si las instalaciones existentes deben recibirla.

## Seguridad: qué hace y qué no

- Contraseñas con bcrypt, mínimo 10 caracteres con letras y números; se rechazan claves previsibles.
- La sesión se verifica contra la base en cada petición: desactivar un usuario o cambiarle el rol surte efecto de inmediato.
- Bloqueo temporal tras 8 intentos fallidos en 15 minutos por usuario.
- Cambios de usuarios, roles, claves, configuración, asientos, documentos, cierres y depreciación quedan en **Auditoría**.
- Cabeceras de seguridad HTTP (anti-iframe, nosniff, HSTS, referrer).
- No incluye todavía: política de contenido (CSP), segundo factor de autenticación ni copias de seguridad propias (use las de Neon: *Branches/Backups*).

## Parámetros que usted ajusta (la normativa está cambiando)

- **Unidad tributaria, alícuotas de IVA, IGTF y factor del sustraendo**: *Configuración*.
- **Salario mínimo, tasas y topes de IVSS, paro forzoso, FAOV e INCES, base del FAOV, días de utilidades**: *Nómina → Parámetros de ley*. Las fuentes consultadas difieren en varios puntos (base del FAOV, tope del paro forzoso); los valores iniciales son los más habituales y deben confirmarse con su asesor laboral.
- **Numeración de comprobantes de retención**: *Configuración* (correlativo continuo o que reinicia cada mes).
- Providencia SNAT/2026/00093 (Gaceta Oficial 43.484): entra en vigencia el **19 de abril de 2027** y exige, para IVA e ISLR, comprobantes de 14 caracteres con numeración consecutiva. El sistema ya emite ese formato.

## Límites conocidos

- Nómina: no incluye liquidación de prestaciones al egreso, pago de utilidades ni vacaciones disfrutadas, ni cálculo automático del AR-I (el % de ISLR de cada trabajador se carga a mano). El pago de la nómina se registra como movimiento bancario contra «sueldos netos por pagar».
- Inventario: solo costo promedio ponderado (sin PEPS); no se registran fechas anteriores al último movimiento de un artículo, y las correcciones se hacen anulando desde el movimiento más reciente.
- Libros de compras y ventas: sin columna de exportaciones; facturación en divisas con doble expresión del monto aún no se captura en el documento.

- Cuentas en dólares: se llevan por su equivalente en bolívares; no hay diferencial cambiario ni ajuste por inflación.
- Partidas abiertas: las compensaciones se realizan entre notas de crédito y facturas/notas de débito del mismo tercero. Aún no hay anticipos no aplicados, compensación automática por antigüedad, vencimientos contractuales ni neteo entre terceros distintos.
- Activos fijos: depreciación en línea recta; falta registrar la baja o venta de un activo. Si registra un activo después de depreciar un mes, anule esa depreciación y rehágala.
- Falta el archivo TXT oficial del SENIAT y las declaraciones.

## Diagnóstico de alcance ERP y módulos pendientes

Adonai ERP ya cubre el núcleo de contabilidad, impuestos venezolanos, compras/ventas documentales, tesorería, inventario, activos y nómina. No debe considerarse todavía equivalente funcional a SAP Business One u Odoo: esos productos incluyen ciclos operativos, automatizaciones y controles que este proyecto aún no implementa.

| Prioridad | Módulo o capacidad pendiente | Alcance recomendado |
|---|---|---|
| **P1** | Ciclo comercial completo | Cotizaciones, pedidos de venta, reservas, entregas, devoluciones y facturación desde pedidos. |
| **P1** | Ciclo de compras completo | Solicitudes, órdenes de compra, recepción, devoluciones y factura de proveedor vinculada a la recepción. |
| **P1** | Tesorería avanzada | Anticipos de clientes/proveedores sin aplicar, aplicación posterior, devoluciones, pagos masivos y previsión de caja. |
| **P1** | Cuentas por cobrar/pagar avanzadas | Fechas de vencimiento, condiciones de pago, límites de crédito, estados de cuenta por tercero y reportes de antigüedad por vencimiento. |
| **P1** | Activos fijos | Bajas, ventas, retiros, ganancia/pérdida por disposición y trazabilidad del activo. |
| **P2** | Inventario avanzado | Múltiples almacenes, transferencias, conteos físicos, lotes, series, vencimientos, PEPS y reglas de reabastecimiento. |
| **P2** | Multimoneda | Moneda original en documentos, tasas históricas, diferencias cambiarias realizadas/no realizadas y revaluación de saldos. |
| **P2** | Presupuestos y costos | Presupuestos por cuenta/centro de costo, ejecución presupuestaria y análisis de desviaciones. |
| **P2** | Nómina avanzada | Vacaciones disfrutadas, liquidación al egreso, utilidades pagadas, anticipos y préstamos a empleados. |
| **P2** | Cumplimiento fiscal | Archivos TXT oficiales del SENIAT, validaciones de estructura y preparación de declaraciones. |
| **P3** | Producción y servicios | Listas de materiales, órdenes de producción, consumo, costos de fabricación, mantenimiento y órdenes de servicio. |
| **P3** | CRM y proyectos | Oportunidades, seguimiento comercial, contratos, proyectos, tareas y rentabilidad por proyecto. |
| **P3** | Plataforma y controles | Segundo factor, política CSP, copias de seguridad/restauración verificadas y permisos configurables por acción. |

La prioridad recomendada es cerrar primero los ciclos de venta, compra, cartera y tesorería antes de incorporar producción, CRM o automatizaciones complejas. Esto permite que cada documento operativo tenga su efecto correcto en inventario, cuentas auxiliares, bancos y contabilidad.

## Para validar con su contador

Valor vigente de la UT, alícuotas de IVA, porcentaje de IGTF, factor del sustraendo, numeración y formato de los comprobantes de retención, columnas de los libros legales y el plan de cuentas base. Son valores iniciales en *Configuración* y en `src/lib/accounting/chart.ts`.

## Cambios de esta versión

- Nuevo módulo **Partidas abiertas** en el menú Operaciones.
- Aplicación parcial o total de notas de crédito de clientes y proveedores contra facturas/notas de débito del mismo tercero.
- Cada compensación crea un asiento equilibrado en CxC o CxP y queda en un historial auditable.
- Anulación de compensaciones mediante asiento de reverso; los saldos se restauran sin borrar el historial.
- La anulación de facturas/documentos queda bloqueada mientras existan pagos o compensaciones activas asociados.
- La actualización de base de datos crea la nueva tabla `open_item_compensations` sin modificar los registros anteriores.

## Pendiente de desarrollar

Cotizaciones, pedidos y entregas; órdenes y recepciones de compra; anticipos no aplicados; fechas de vencimiento y antigüedad de cartera; baja de activos; multimoneda con diferencias cambiarias; almacenes múltiples y lotes/series; liquidación de prestaciones y utilidades; presupuestos; TXT del SENIAT y declaraciones.
