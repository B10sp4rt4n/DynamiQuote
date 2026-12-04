# Bio ASA: política temporal versionada

Estado: implementada en rama de revisión, sin despliegue ni activación del piloto.

## Ventanas separadas

Las solicitudes nuevas incluyen `temporalPolicy` (`bio-asa-time/1`) en el snapshot. Esa política participa en el hash de contenido al que se vincula la firma WebAuthn.

| Ventana | Regla |
| --- | --- |
| Solicitud | 300 segundos desde su creación |
| Reto de decisión | Hasta 120 segundos, limitado por la caducidad de la solicitud |
| Inicio de ejecución | Antes de 20 segundos desde la aprobación y antes de la caducidad de la solicitud |
| Habilitación de alta de credencial | Conserva el plazo existente de 600 segundos; no equivale al permiso de ejecución |

En el instante exacto de caducidad ya no se permite ejecutar. Una aprobación cerca del final de la solicitud no amplía su plazo. Tras verificar la firma se comprueba de nuevo que reto y solicitud sigan vigentes. Al consumir se comprueba la ventana antes de la validación y otra vez inmediatamente antes de iniciar los efectos, bajo el bloqueo transaccional existente.

La ventana limita el inicio autorizado, no garantiza que la transacción haya terminado en veinte segundos. Efectos y evidencia siguen dentro de la misma transacción de PostgreSQL del piloto. No se extiende esa garantía a servicios externos.

## Compatibilidad e interfaz

Los snapshots históricos sin `temporalPolicy` conservan la caducidad original de solicitud, sin aplicar retroactivamente veinte segundos. Una política presente pero desconocida o alterada se rechaza; no se interpreta como histórica. No se migran filas ni se reescriben eventos.

La API devuelve `expiresAt` como caducidad efectiva y `requestExpiresAt` como límite original. La confirmación informa al usuario de la ventana de veinte segundos. El reintento de una operación ya consumida devuelve el resultado existente incluso después de la caducidad, sin nuevo efecto.

## Evidencia UPL

La creación registra el límite de solicitud; la decisión registra hora y límite de ejecución; el efecto registra su inicio. El verificador UPL comprueba la ventana de las historias nuevas y su vínculo con la política del snapshot. Conserva el modo histórico para fuentes antiguas.

Los tiempos son declaraciones del servidor, sin sello externo ni reloj independiente. Esta comprobación no demuestra tiempo de pared frente a un administrador que reescriba registros. No acredita Testigo independiente, Mirror, HotVault ni resistencia poscuántica.

## Validación

62 pruebas focalizadas aprobadas en seis archivos, cero fallidas y cero omitidas, con PostgreSQL 18.1 temporal y claves ES256 sintéticas. Incluye consumo a 19.999 segundos, denegación a 20.000 segundos, reintento posterior sin nuevo efecto, expiración observable y exportación verificable. Los casos de dominio comprueban límite de solicitud, compatibilidad histórica y rechazo de políticas desconocidas/extendidas. TypeScript y ESLint focalizado satisfactorios.

El ensayo de dispositivo real y la revisión de comodidad de la ventana siguen pendientes. Un cambio futuro de duración debe versionar la política; no se cambia silenciosamente para solicitudes existentes.
