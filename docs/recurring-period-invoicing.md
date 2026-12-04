# Facturar un periodo de Suscripciones

El botón **Facturar periodos** de cada acuerdo abre la preparación mensual.
Seleccionar el mes, guardar sus ajustes y validar el previo habilita **Generar
prefactura**. La prefactura se crea en la misma integración de Digestor Fiscal
usada por Cotiza, con las partidas, números de parte, IVA, método, forma de pago
y observaciones de esa revisión del periodo. **Timbrar factura** requiere una
confirmación separada. El PDF y el XML quedan accesibles en el periodo.

La emisión nativa no crea propuestas, cotizaciones ni oportunidades adicionales.
Su identidad documental es `recurring:<agreementId>:<coverageStart>`. Al recibir
un XML comprobado se agrega un vínculo en `recurring_invoice_links`; la pantalla
reconoce ese origen y abre su documento en Suscripciones. La conciliación de
facturas históricas provenientes de propuestas conserva su ruta existente.

Se reutilizan las tablas, el rol restringido, RLS, sesión, capacidad y operadores
autorizados del módulo. No se requieren migraciones ni credenciales nuevas. La
habilitación fiscal existente sigue siendo obligatoria para cada mutación.
Las lecturas de documentos comprueban sesión y empresa sin exigir el encabezado
personalizado que un enlace no puede enviar. Las escrituras siempre verifican
origen y contexto de empresa.

Cada transición se conserva como `period.invoice` en el historial inmutable.
El bloqueo del acuerdo serializa la preparación, edición, vinculación histórica
y reserva del timbrado. Una factura en timbrado pendiente nunca libera la
reserva por errores de red: **Consultar resultado del timbrado** consulta el
resultado guardado en Digestor sin pedir otro timbre. La validación de XML y su
vínculo al mes se guardan en una sola transacción. Un error en esa transacción
permite recuperar el mismo resultado.

Una prefactura sin timbrado se puede retirar explícitamente para volver a editar
el periodo. Esa acción conserva la historia y retira su referencia local; no
cancela CFDI ni cambia documentos emitidos. Una preparación interrumpida puede
reintentarse después de dos minutos. Puede quedar un borrador remoto sin vínculo;
sólo el borrador comprometido localmente puede enviarse a timbrar desde Cotiza.

Para USD se captura el tipo de cambio de emisión y se conserva la fecha de
México. Si cambia el día antes de timbrar, se requiere regenerar la prefactura.
Las claves SAT se verifican contra el catálogo en preparación y timbrado. Cambios
en los datos de origen retiran la posibilidad de emitir la revisión anterior.

Cuando el periodo contiene una referencia fiscal auditada, la prefactura conserva
el receptor mostrado en ese previo. Requiere igualmente la aprobación explícita
del periodo y todas las validaciones de empresa, revisión y catálogo. No completa
ni reemplaza la cuenta comercial. Si los datos fiscales capturados en esa cuenta
contradicen la referencia revisada, la emisión se detiene para resolver la
diferencia antes de preparar el documento.

La emisión no acredita pago, no envía correo y no genera recibos adicionales.
Las cancelaciones y sustituciones posteriores mantienen su revisión fiscal
separada; esta entrega no solicita ninguna cancelación automática.

Validación: repositorio y HTTP sobre PostgreSQL aislado/PGlite, dos solicitudes
concurrentes de preparación y timbrado sobre PostgreSQL real, controles de acceso,
conservación de importes/notas, aislamiento entre meses, recuperación tras una
respuesta perdida y componentes React. La comprobación de escritorio y móvil
usa respuestas sintéticas, sin acceso al PAC ni documentos reales.
# Formato de los documentos

El preaviso contractual es opcional. Se conserva vacío como `noticeDays: null` cuando no hay un plazo registrado y su ausencia no impide activar ni planear el acuerdo. No se convierte automáticamente en cero ni genera una fecha de aviso; los plazos existentes y las alertas de vigencia del contrato conservan su comportamiento.

## Envío de la factura al contacto registrado

«Enviar factura al contacto» se habilita para la factura timbrada del periodo. Consulta el administrador asignado en las condiciones guardadas del acuerdo y su correo vigente en la cuenta; muestra nombre, dirección, factura y adjuntos antes de «Confirmar envío». Adjunta el mismo PDF descargable y el XML timbrado. El navegador no puede proporcionar una dirección alternativa. La preparación automática y el timbrado no disparan correo.

El usuario autenticado que confirma la acción recibe una copia visible (CC) en su correo registrado en Cotiza. Se muestra antes de confirmar, se revalida al reservar el envío y se conserva en el historial. El navegador tampoco puede elegir la copia. Si falta un correo válido del usuario, el envío queda pendiente hasta completarlo; si coincide con el destinatario principal, recibe el correo una sola vez. Los registros anteriores conservan su historial sin atribuirles copias que no se enviaron.

El envío usa la configuración existente de correo de la empresa y sólo opera en producción. Se registra un evento inmutable antes de llamar al proveedor y otro con el resultado, destinatario, operador, fecha, identificador del proveedor y hashes de los documentos. Dos confirmaciones del mismo estado no duplican correos. Un reenvío aceptado necesita una nueva revisión y confirmación expresa. Una respuesta perdida queda pendiente de confirmar y bloquea nuevos envíos; aceptación por el proveedor no acredita lectura ni entrega al buzón. No requiere migraciones adicionales.

El previo, la prefactura y la factura de Suscripciones usan `CfdiDocument`, con las mismas columnas de número de parte, claves SAT e importes. La prefactura se representa desde la captura fiscal guardada y los totales confirmados; no usa el PDF simplificado de Digestor. Consulta por lectura el folio reservado o la estimación de la numeración administrada, sin reservar números, recrear borradores ni solicitar timbrado. El PDF sin timbrar se identifica como prefactura sin validez fiscal y no muestra UUID, sellos ni QR.

