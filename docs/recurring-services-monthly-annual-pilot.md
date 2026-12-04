# Suscripciones CDC: piloto mensual y anual

Historial del piloto hasta el 1 de diciembre de 2026. La salida operativa y el
previo por periodo se documentan en `recurring-services-production-release.md`.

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

## Plazo contractual y frecuencia de facturación

La pantalla registra ambos datos de forma independiente. Elegir facturación
mensual no completa un contrato mes a mes, ni una cláusula de renovación o un
preaviso. Elegir un plazo contractual tampoco completa la frecuencia. Un
borrador conserva cada dato conocido y muestra los faltantes por separado.
Las tarjetas muestran el plazo y la frecuencia guardados, aun cuando el otro
dato siga pendiente. En acuerdos activos ambos selectores permanecen bloqueados
para conservar el calendario y la revisión contractual.

El servidor mantiene los límites existentes: servicio mes a mes con factura
mensual y contrato de doce meses con factura anual. Anual facturado mensualmente
y trimestral siguen fuera del piloto. Separar los controles no amplía las
combinaciones admitidas ni activa un acuerdo con condiciones incompletas.

## Apertura y enlace del acuerdo

«Abrir acuerdo» desplaza la pantalla al encabezado del detalle y le asigna el
foco del teclado. El encabezado identifica folio, estado y nombre del servicio.
La URL conserva `agreementId` y el ancla del detalle; «Enlace de este acuerdo»
permite volver al mismo registro al recargar o abrir el enlace.

El servidor obtiene ese acuerdo con la identidad autorizada y el contexto de
empresa activo, incluso si no está en la primera página de la cartera. Una
identidad inválida, un registro ausente o un acuerdo de otra empresa se responde
como no encontrado. Abrir el detalle no activa ni revisa las condiciones.
«Nuevo acuerdo» limpia la selección de la URL y lleva al formulario de alta.

## Continuidad del servicio y origen comercial

Una suscripción conserva un acuerdo y sus periodos mensuales. Registrar meses,
vincular una factura o revisar sus condiciones no crea oportunidades ni cambia
la venta original. Las oportunidades se reservan para servicios adicionales o
renovaciones que requieren negociación; el calendario no alimenta el pipeline
como ventas nuevas. Este piloto no automatiza esas oportunidades comerciales.

«Incorporar servicio existente» abre un borrador con ese origen, sin inventar
contrato, fechas, precios o términos de pago. Permite conservar una referencia
documental de la venta original cuando se conoce; no exige fabricar una venta
histórica. «Venta aceptada» requiere esa referencia antes de activar. Es una
referencia documental: no es una relación verificada con una oportunidad.

La referencia estable del servicio es una identidad interna elegida por el
operador para ese cliente; no se presenta como número de contrato del cliente.
Se normaliza a mayúsculas y espacios sencillos. El servidor rechaza otro acuerdo
del mismo cliente y referencia, aunque cambien título, precio, origen o clave
de solicitud. También verifica revisiones de borradores y serializa altas
concurrentes. Distintos servicios del cliente deben usar referencias distintas.
Después de activar se conserva el origen completo en cada revisión. Los
registros anteriores sin origen conservan su contenido y huella originales.

### Antigüedad del servicio e inicio de seguimiento

En servicios existentes mensuales, `startsOn` conserva el inicio exacto del
servicio cuando se conoce; `serviceHistory.startedBefore` y su evidencia permiten
dejar documentada una antigüedad aproximada, sin convertir el límite en fecha
de inicio. `trackingStartsOn` establece por separado el primer periodo que se
controlará. La revisión inicial usa esa fecha efectiva, y el calendario no admite
generar periodos anteriores al corte. El historial previo se conserva y concilia
por separado: no se reclasifica como deuda ni se vuelve a emitir automáticamente.

El corte requiere origen «Servicio existente» y queda limitado a la modalidad
mensual renovable del piloto. No modifica la cobertura de un acuerdo anual. Al
activar se exige inicio exacto o antecedente histórico con evidencia, inicio de
seguimiento, condiciones completas y aceptación. La antigüedad declarada no
equivale a aceptación de términos contractuales. Revisiones posteriores conservan
el corte y el antecedente. Los snapshots anteriores siguen sin valores añadidos.

Las fechas, confirmaciones de partidas/precios, crédito y demás condiciones de
los casos reales se conservan en el expediente privado y en su registro de
staging. La incorporación usa el cliente exacto y conserva la antigüedad sin
inventar un día inicial ni crear otra oportunidad. Una propuesta de otro
servicio no justifica el acuerdo por compartir cliente.

Se verificó la incorporación de un borrador real mediante Clerk en el ambiente
aislado del piloto. Guardar ese borrador no lo activa ni emite facturas. La
conciliación de históricos continúa por cobertura y UUID.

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

La configuración documental guarda preferencias y destinatario: no genera
avisos, recibos ni CFDI, no registra pagos ni prepara o manda correo. R2 añade
la conciliación con facturas existentes, descrita abajo. Preparar documentos y
revisar su envío siguen pendientes. Guardar preferencias no habilita envíos.

## Conciliación de facturas por periodo (R2)

«Facturación por periodo» muestra los periodos con su subtotal y revisión de
condiciones, la factura vinculada y el primer periodo registrado sin vínculo.
La asignación de cobertura es explícita y requiere una referencia escrita:
no se infiere un mes a partir de la fecha de emisión. Un periodo sin vínculo
significa que falta conciliarlo, no demuestra que nunca haya sido facturado.

Esta etapa admite una factura completa por periodo, ya timbrada y guardada en
Cotiza. Verifica el cliente exacto a través de la cotización de origen de la
propuesta; comprueba UUID, estructura CFDI 4.0 de ingreso, RFC emisor y receptor,
moneda y subtotal neto de descuentos. Compara el importe con la revisión guardada
del periodo usando aritmética decimal y redondeo final a centavos. No valida
sellos ni sustituye una consulta fiscal. Facturas externas no importadas,
agrupadas o con cobertura parcial quedan para conciliación adicional.

El vínculo guarda UUID, propuesta, borrador fiscal, huella SHA-256 del XML,
cabecera del documento, cobertura, actor y evidencia. No cambia la factura,
propuesta, venta original ni revisión comercial. Repetir el mismo vínculo lo
recupera. Los locks y restricciones de unicidad impiden asignar un UUID a dos
periodos o crear dos facturas iniciales para la misma cobertura.

Vincular no acredita pago ni vigencia. «Revisar vigencia» sólo lee cancelación
y observaciones SAT ya guardadas por Digestor; no solicita una consulta nueva,
un timbre ni cancelación. La respuesta debe corresponder al mismo UUID. Una
observación positiva se muestra con fecha y caduca a las 24 horas; errores,
cancelación pendiente y respuestas inciertas mantienen el aviso de revisión.
Una cancelación confirmada se conserva. Para agregar otra factura al mismo
periodo se exige esa cancelación y el UUID de reemplazo si la evidencia lo
declara. Se encadena el nuevo vínculo al anterior; la pantalla expone hasta
20 referencias anteriores y el contador completo. No declara por sí misma
una sustitución fiscal ni la ejecuta.

La migración aditiva `20261129_recurring_invoice_links.sql` se aplica después
de R1 y crea únicamente vínculos y observaciones append-only, con RLS forzado.
El rol de la aplicación necesita SELECT, INSERT en ambas tablas y SELECT en
proposals, quotes y formal_proposals. No necesita UPDATE/DELETE ni DDL sobre
ellas. La API usa las mismas puertas de tenant, usuario y origen de R1. Una
respuesta de escritura incierta obliga a releer antes de repetir.

Se verificaron por lectura los permisos del rol de staging sobre contactos,
clientes, propuestas y cotizaciones, sin CREATE de esquema. La sesión de Clerk
del navegador de esta revisión no estaba abierta; no se sustituyó por un
bootstrap ni se alteraron usuarios o autenticación. La comprobación de la
pantalla con ese operador sigue pendiente del acceso normal.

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
altas llegan simultáneamente. La referencia estable del servicio añade la
protección por identidad descrita arriba. Los registros anteriores sin ese
dato sólo tienen protección por huella inicial; cambiar título u otros términos
puede producir una huella distinta. La referencia interna tampoco sustituye la
revisión de identidad externa del contrato y del manifiesto de incorporación.

R2 guarda el vínculo periodo–factura. El corte inicial mensual se registra en
`trackingStartsOn`; la incorporación de acuerdos reales sigue pendiente de
revisión comercial. No usar effectiveFrom o el corte para falsear el inicio
histórico: la revisión inicial empieza con el contrato o con el inicio explícito
del seguimiento. No automatizar históricos ni emitir periodos anteriores.
Comprobar pago pertenece a conciliación posterior; no es requisito para activar
comercialmente un acuerdo con aceptación y términos completos.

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
No se han incorporado acuerdos reales al piloto ni modificado producción.

## Próximas entregas

1. Conciliar acuerdos existentes con sus facturas e históricos mediante R2.
2. Preparación fiscal por periodo, idempotencia y recuperación de resultado incierto.
3. Notificaciones internas y borradores; envío de correo sujeto a autorización.
4. CIMA: facturado, cobrado y pendiente, conservando la venta original.
5. Autofacturación y emisión recurrente con políticas explícitas.

La preparación fiscal, CIMA y los envíos no se entregan por #138. Los eventos
locales no equivalen a preservación Recordia/HotVault y la sesión única de CDC
es trabajo separado.

