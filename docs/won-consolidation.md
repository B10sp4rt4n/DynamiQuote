# Consolidación de ganada por empresa

## Seguimiento del solicitante y del autorizador

Autorizaciones ofrece «Mis solicitudes» (creador/solicitante) y «Por autorizar»
(responsables asignados o autores de una decisión interna). Incluye tanto
aprobación interna como validación del cierre, con un solo expediente por
propuesta. Pendientes, rechazos y autorizadas se distinguen; una autorización
interna no se presenta como aceptación del cliente ni como ganada consolidada.
Owner/admin/superadmin conservan su consulta de empresa mediante un selector de
alcance. Ese selector no concede facultades nuevas para aprobar.

Cada perspectiva puede exportarse a PDF con sus filtros, responsables, fechas,
motivos y decisiones anteriores. La API vuelve a comprobar identidad, empresa,
alcance y perspectiva; cambiar parámetros no amplía la visibilidad del usuario.
Los rechazos de validación no declaran perdida la oportunidad. Las propuestas
descartadas o perdidas no vuelven a la cola de autorización.

Los eventos existentes de consolidación permiten reconstruir decisiones de
ciclos anteriores, retirando repeticiones de la misma decisión. Al limpiar las
aprobaciones internas por corrección o reenvío se archivan en la misma
transacción antes de retirarlas del conjunto vigente. No se reconstruyen motivos
ni autores que no fueron registrados. No requiere migración ni envíos nuevos.

La aceptación del cliente abre un circuito con la versión exacta de la propuesta
y la política vigente de su empresa. Mientras falte un OK, `proposals.outcome`
permanece vacío: no suma revenue ganado ni habilita preparar una factura nueva.
Los cierres históricos permanecen como están, sin reclasificación ni backfill.

## Uso

- Configuración → Reglas de ganada: owner/superadmin configura hasta 20 requisitos.
- Cada requisito define responsables por rol o persona, separación del
  vendedor, dependencias y excepciones permitidas. Cualquiera de los responsables
  asignados puede dar ese OK; para exigir dos personas se crean dos requisitos.
- El umbral opcional usa el importe antes de IVA del nodo integrado. No se
  convierten monedas. La ausencia de importe o una moneda diferente bloquea la
  aceptación y solicita revisar la política, sin omitir el requisito.
- Propuesta → Consolidación de ganada: registrar fecha real y referencia de la
  aceptación. Sin requisitos aplicables consolida inmediatamente.
- Menú → Autorizaciones: cada responsable consulta los circuitos que puede
  revisar. La ruta específica no concede acceso de edición al resto del CRM.
  Las fichas identifican cliente, proyecto, folios de propuesta/oportunidad,
  importe antes de IVA, fecha de aceptación, quién la registró y responsables
  de los requisitos pendientes. La búsqueda filtra por cliente, proyecto o folio.
  Los casos retirados y consolidados se consultan en el historial desplegable;
  las revisiones internas se muestran aparte y no acreditan aceptación del cliente.
  En «Reporte para imprimir» se puede abrir un PDF tamaño carta o descargarlo.
  Se eligen pendientes, historial o todos los expedientes y se conserva la búsqueda
  actual. El PDF se genera con el acceso vigente del usuario y la empresa activa;
  si cambió la empresa desde que abrió la pantalla, solicita volver a generar.
  Incluye corte con hora de Ciudad de México, responsables, avance, importes en
  su moneda original y páginas numeradas. Las validaciones no cambian al imprimir.
- La campana muestra las solicitudes de aprobación interna que esperan al owner
  y los requisitos de consolidación que cada responsable ya puede atender. Las
  dependencias pendientes, respuestas registradas y circuitos retirados o con
  documento modificado no generan solicitudes accionables. Cada propuesta ocupa
  un aviso, aunque tenga varios requisitos para la misma persona.
- La campana consulta al entrar, cada minuto con la página visible, al recuperar
  foco y después de una aceptación o decisión. La fuente son los pendientes
  persistidos: también aparecen los anteriores, sin fabricar nuevas solicitudes
  ni aprobar en nombre de nadie. Los errores de consulta quedan visibles.
- `reviewNoticeUserIds` permite designar owners específicos para recibir avisos
  de revisión interna; sin selección aplica a los owners de la empresa. Los
  responsables de cada requisito reciben los avisos de consolidación.
- `approvalEmailEnabled` habilita la copia por correo de nuevas solicitudes.
  Reutiliza Resend y el remitente verificado existentes, sólo en producción.
  Una transición a revisión interna o una aceptación/decisión que habilita otro
  requisito programa el aviso después de confirmar la operación comercial.
  Consultar la campana no envía correos ni realiza un envío retroactivo.
- La persona responsable pulsa «Autorizo»; los comentarios son opcionales.
  Una nota junto al botón explica que se registran su usuario, fecha y versión
  de la propuesta, y que los rechazos y las excepciones requieren un motivo.
  La configuración histórica `evidenceRequired` se conserva en las políticas
  anteriores, pero ya no obliga a escribir un comentario para autorizar.
- Con requisitos, cada autorización queda registrada con actor, rol, hora,
  huella de la propuesta y comentario cuando se proporcione.
  El rechazo exige un motivo de al menos 3 caracteres y la excepción, 10.
  Observar/rechazar bloquea la consolidación sin marcar perdida la operación.
  Cambiar una decisión invalida los OK dependientes, de forma transitiva.
- El vendedor o un administrador consolida explícitamente cuando todos están OK.
  Se conservan aceptación y momento de consolidación por separado. En el circuito
  mínimo, el KPI usa la fecha de aceptación; en el circuito con autorizaciones,
  usa el día de consolidación en Ciudad de México. Se mantiene la corrección
  explícita de fechas existente, con su auditoría.

## Versiones y límites de acceso

Los circuitos abiertos conservan la política aplicada aunque cambie la política
para aceptaciones futuras. Retirar una aceptación permite iniciar otro circuito;
no elimina su historial. Cambiar partidas, moneda, condiciones o documentos
invalida su huella. El flujo normal de edición/reapertura retira el circuito;
otros cambios se detectan por huella antes de autorizar o consolidar. Un documento
consolidado debe retirar primero su resultado antes de editar contenido por el
flujo normal. La transacción verifica identidad y rol activos en la base.
Las personas específicas deben pertenecer a la misma empresa. Superadmin no
omite automáticamente requisitos ni separación del vendedor.

Las rutas nuevas requieren sesión Clerk. Mutaciones verifican origen y empresa
capturada en la pantalla. Revisión optimista y bloqueos serializan política,
decisiones y cierre. El endpoint anterior no puede marcar ganada cuando una
política o circuito abierto exige consolidación. Los cambios y su auditoría se
confirman en la misma transacción. Un error de respuesta obliga a recargar antes
de otra mutación; no se reenvía automáticamente.

La consolidación notifica dentro de Cotiza y, cuando está habilitado por empresa,
por correo. La opción de Compras descrita a continuación prepara una requisición
interna en borrador; la liberación de órdenes al proveedor, pagos y timbrados
requiere un flujo posterior.
Las validaciones de finanzas, existencias o contrato se registran manualmente
con evidencia; todavía no consultan sistemas externos de inventario o bancos.

## Publicación y verificación

1. Probar `cotiza-web/prisma/manual/20261113_won_consolidation.sql` en una copia
   de la base objetivo. Es aditiva, idempotente y no modifica resultados previos.
2. Aplicar ese SQL antes del código. No usar `prisma db push` en producción.
   Aplicar también `20261113_approval_email_outbox.sql` antes de habilitar correo.
3. Publicar el código y revisar el circuito con registros de prueba.
4. Cada empresa configura su política; no se impone una regla financiera nueva
   a SynAppsSys ni a los demás tenants.

No se requiere contratar servicios, agregar dependencias productivas o IA.
La liberación debe registrar por separado migración, configuración y despliegue;
un build aprobado no demuestra una notificación recibida por una persona.

Pruebas: suite general, TypeScript, lint, build Next.js; integración en PostgreSQL
local desechable con `COTIZA_WIN_TEST_DATABASE_URL` apuntando exactamente a
`127.0.0.1/cotiza_win_synthetic`. Esa suite crea el esquema desde cero, aplica el
SQL dos veces y prueba aislamiento, política mínima, rechazos, dependencias,
huellas, bloqueo de bypass, decisiones simultáneas y cierre único. El recorrido
`scripts/check_win_consolidation_ui.mjs` usa componentes reales y respuestas HTTP
sintéticas a 1360/390 px. El workflow `won-consolidation.yml` reproduce los checks
sin datos reales ni credenciales fiscales.

## Correo y duplicados

La plantilla `approval-notice-v1` identifica empresa, folio, cliente y revisión
requerida, enlaza a Cotiza y explica que el correo no registra una aprobación.
No incluye costos ni adjuntos. El destinatario sale de la cuenta activa y la
asignación vigente, nunca de una dirección enviada por el navegador. Se excluyen
invitaciones pendientes y direcciones inválidas.

El outbox conserva destinatario, texto exacto, clave de solicitud, intentos y
referencia del proveedor. La clave combina empresa, propuesta, destinatario y
ciclo de aprobación. Una actualización atómica permite reclamar cada aviso una
sola vez y se usa también la idempotencia de Resend. No se vuelve a enviar un
resultado `unknown` o `sending` sin comprobar el proveedor. Un fallo no revierte
la solicitud comercial ni elimina la notificación interna. `sent` significa
aceptado por el proveedor; no prueba lectura ni entrega al buzón.

Las pruebas reales de PostgreSQL incluyen reclamación concurrente y respuesta
perdida con un proveedor simulado. Ninguna prueba envía correo real. La activación
de una empresa no despacha de golpe sus solicitudes anteriores.


## Requisiciones internas en borrador

`procurementDraftsEnabled` es opcional y está apagado por defecto. Owner o
superadmin lo habilita por empresa en Configuración → Reglas de ganada. Requiere
aplicar antes `cotiza-web/prisma/manual/20261117_procurement_drafts.sql`, después
de las migraciones de consolidación. Es aditiva, idempotente y no importa cierres
anteriores. No ejecutar `prisma db push`. Publicar código con el indicador apagado
no crea requisiciones ni cambia políticas existentes.

Cuando está habilitado al aceptar y al consolidar, la misma transacción del cierre
prepara el borrador después de todos los OK aplicables. Si faltan moneda explícita,
descripción, cantidades positivas o costos conciliados, se rechaza toda la
transacción y se muestra qué revisar. No se registra una ganada parcial. Los
circuitos aceptados antes de habilitarlo no generan borradores automáticamente;
una vez consolidados pueden prepararse explícitamente desde la vista de Compras.
Una etiqueta histórica de ganada sin circuito validado no es elegible.

El menú Compras aparece al habilitar la opción. El cierre consolidado enlaza a
`/compras/propuestas/{proposalId}`; `/compras` lista hasta 20 borradores por página.
Owner/admin/superadmin ven los de su empresa y el vendedor ve los propios. Ser
responsable de un requisito no concede acceso a costos de otras propuestas. Se
comprueban identidad y rol activos en cada operación. Apagar la opción oculta el
acceso a Compras y detiene nuevas preparaciones; conserva el historial.

Cada ciclo de cierre tiene una sola requisición. Los reintentos conservan su folio;
un retiro y nueva aceptación crean otro ciclo, conservando el anterior para revisión.
`REQ-AAAA-NNNN` usa el año de preparación en Ciudad de México y un consecutivo por
empresa y año. La base conserva la huella exacta aprobada, propuesta/cotización,
cliente, moneda, condiciones, partidas/costos y evidencia de aceptación y OK. Las
únicas ediciones son observaciones y fecha requerida, con revisión optimista.
Retirar el resultado marca el borrador como `review_required` en la misma
transacción; la consulta detallada también detecta cambios directos en el documento.
No se reescribe ni se reactiva silenciosamente su origen.

`GET/POST /api/proposals/{proposalId}/procurement` requieren sesión Clerk; POST
verifica origen, empresa capturada y revisiones. `prepare` incluye
`expectedWinRevision` y `expectedFingerprint`; `update` incluye `draftId`,
`expectedRevision`, `notes` y `neededOn` (fecha ISO o null). No admite acciones de
envío o liberación. El JSON descargable usa `schemaVersion: 1`,
`documentKind: "purchase_requisition_draft"`, `executionAllowed: false` y el borrador,
incluyendo su estado y el indicador `current`. Es un documento interno para
revisión; no representa una orden autorizada al proveedor.

La base impide sobrescribir el origen, borrar borradores o modificar sus eventos.
Los eventos `prepared`, `updated` y `review_required` se guardan en la misma
transacción. RLS y claves compuestas aíslan las tres tablas por empresa; el dueño
de la base conserva sus facultades administrativas. No se presenta este registro
como archivo WORM o certificación externa. No agrega servicios ni dependencias
productivas. Las pruebas PostgreSQL comprueban la migración doble, concurrencia,
folios por empresa, rollback, roles, RLS e inmutabilidad. El recorrido de navegador
incluye preparación, revisión, cambios y respuesta perdida a 1360 y 390 px.

## Confirmación escrita del cliente

En Propuesta → Consolidación de ganada se pregunta «¿Con qué evidencia cuentas
para respaldar que el cliente aceptó esta propuesta?». La pantalla identifica
folio, cliente, importe/moneda y revisión de la cotización vinculada. Permite
seleccionar correo, WhatsApp, orden de compra, documento firmado, otra evidencia
escrita o confirmación verbal; registra quién confirmó y la fecha. El contacto
es opcional. Se puede pegar el mensaje y su contexto (hasta 20,000 caracteres),
adjuntar el original, o hacer ambas cosas. La captura de texto es manual: no
implica verificación del remitente ni del contenido.

Los adjuntos admitidos son PDF, PNG, JPG y EML de hasta 3 MB. Se valida el tipo
por el contenido además de la extensión; el servidor asigna la referencia del
archivo. Se guardan los bytes originales y SHA-256 en la misma transacción de
la aceptación, vinculados a empresa y propuesta. Los reintentos de una misma
propuesta reutilizan el archivo, conservando las versiones de aceptación en la
auditoría. La descarga exige sesión Clerk y los permisos actuales de esa propuesta.
Los archivos se entregan como descarga y no se comparten entre empresas. Esta
evidencia es independiente de las cotizaciones de fabricantes.

`customerEvidenceRequired` es opcional por empresa, administrado por owner o
superadmin en Configuración → Reglas de ganada. Su ausencia conserva la política
anterior; no reclasifica cierres históricos ni circuitos ya abiertos. Al activarlo,
una confirmación verbal se puede guardar, pero queda como «Respaldo escrito
pendiente»: no suma ganadas, no permite dar OK ni preparar Compras. Completar
el respaldo conserva la política aplicada y requiere registrar explícitamente
la fecha y confirmación escritas. Una nueva política no elimina el requisito
capturado en un circuito abierto. El endpoint anterior de desenlace tampoco
puede omitirlo. El cambio de alcance, precio o condiciones sigue invalidando
la huella y requiere una nueva aceptación; la anterior permanece en auditoría.

Aplicar `cotiza-web/prisma/manual/20261127_customer_acceptance_files.sql` después
de `20261113_won_consolidation.sql`, antes del código que permita adjuntar. Es
aditiva e idempotente, sin cambios en políticas o resultados. La captura de texto
funciona sin la tabla; intentar adjuntar antes de completar la migración devuelve
un error explícito, sin guardar un cierre parcial. Publicar el código y después
activar `customerEvidenceRequired` en SynAppsSys; las demás empresas conservan su
configuración. No se ejecutan correos ni operaciones fiscales para probarlo.

Cuando Compras está habilitado, su snapshot y JSON también conservan medio,
contacto y referencia/hash del archivo del cliente. La vista ofrece descargar
ese respaldo con los mismos permisos de propuesta.

Validación adicional: esquema y archivos, rutas JSON/multipart y de descarga,
formulario con texto y archivo, conservación del texto ante respuesta perdida,
y PostgreSQL real (migración doble, verbal pendiente, política capturada,
bloqueo de bypass, aislamiento, bytes originales, deduplicación, copia a Compras
y rollback). El recorrido de navegador comprueba captura verbal, WhatsApp y EML
original a 1360 y 390 px con registros sintéticos.

### Lectura automática del correo original

Al seleccionar «Correo de confirmación» y adjuntar un `.eml`, Cotiza lee el
remitente del encabezado `From`, su dirección, el `Date` con zona horaria, el
asunto y el cuerpo del mensaje. Completa nombre/contacto, fecha de aceptación
(calendario de Ciudad de México) y texto, conservando el contexto citado para
respuestas como «adelante». El usuario revisa los datos antes de registrar; la
lectura por sí sola no registra aceptación, autorizaciones ni envíos.

La vista muestra el remitente, fecha/hora de envío, asunto y un detalle de la
respuesta original y del contexto. La fecha de envío original queda separada
de la fecha de aceptación editable y del momento de registro del servidor.
Si faltan encabezados inequívocos, el campo correspondiente queda pendiente;
los reenvíos se señalan sin atribuir al remitente externo del hilo la identidad
del encabezado del correo adjunto. Un extracto largo queda señalado. El archivo
completo conserva sus bytes originales.

La lectura MIME usa mailparser 3.15.0, con decodificación de encabezados,
base64/quoted-printable, charsets y alternativa HTML a texto. No se muestra HTML
ni se cargan imágenes remotas. Se reconocen límites de respuesta habituales de
Gmail y Outlook en español/inglés; los mensajes que no se pueden separar se
conservan completos en el extracto. El texto sugerido se limita a 20,000
caracteres y la vista mantiene por separado el contexto citado y el archivo.

`POST /api/proposals/{proposalId}/consolidation/email-preview` requiere Clerk,
origen y empresa capturada, visibilidad de propuesta y permiso vigente para
registrar aceptación. Usa el lector multipart acotado y límite de frecuencia;
no escribe en la base. Al registrar, el servidor vuelve a leer el mismo archivo,
comprueba el SHA-256 de la vista previa cuando se proporciona y guarda los datos
originales bajo `customerConfirmation.email`. Los cambios manuales permanecen
en los campos de confirmación. La interfaz descarta respuestas tardías al cambiar
archivo o medio; quitar el correo restaura los valores anteriores que no hayan
sido editados manualmente. El snapshot y JSON de Compras conservan también esta
lectura original. No modifica aceptaciones históricas y no requiere migración.

Las pruebas usan correos sintéticos: encabezados codificados, texto, HTML,
quoted-printable, límites de cita, reenvíos, fechas ambiguas, lectura tardía,
campos automáticos, cambio de archivo y rechazo de un hash diferente. PostgreSQL
comprueba la persistencia de la fuente, correcciones manuales y copia a Compras.
