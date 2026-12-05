# Cotizaciones básicas y por secciones

La creación y el editor ofrecen **Básica** (lista continua actual) y **Por
secciones**. Las cotizaciones históricas abren en Básica. Cada sección tiene
nombre obligatorio, descripción opcional, orden y subtotal sin IVA. Puede
contener productos y servicios: es un bloque de la solución, no una categoría
fiscal ni una clasificación comercial.

En Por secciones, **Agregar producto** y **Agregar servicio** preseleccionan
el tipo. Tipo, categoría y sección se editan debajo de la descripción. Las
partidas existentes se asignan con ese selector. Quitar una sección conserva
sus partidas en **Sin sección**. Cambiar de modalidad conserva todo el contenido.
La opción de mostrar secciones en PDF es independiente de la modalidad de captura.
Las secciones vacías no se imprimen.

## Persistencia y propuestas

- `quotes.input_metadata.quoteLayout` guarda modalidad, presentación del PDF,
  secciones y pertenencia por ID de partida. No requiere cambios de esquema.
- La pertenencia se remapea con los IDs que genera el mismo guardado/versionado;
  nunca se infiere por SKU, nombre ni posición visual. Los metadatos previos del
  borrador se conservan. Una nueva versión conserva moneda y organización.
- Las importaciones que agregan partidas conservan las asociaciones anteriores;
  las nuevas quedan sin sección. Reemplazar partidas conserva los títulos y
  alcances, con las nuevas partidas sin asignar.
- La propuesta guarda una instantánea transaccional en
  `proposal_audit_events`, tipo `proposal_layout_snapshot`, junto a sus partidas.
  El PDF lee esa instantánea, no la cotización editable. Se actualiza
  automáticamente sólo en borrador, o mediante la sincronización explícita ya
  existente. La referencia de concurrencia incluye la presentación.
- La edición de partidas en Propuestas envía `sourceItemNumber` para conservar
  la pertenencia cuando se renumeran partidas. Las nuevas quedan sin sección.
  Reemplazar partidas desde Excel elimina las asociaciones anteriores para no
  atribuir secciones a conceptos distintos.
- Todas las lecturas/escrituras de presentación se limitan a la empresa de la
  sesión y usan los permisos existentes de cotizaciones/propuestas.

Los campos nuevos son opcionales en las API existentes. La estructura permite
hasta 100 secciones, nombres de 160 caracteres y descripciones de 2,000.

## Validación

Las pruebas de dominio, persistencia e interfaz verifican mezcla de tipos,
guardado y recarga, cambios de modalidad, versión, importación, retiro de
secciones, pertenencias inválidas, separación por empresa y protección de
propuestas autorizadas. Las pruebas de PDF generan y extraen el texto del
documento con la presentación activada/desactivada y comprueban el mismo total.

La suite normal usa una URL local sintética y excluye
`validate-quote-lifecycle.e2e.test.ts`, que requiere una base desechable preparada.
No se ejecutan pruebas contra datos de clientes ni se envían correos.
