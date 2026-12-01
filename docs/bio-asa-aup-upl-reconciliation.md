# Bio ASA: conciliación AUP/UPL y ensayo operativo
Fecha de revisión: 2026-11-30 (Ciudad de México).
Base revisada: `f04cddb11544ef66a8498a811a473a98b0732dd8`.
Estado: revisión estática y propuesta de diseño; sin activación, migración ni nueva ejecución de pruebas.

Actualización posterior: la [ejecución aislada del 30 de noviembre](bio-asa-isolated-validation-20261130.md) aprobó 47 pruebas sin omisiones. Esto actualiza la verificación automatizada; el ensayo físico y las brechas de diseño permanecen abiertos.

Actualización de implementación: [contrato ejecutable de expediente UPL v1](bio-asa-upl-contract.md). Exportación y verificación incorporan una proyección derivada con estados, relaciones y referencias de origen; 57 pruebas focalizadas aprobadas. La matriz siguiente conserva el diagnóstico original. No se consideran cerrados el motor universal, la política temporal, Testigo/Mirror ni el ensayo físico.

Actualización temporal: [política bio-asa-time/1](bio-asa-time-policy.md) implementa para solicitudes nuevas 300 s de solicitud, hasta 120 s de reto y hasta 20 s para iniciar ejecución desde la aprobación; conserva las ventanas de solicitudes antiguas. 62 pruebas focalizadas aprobadas. Esta actualización cierra la separación de ventanas en el piloto, no el reloj externo ni el ensayo físico.

## Alcance y corrección del plan
AUP (Agente Universal Parametrizable) y UPL son el fundamento del diseño. Bio ASA es una expresión aplicada. AUP representa entidades, relaciones, capacidades, restricciones y reglas; UPL sitúa acontecimientos, estados, contexto, tiempo y evolución. Este documento no acredita un motor universal implementado por el solo uso de esos nombres.

Reutilizar el piloto existente de compra sintética antes de conectar aprobación de propuestas. La nueva operación comercial es alcance posterior: hoy el discriminador acepta purchase, enrollment y revocation; ninguna protege la emisión de propuestas.

## Fuentes
Rutas relativas a la base revisada:
- S1: cotiza-web/lib/domain/verified-authorization.ts (snapshot, política y tipos).
- S2: cotiza-web/lib/auth/verified-authorization.ts (identidad, origen, nominación).
- S3: cotiza-web/lib/db/verified-authorization.ts (transacciones, eventos, decisiones y consumo).
- S4: cotiza-web/lib/db/verified-authorization.integration.test.ts (casos de prueba existentes, no ejecutados en esta revisión).
- S5: docs/verified-authorization-validation.md (resultados declarados el 16 de noviembre; no equivalen a corrida actual).
- S6: docs/verified-authorization-pilot.md (operación, límites y preparación).
- S7: cotiza-web/scripts/configure-approval-pilot.mjs (dry-run y habilitación).
Las definiciones conceptuales proceden de la conversación que autoriza esta revisión; no se presentan como contratos ya publicados en código.

## Matriz de cobertura
| Requisito | Hallazgo estático | Estado / siguiente comprobación | Fuente |
| --- | --- | --- | --- |
| Identidad y empresa exactas | issuer, userId, sessionId, miembro activo y tenant sys; nominación por ID | Implementado en código; sesión física pendiente | S2 |
| AUP de operación | Snapshot con tenant, política, tipo, aprobador y contenido | Parcial: sin contrato genérico de entidades/relaciones | S1 |
| Facultades actuales | Relectura y bloqueos transaccionales; comprobación al decidir y consumir | Implementado en código; repetir pruebas aisladas | S3/S4 |
| Contenido exacto | Canonización, SHA-256 y reto ligado a contenido y decisión | Implementado; no prueba lo mostrado por pantalla | S1/S3 |
| Aceptación/rechazo | Ambos exigen respuesta WebAuthn | Implementado; falta contrato de interoperabilidad ASA-ACK | S3 |
| Cancelación | request.cancelled usa decision=true sin firma WebAuthn en esa ruta | Distinguir acto administrativo de rechazo confirmado; no borrar historia | S3 |
| Caducidad | Solicitud 300 s; reto hasta 120 s y limitado por solicitud | Diferencia frente a antecedentes de ventana 20 s; definir relojes por separado | S3 |
| Consumo único | Bloqueo PostgreSQL, efecto y evento en transacción, reintento devuelve resultado | Implementado para compra simulada/altas/revocaciones | S3/S4 |
| UPL | Estado, secuencia, hash previo y relación derived_from | Parcial; falta contrato explícito causal/temporal y transiciones esperadas | S3 |
| Tiempo | event() genera occurred_at y recorded_at con el mismo reloj del servidor | No acredita hora externa ni distingue observación diferida | S3 |
| Testigo | Eventos generados por la propia aplicación | No acreditan observador independiente ni protocolo Testigo | S3/S6 |
| Mirror | Cadena local de eventos en el expediente | No acredita integración separada con Mirror | S3/S6 |
| Recordia | Expediente con fuentes, evidencia y límites; exportación | Implementado en código; verificación nueva pendiente | S3 |
| Custodia | prepared_for_custody; HotVault no conectado | Pendiente; no declarar sellado o WORM | S3/S6 |
| Agilidad criptográfica | WebAuthn y hashes presentes | Falta contrato de migración/versiones; no se acredita resistencia poscuántica | S1/S3 |
| Operación comercial | purchase genera purchase.simulated | Emisión de propuesta no integrada | S1/S3 |

## Contrato propuesto v0.1 (no implementado)
### Entidades AUP
Identificadores estables y ámbito de empresa para: persona/actor, membresía-facultad, operación, versión de contenido, política, credencial, solicitud, decisión, permiso, ejecución y evidencia. Cada versión debe conservar procedencia y referencia a la anterior cuando exista.
Relaciones tipadas: requested_by, belongs_to, targets_version, governed_by, decided_by, authorizes, consumes, produces, invalidates, supersedes.
Una relación de secuencia no demuestra por sí sola causalidad.

### UPL
Cada acontecimiento debe identificar event_id, tenant, operation_id, tipo, actor efectivo, sujeto de la decisión si difiere, versión de contenido, política, estado previo/siguiente, causa o correlación, tiempo del hecho, tiempo de registro y fuente de tiempo.
Conservar explícitamente unknown/not_verified cuando no se conozcan identidad, tiempo o verificación. No completar esos valores por inferencia silenciosa.
La intención declarada se representa como acción, recurso, destinatario, alcance, vigencia y resultado permitido; es una declaración explícita, no lectura del estado mental del usuario.

### Estados y transiciones
| Desde | Acontecimiento | Hasta | Condición |
| --- | --- | --- | --- |
| pending | aceptación confirmada | approved | firma válida, contenido y facultades vigentes |
| pending | rechazo confirmado | rejected | firma válida ligada al rechazo |
| pending / approved | cancelación administrativa | cancelled | actor facultado; no equivale a rechazo firmado |
| pending / approved | vencimiento | expired | reloj/política identificados; no atribuir voluntad |
| pending / approved | revocación o cambio invalidante | invalidated | conservar causa e historia |
| approved | consumo válido | consumed | permiso vigente; efecto idempotente |
| consumed | reintento | consumed | mismo resultado; ningún nuevo efecto |

En el código actual, rechazo por contenido/política puede devolver error sin persistir invalidated. Diferenciar denegación comprobada de transición persistida.
Los fallos transaccionales no cuentan como ejecución completada. Para servicios externos será necesario modelar intento, resultado desconocido, reconciliación e idempotencia; el bloqueo de BD no ofrece atomicidad con un proveedor externo.

### Relojes
Separar vigencia de solicitud (hoy 300 s), reto (hasta 120 s), permiso tras decisión y habilitación de alta (hoy 600 s). El piloto actual no abre una ventana nueva de 20 s al aprobar: el consumo sigue sujeto a expires_at de la solicitud. Elegir y versionar esa política antes de prometer 20 s comercialmente.

### Evidencia
Aceptar/rechazar: referencia a prueba firmada y contenido exacto. Cancelar/expirar: evento con actor/origen pertinente, sin fabricar decisión biométrica.
Una futura traducción ASA-ACK/ASA-EVENT debe versionarse y mantener los eventos originales.
Testigo debe especificar qué observa y desde qué frontera de confianza. Un hash del propio emisor no demuestra independencia.
Recordia conserva y relaciona; HotVault sólo se declara conectado tras operación verificable.

## Ensayo operativo
No ejecutado durante esta revisión.
1. Confirmar entorno de ensayo, origen HTTPS estable, issuer Clerk y empresa exacta. Registrar versión desplegada.
2. Consultar configuración privada sin imprimir secretos. Ejecutar configure-approval-pilot.mjs sin --apply. Conservar salida minimizada.
3. Revisar esquema, flags y nominaciones. Preparar configuración del claim de reverificación según S6. No extrapolar la fotografía de BD del 16 de noviembre al estado actual.
4. Registrar autenticador real. Mantener política singleDevice; si el dispositivo es incompatible, registrar bloqueo y resolver política explícitamente, sin degradación automática.
5. Ejecutar ENSAYO-SYN-001, compra sintética 1,250.00 MXN, proveedor sintético. Probar PC/móvil y móvil directo.
6. Crear solicitudes separadas para aceptación, rechazo, cancelación, expiración, cambio de contenido, cambio de facultades y revocación. Probar reintento/concurrencia únicamente en entorno aislado.
7. Exportar expediente y verificar con scripts/verify-approval-evidence.mjs. Conservar comando, versión, resultado y límites. Una revisión documental no se etiqueta signature_verified.
8. Capturar compatibilidad real, tiempos, errores y resultado. Retirar habilitación inicial temporal, comprobar respaldo/recuperación y desactivar el piloto al cerrar si no hay continuidad operativa definida.

## Criterios de cierre
- Evidencia de sesión y autenticador reales, sin almacenar biometría ni secretos.
- Aceptación y rechazo verificables; cancelación y expiración distinguidas.
- Contenido alterado y pérdida de facultades bloqueados.
- Un único efecto bajo concurrencia, reintento con resultado existente.
- Exportación comprobada independientemente, con límites de pantalla, identidad y tiempo.
- Brechas UPL/Testigo/Mirror claramente abiertas hasta su implementación y prueba.
- Estado de entorno consultado y fechado; no usar documentos antiguos como prueba de activación actual.

## Trabajo siguiente
1. Reproducir suite focalizada en PostgreSQL temporal con autenticadores sintéticos; conservar resultados actuales.
2. Añadir contrato UPL y adaptador de eventos sin reescribir expedientes previos.
3. Acordar y probar política temporal versionada y clasificación de cancelación.
4. Preparar y completar ensayo físico.
5. Adaptar una operación de propuesta: inventariar previamente todas las rutas que producen su efecto, incluyendo API y tareas.
6. Inventariar firma, algoritmos, claves y dependencias para migración criptográfica. No ofrecer inmunidad ante una ruptura de su mecanismo de confianza.
