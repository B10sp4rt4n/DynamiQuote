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

## Documentos opcionales y destinatario

La empresa decide los documentos de cada acuerdo, de forma independiente:
factura por periodo, aviso de cobro y recibo de pago. Ninguno se activa por el
solo hecho de ser mensual; todos comienzan sin seleccionar. El recibo se elige
expresamente y, cuando se implemente su preparación, dependerá de un pago
confirmado. No se exige recibo ni aviso para facturar o activar una suscripción.

El flujo comercial de SynAppsSys es factura mensual al administrador asignado
de cada cliente. El botón «Usar sólo factura para el administrador» selecciona
factura, deja aviso y recibo apagados y exige elegir al destinatario. No cambia
la modalidad ni configura otros acuerdos o empresas. Otras empresas pueden
gestionar la entrega por su cuenta o elegir los documentos que requieran.

La asignación usa el contacto principal o un contacto adicional con correo
del cliente exacto y del tenant vendedor. El servidor valida esta pertenencia
al guardar y al activar; no elige personas por nombre ni reutiliza el destinatario
al cambiar de cliente. La consulta usa las mismas puertas y ámbito de
Suscripciones. El rol operativo necesita SELECT en client_contacts, además de
los permisos existentes sobre clients; verificar este permiso en staging.

Las preferencias y las notas comerciales se conservan en la revisión del
acuerdo. Las condiciones de los periodos anteriores mantienen su snapshot.
Los registros existentes sin preferencias conservan su contenido y huella de
alta originales. No se añade una política implícita a los acuerdos históricos.

Notas comerciales permite incorporar y editar el aviso de cambios de precio.
Ese texto no actualiza precios por sí mismo. Cambiar importes o preferencias de
un acuerdo activo usa la revisión futura y los límites ya existentes.

Esta entrega guarda preferencias y destinatario: no genera avisos, recibos ni
CFDI, no registra pagos ni prepara o manda correo. Vincular la factura real con
el periodo, preparar documentos y revisar su envío son las siguientes etapas.
No se habilita un envío recurrente por guardar estas preferencias.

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
