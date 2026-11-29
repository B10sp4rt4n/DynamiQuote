# Origen documental estructurado hacia Digestor

Propuesta deshabilitada por defecto. DIGESTOR_CDC_ORIGIN_ENABLED=true permite
que el endpoint autenticado de prefactura envíe tenant, propuesta y huella de
la base de facturación. Solo se transmite para DIGESTOR_FISCAL_TENANT_ID y
fuera del tenant sandbox. No se aceptan estos identificadores desde el cuerpo
del navegador. La huella identifica partidas/moneda; no firma el documento.

No se cambia emisión, cobro, recibos comerciales ni acreditación bancaria.
El productor futuro de Digestor valida esta referencia contra su política.
La creación remota antecede al guardado local existente: antes de activar la
entrega automática debe confirmarse la vinculación durable o dejar el caso como
excepción. El metadata de origen por sí solo no prueba un guardado local exitoso.

No se modificó ninguna variable de entorno ni se desplegó este cambio.
