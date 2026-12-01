# Bio ASA AUP/UPL: contrato ejecutable de expediente v1

Estado: implementado para exportación/verificación del piloto; sin despliegue ni activación. No representa el cierre de toda la arquitectura AUP/UPL.

Actualización posterior: [política temporal versionada](bio-asa-time-policy.md), con solicitud, reto y permiso separados y 62 pruebas focalizadas aprobadas. Las referencias a tiempo pendiente en el diagnóstico inicial de este documento quedan acotadas por esa actualización; siguen pendientes reloj externo y ensayo físico.

## Comportamiento

`scripts/approval-upl.mjs` construye `bio-asa-aup-upl/1` a partir de los eventos originales. `exportApproval` lo agrega como campo `upl`. La proyección referencia operación, empresa, aprobador, versión exacta del contenido y política; expresa relaciones y transiciones de estado. Conserva identificadores y hashes de origen. No modifica registros ni requiere migración.

El verificador independiente reconstruye la proyección y compara su contenido con el exportado. Para expedientes históricos sin campo `upl` verifica igualmente la secuencia y devuelve `legacy_history_validated`. Las firmas originales, los hashes y sus límites siguen comprobándose por separado.

Rechaza identidades de evento duplicadas, secuencia mezclada, empresa incompatible, tipos de evento desconocidos, decisiones repetidas y consumo tras rechazo/cancelación/caducidad/invalidación. Rechaza ejecuciones duplicadas y distingue compra simulada de aplicación de altas/revocaciones.

Aceptar/rechazar identifica al sujeto de la decisión y requiere que el verificador compruebe la prueba WebAuthn. Cancelar se clasifica como cancelación administrativa, sin convertirla en rechazo firmado. La clasificación histórica Recordia se conserva sin reescritura. Expirar e invalidar son eventos del sistema; el actor registrado no se presenta como quien deseó el vencimiento.

## Límites explícitos

- La función de proyección por sí sola no verifica firmas: debe utilizarse el verificador completo para acreditar integridad y firma.
- Relación `follows` expresa orden, no causalidad probada.
- Las fechas proceden del servidor; si faltan se conserva null. No se añade sello externo.
- No se acredita observador Testigo independiente, integración Mirror, custodia HotVault ni visualización física del contenido.
- El contrato valida la historia registrada, no demuestra acontecimientos ausentes. No sustituye controles de autorización del servidor.
- Para historias antiguas conserva la caducidad original. Las nuevas incorporan la política temporal vinculada al snapshot y la comprobación de veinte segundos descritas en el documento de actualización. El tiempo sigue siendo registrado por el servidor.
- Las entidades/facultades históricas y las causas de invalidación necesitan un contrato posterior más amplio. No se acredita un motor AUP universal.
- No cambia algoritmos ni acredita resistencia poscuántica.

## Validación ejecutada

57 pruebas aprobadas, 0 fallidas, 0 omitidas en cinco archivos: las cuatro suites focalizadas del piloto y `lib/domain/approval-upl.test.ts`. PostgreSQL 18.1 temporal y autenticadores ES256 sintéticos. TypeScript sin emisión, ESLint de cinco archivos modificados y `git diff --check` satisfactorios.

La integración prueba exportación nueva, compatibilidad histórica, alteración del campo UPL y una historia con firma de aprobación válida a la que se inserta cancelación y se recalculan todos los hashes: se rechaza la ejecución posterior. Las pruebas del contrato cubren estados terminales, eventos repetidos/desconocidos y tiempo desconocido.

No se ejecutó suite completa, build, sesión física Clerk o ensayo de celular; no se modificaron flags, credenciales ni bases productivas.

## Preparación del ensayo físico

Usar el procedimiento de `verified-authorization-pilot.md`, con registro de origen HTTPS/RP, issuer, versión desplegada, esquema y nominaciones exactas. No registrar secretos en el expediente. Empezar por el dry-run de configuración y confirmar esquema/flags actuales; los estados de documentos anteriores no sustituyen esa consulta.

Primero completar prueba aislada con aprobación y rechazo; después preparar autenticador compatible y respaldo/recuperación. Mantener explícita la política singleDevice; una incompatibilidad del celular no autoriza degradarla automáticamente.

Crear compra sintética 1,250.00 MXN; abrir desde PC/celular y móvil directo; aprobar, consumir, reintentar y exportar. Verificar el archivo con `node scripts/verify-approval-evidence.mjs /ruta/expediente.json`: debe indicar `upl: projection_verified`, estado consumed y una ejecución. Probar rechazo/cancelación/expiración en solicitudes separadas. Conservar evidencia minimizada de compatibilidad y errores; no atribuir Face ID sólo por userVerification.

El ensayo permanece pendiente hasta ejecutar esos pasos con sesiones y autenticador reales. La aprobación comercial de propuestas requiere otra integración; el piloto conserva compras sintéticas.
