# Preparación automática y control manual por periodo

La preparación crea un borrador comercial mensual pendiente de revisión. No crea un CFDI, no llama al PAC y no tiene capacidad de enviar correo. La revisión del borrador tampoco autoriza por sí misma un acto fiscal ni una entrega.

- Cada acuerdo activo puede habilitar la preparación automática y definir su IVA, método y forma de pago habituales. Los datos de pago sin confirmar permanecen pendientes.
- Al habilitarla se preparan los periodos que ya corresponden. El cron diario de producción recupera los siguientes periodos y prepara cada uno una sola vez.
- La conciliación de facturas compara los importes con el borrador ajustado del mes, conservando los importes contractuales del resto de periodos.
- Cada borrador recupera los números de parte y clasificación del antecedente fiscal revisado. La tabla impresa mantiene las diez columnas y la clave propia separada de Clave ProdServ.
- «Tomar control» permite ajustar las partidas, cantidades, precios, datos de pago y observación únicamente de ese periodo. Los cambios permanentes utilizan la revisión futura existente del acuerdo.
- Una preparación automática nunca reemplaza un borrador existente, incluyendo ajustes o revisiones del operador. Los intentos repetidos son idempotentes.
- «Rehacer desde el acuerdo» reemplaza explícitamente los ajustes del periodo. Una edición retira la validación anterior; una pestaña obsoleta no puede guardar sobre una revisión más reciente.
- Los datos de origen se vinculan mediante SHA-256. Cuando cambian, el borrador se conserva y exige volver a revisar la base. Un periodo con una factura vinculada no se edita por esta vía.

## Persistencia y aislamiento

Se agregan eventos append-only `agreement.preparation_policy`, `period.preparation` y `periods.auto_planned`. No se modifican las versiones contractuales ni los periodos históricos. Las escrituras se serializan con el bloqueo del acuerdo y comparaciones explícitas de revisión. Cada revisión conserva las partidas completas, modo, estado, usuario y fecha.

El operador usa Clerk, autorización por empresa y el rol restringido existente. El cron usa `system:recurring-preparation`, sin atribuir sus cambios a un usuario humano. Sólo accede al tenant piloto de SynAppsSys, con capacidad activa, rol sin BYPASSRLS y RLS habilitado. No acepta tenant ni usuario en la solicitud.

## Operación

`GET /api/cron/recurring-preparation` exige un `CRON_SECRET` de al menos 32 caracteres en `Authorization: Bearer ...`. No se permite acceso anónimo ni siquiera fuera de producción. El cron depende de `COTIZA_RECURRING_ENABLED=true`, `COTIZA_RECURRING_AUTO_PREPARE_ENABLED=true` y `COTIZA_RECURRING_RUNTIME_ROLE=cotiza_recurring_runtime`.

Se configura `0 13 * * *`: revisión diaria a las 07:00 de Ciudad de México. Se recorren hasta diez acuerdos del piloto y se recuperan hasta 24 periodos por acuerdo en una ejecución. La ventana de seguimiento existente impide crear periodos anteriores a la incorporación. Los acuerdos pausados o terminados se excluyen. El esquema de partidas conserva el alcance fiscal del piloto: objeto 02 e IVA 0% o 16%.

La ruta de vista previa lee el borrador persistido. El IVA de una URL no puede sustituir al guardado. La emisión fiscal y la entrega mantienen sus flujos de autorización separados.

## Verificación

Pruebas del repositorio y HTTP con PostgreSQL/PGlite: repetición, ajustes sólo del mes, conservación del acuerdo, invalidación de aprobación, cambios de origen, documento vinculado, caída de auditoría y aislamiento. PostgreSQL CI comprueba ejecución simultánea en conexiones independientes. React y Chromium comprueban toma de control, cambios sin guardar, recuperación tras pérdida de respuesta y presentación en escritorio y móvil.
