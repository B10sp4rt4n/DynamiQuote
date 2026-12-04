# Suscripciones: salida operativa y previo por periodo

Actualización: 3 de diciembre de 2026. Complementa el historial del piloto en
`recurring-services-monthly-annual-pilot.md`.

El módulo administra acuerdos, revisiones, periodos y vínculos con facturas
existentes. Conserva la venta original. No crea oportunidades por mensualidad.
La preparación fiscal, el timbrado recurrente y el envío de correo siguen fuera
de esta entrega.

## Rol de ejecución

Aplicar manualmente, primero sobre una copia de producción, las migraciones:

1. `20261116_recurring_services_r1.sql`.
2. `20261129_recurring_invoice_links.sql`.
3. `20261203_recurring_runtime_role.sql`.

La tercera crea un rol NOLOGIN sin superusuario, BYPASSRLS, herencia, creación
de roles o bases. Puede leer los catálogos usados por el módulo y escribir sus
acuerdos, contadores e historial. Las tablas históricas conservan INSERT sin
UPDATE/DELETE. Los permisos por columna de UPDATE en los catálogos se necesitan
para los bloqueos FOR SHARE, sin permiso de modificar rol, capacidad o contacto.

En producción, configurar `COTIZA_RECURRING_RUNTIME_ROLE=cotiza_recurring_runtime`.
Cada operación usa SET LOCAL ROLE dentro de su transacción y rechaza conexiones
con superusuario, BYPASSRLS o row_security apagado. Al terminar, el rol no queda
en la conexión compartida. Una conexión de staging que ya use un rol restringido
puede conservarlo sin esta variable.

Se mantienen las puertas independientes: tenant exacto de SynAppsSys, capacidad
`recurring_services_pilot`, sesión Clerk, rol owner/admin/superadmin y lista
nominada `COTIZA_RECURRING_OPERATOR_IDS`. Habilitar con
`COTIZA_RECURRING_ENABLED=true` y origen canónico
`COTIZA_RECURRING_APP_ORIGIN=https://dynami-quote.vercel.app`.

El apagado no destructivo es retirar la bandera o desactivar la capacidad;
conserva acuerdos, periodos y trazabilidad. Las migraciones no se ejecutan en build.

## Previo de factura

Facturación por periodo permite seleccionar una cobertura registrada y proponer
IVA 16% o 0% para revisión. GET `/api/recurring-services/:id/preview` devuelve un
PDF privado sin caché. Comprueba el actor y la empresa y lee la revisión guardada
del periodo, no los precios futuros del acuerdo.

El documento muestra partidas, importes, cobertura y destinatario. Los datos
fiscales y claves SAT ausentes quedan pendientes; no se inventan folios, UUID,
sellos, método de pago ni comprobación de cobro. Indica «PREVIO / POR VALIDAR»,
«Sin timbrar y sin enviar». La tasa elegida es una propuesta explícita para el
previo, no clasificación fiscal persistida ni autorización para facturar.

Consultar el PDF no crea prefacturas fiscales, vínculos, eventos o periodos y
no llama a Digestor, SAT o un servicio de correo. El operador debe revisar el
documento antes de un futuro proceso de emisión o envío.

## Validación

La integración con main conserva las mejoras recientes de Cuentas, propuestas
independientes y PO opcional. La suite comprueba acceso, aislamiento, bloqueo de
conexiones privilegiadas, transacciones, continuidad comercial, calendario,
facturas históricas, PDF y ausencia de escrituras al consultar el previo.
Los casos concurrentes requieren PostgreSQL real y se ejecutan en el trabajo
`postgres-concurrency`; PGlite los omite expresamente.

Las condiciones de los acuerdos reales y sus autorizaciones permanecen en su
expediente privado; no se incluyen en este repositorio público.
