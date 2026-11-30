# Origen documental estructurado hacia Digestor

Propuesta deshabilitada por defecto. DIGESTOR_CDC_ORIGIN_ENABLED=true permite
que el endpoint autenticado de prefactura envíe tenant, propuesta y huella de
la base de facturación. Solo se transmite para DIGESTOR_FISCAL_TENANT_ID y
fuera del tenant sandbox. No se aceptan estos identificadores desde el cuerpo
del navegador. La huella identifica partidas/moneda; no firma el documento.

El guardado de la referencia y del evento invoice_preparation_saved comparte una
transacción local. Un reintento del mismo borrador no duplica el evento. Una
solicitud perdedora solo se reconoce como repetición si la referencia actual
sigue siendo exactamente ese borrador, sin reserva ni emisión fiscal.

Después del commit, Cotiza vuelve a leer la referencia y el evento guardados
desde una misma instantánea de la base. Verifica tenant, propuesta, borrador,
tipo y hash del evento antes de transmitir la confirmación a Digestor. No
construye un acuse desde el cuerpo del navegador. Digestor verifica la cuenta
emisora vigente y conserva el payload original con un acuse idempotente.

Si se pierde la respuesta, la prefactura permanece guardada con confirmación
pendiente. Antes de reclamar el timbrado se vuelve a enviar la misma evidencia;
un fallo de confirmación devuelve 503 sin reservar ni llamar al PAC. Digestor
también bloquea el timbrado de los nuevos borradores v2 no confirmados y solo
publica documentos con vínculo confirmado. La creación remota idéntica se
reutiliza, incluso cuando se perdió su primera respuesta.

La confirmación es una declaración autenticada del servicio sobre un guardado
observado; el SHA-256 no es una firma ni una acreditación bancaria. No se cambian
cobros ni recibos comerciales. Se conservan documentos y vínculos históricos.
La concurrencia nativa de PostgreSQL sigue siendo una condición de aceptación.

No se modificó ninguna variable de entorno ni se desplegó este cambio.
