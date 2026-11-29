# Suscripciones CDC: piloto mensual y anual

Actualización del 29 de noviembre de 2026. Integración para revisión; piloto apagado.

## Alcance

El piloto incorpora acuerdos versionados, calendario y avisos recuperados de #113,
#114 y #116. La integración conserva la navegación actual de CDC Suite: portal,
Fiscal, Inteligencia, Administración y Compras mantienen sus condiciones de acceso.
Suscripciones vive en Comercial, en /servicios-recurrentes, sólo si el servidor
habilita sus puertas de tenant, operador y capacidad.

| Modalidad | Contrato | Frecuencia | Resultado |
| --- | --- | --- | --- |
| Mensual renovable | Mes a mes | Mensual | Periodos completos dentro de la vigencia |
| Anual con pago único | Plazo fijo de doce meses | Anual | Un periodo; sin renovación implícita |

El servidor rechaza anual facturado mensualmente y trimestral. El calendario
genérico conserva esas posibilidades para etapas posteriores.

El acuerdo anual no acredita un pago recibido ni determina PUE/PPD. La pantalla
registra condiciones comerciales y planea periodos: no emite CFDI, registra pagos,
crea oportunidades ni manda comunicaciones.

## Pausa y reanudación

Pausar detiene el registro de periodos. No suspende la cobertura comercial, amplía
el contrato, borra periodos ni revierte facturas.

- Mensual: reanuda desde un límite actual o futuro de periodo; conserva el piso
  que impide planear meses omitidos anteriores a la reanudación.
- Anual: dentro de la vigencia, reanuda con la fecha de hoy en la zona del acuerdo.
  Conserva el inicio y fin originales. Volver a planear sólo puede recuperar el
  mismo periodo anual único, nunca uno adicional ni un periodo parcial. La fecha
  de reanudación y su carácter de control de planeación quedan en el evento.
- No se programa una reanudación anual futura ni se extiende un anual vencido.

## Incorporación de acuerdos existentes

Usar el client_id exacto del tenant vendedor SynAppsSys. Los clientes no son
tenants nuevos. Resolver por ID/RFC, sin crear o fusionar clientes por nombre.

Antes del alta, relacionar contrato externo, aceptación escrita, revisión de
condiciones, oportunidad/propuesta originales, moneda, partidas, precio por
periodo, vigencia, preaviso y términos de pago. Revisar facturas existentes,
cancelaciones, sustituciones, cobertura ya facturada y primer periodo pendiente.

La misma requestId y términos recuperan el mismo acuerdo. Otra requestId con
condiciones iniciales idénticas y cliente resuelto se rechaza, también si ambas
altas llegan simultáneamente. Es una protección por huella del contenido inicial:
cambiar título, representación decimal u otros términos puede producir una
huella distinta. No sustituye el manifiesto por identidad externa del contrato.

R1 no guarda aún el vínculo periodo–factura ni un corte inicial de migración.
No usar effectiveFrom para falsear el inicio histórico: la primera revisión
debe empezar con el contrato. No automatizar históricos o emisión de periodos
anteriores. Comprobar pago pertenece a la conciliación posterior; no es requisito
para activar comercialmente un acuerdo con aceptación y términos completos.

## Verificación automatizada

El workflow R1 tiene dos trabajos sin credenciales operativas:

1. Dominio, renovaciones, HTTP/SQL PGlite, DOM, layout y navegación; TypeScript;
   recorrido Chromium mensual y anual en 1360 y 390 px con HTTP sintético.
2. PostgreSQL 17 desechable en el runner: SQL del piloto aplicado dos veces,
   handlers/repositorio con un rol de prueba sin BYPASSRLS, conexiones de servidor
   independientes, idempotencia y duplicidad concurrentes, revisión competidora,
   revocación concurrente y alcance RLS transaccional.

La base PostgreSQL de ensayo debe estar vacía, llamarse recurring_ci_test, residir
en loopback y usar el usuario de ensayo recurring_ci_admin. El adaptador rechaza
URLs remotas y nunca lee DATABASE_URL. El SQL ejecutado por esta suite afecta
exclusivamente a la base desechable del runner: no es una migración de staging
ni de producción. Los grants de esa fixture no son un paquete de permisos de
producción; en particular, los locks FOR SHARE necesitan privilegios adicionales
que deben resolverse con el diseño del rol operativo.

Resultados anteriores verificados: CI 46129733079 aprobó 58 pruebas en 4 archivos,
TypeScript y Chromium mensual sintético. Esa ejecución usó la base anterior
66c44ece y no acredita la presente integración. Consultar las comprobaciones del
head actualizado del PR para el resultado de esta revisión; no reutilizar el
verde anterior como autorización de activación.

## Pendiente antes de activar

- Verificar el resultado de CI del head final y su compatibilidad con main actual.
- Identificar staging y la base/rol que realmente usa el despliegue; confirmar
  conexión aislada, grants efectivos y ausencia de superusuario/BYPASSRLS.
- Validar la migración sobre una copia autorizada del esquema vigente y ensayar
  apagado no destructivo. El build no ejecuta la migración.
- Recorrer ambos modelos con Clerk real, cuentas nominadas y HTTP/BD reales.
  El navegador de CI sigue usando transporte sintético.
- Revisar una ficha mensual y una anual con su identidad comercial e históricos,
  sin emitir facturas ni duplicar ventas.

La rama y el PR están publicados para revisión. Fusión, migraciones operativas,
habilitación de capacidad y activación de producción permanecen pendientes.
No se han cargado clientes reales ni cambiado configuraciones o credenciales.

## Próximas entregas

1. Vínculo de acuerdos/periodos con facturas existentes, sin retimbrar históricos.
2. Preparación fiscal por periodo, idempotencia y recuperación de resultado incierto.
3. Notificaciones internas y borradores; envío de correo sujeto a autorización.
4. CIMA: facturado, cobrado y pendiente, conservando la venta original.
5. Autofacturación y emisión recurrente con políticas explícitas.

Estas etapas no se entregan por #138. Los eventos locales no equivalen a
preservación Recordia/HotVault y la sesión única de CDC es trabajo separado.
