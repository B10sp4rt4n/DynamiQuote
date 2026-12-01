# Bio ASA: ejecución aislada del piloto

Inicio: 2026-11-30 23:24:08 America/Mexico_City (2026-12-01T05:24:08.882Z).
Código probado: `f04cddb11544ef66a8498a811a473a98b0732dd8`.

## Resultado observado

47 pruebas aprobadas, 0 fallidas y 0 omitidas en cuatro archivos. Duración reportada por Vitest: 3.58 s. PostgreSQL 18.1 local temporal; Vitest 4.1.5; Prisma 7.8.0. Reporte de casos: [bio-asa-isolated-results-20261130.json](bio-asa-isolated-results-20261130.json).

| Suite | Casos aprobados |
| --- | ---: |
| Identidad Clerk estricta (mock de sesión) | 12 |
| Política y contenido | 14 |
| Integración PostgreSQL y WebAuthn sintético ES256 | 16 |
| Interfaz DOM | 5 |

Se ejecutaron las pruebas existentes, sin modificar su código. La suite creó su propio cluster PostgreSQL y base sintética, aplicó el esquema del piloto y eliminó el cluster al cerrar. No usó una base remota. Las compras fueron simuladas; las claves ES256 se generaron durante las pruebas.

Se comprobaron decisiones firmadas, rechazo, cancelación, caducidad, cambios de contenido/política, pérdida de facultades, aislamiento, revocación, recuperación administrativa y bloqueo de alteraciones de eventos por UPDATE/DELETE. Bajo concurrencia hubo una decisión aceptada y un solo efecto simulado. La exportación pasó la verificación independiente de firma y hashes; un snapshot alterado fue rechazado.

## Reproducción

Desde la raíz del repositorio, con binarios PostgreSQL locales disponibles:

```sh
npm ci --include=dev
npm --prefix cotiza-web run db:generate
COTIZA_APPROVAL_TEST_PG_BIN=/ruta/postgresql/bin npm --prefix cotiza-web test -- lib/domain/verified-authorization.test.ts lib/auth/verified-authorization.test.ts lib/db/verified-authorization.integration.test.ts components/autorizacion-verificable/confirm-operation.test.tsx --reporter=verbose --reporter=json --outputFile=/tmp/bio-asa-test-results.json
```

En esta ejecución los binarios provinieron de `@embedded-postgres/linux-x64@18.1.0-beta.16` (PostgreSQL informa 18.1), extraídos fuera del repositorio con sus enlaces rehidratados. Se configuró LD_LIBRARY_PATH al directorio de bibliotecas del paquete. No se agregó esta dependencia al proyecto.

## Límites y siguiente paso

Esta corrida verifica el piloto actual; no cierra el contrato UPL ni acredita integración independiente con Testigo o Mirror. Tampoco verifica pantalla en dispositivo físico, Face ID, sesión real Clerk, custodia HotVault ni resistencia poscuántica. No se ejecutó la suite completa del repositorio ni se cambiaron producción, flags o Clerk.

La matriz de conciliación sigue siendo la referencia de brechas. El siguiente trabajo de implementación es el contrato UPL/adaptador de eventos y sus reglas temporales, conservando expedientes previos. Después corresponde preparar el ensayo físico del piloto.
