# Bio ASA: entorno de ensayo

Preparación del 30 de noviembre de 2026, hora de Ciudad de México.

Servicio separado `bio-asa-ensayo` en el proyecto Railway `cotiza-web`, dentro del ambiente que Railway denomina `production`. No se cambió el servicio existente de Cotiza. El ensayo usa un proyecto Neon nuevo, sin copia de datos comerciales.

Origen: https://bio-asa-ensayo-production.up.railway.app
Ruta del piloto: /autorizacion-verificable
Commit de aplicación: `8bada727f663aece16fc2cd04502e1c982fdbfd3`.
Servicio Railway: `00efe360-312f-4818-a10f-7293012db340`.
Proyecto Neon: `green-frost-18594565`; rama: `br-shiny-glitter-bbatisq1`.

Esquema mínimo: cuatro tablas base (empresa, usuario, capacidades y eventos administrativos) y seis tablas del piloto con sus índices/FK y guardas append-only. Inventario inicial: una empresa, un usuario, cero credenciales, cero solicitudes. No se copiaron clientes, propuestas, facturas ni claves privadas.

Clerk: aplicación Cotiza, instancia de desarrollo existente. Se observó en la configuración de sesiones el claim `reverification_id: {{session.reverification_id}}`; no fue necesario modificarlo. La identidad local estaba vinculada a un ID de Clerk cuyo correo visible en Clerk difiere del correo local de producción. Se conservó el ID previamente nominado; se ajustó sólo la etiqueta de correo del usuario de ensayo a la identidad observada. No se fusionaron cuentas ni se corrigió producción. Los identificadores personales y credenciales no se publican aquí.

Las claves de Clerk se referencian desde el servicio existente mediante referencias de Railway. La conexión de BD apunta exclusivamente al proyecto nuevo. Ticket inicial aleatorio y nominación temporal configurados en privado con caducidad de dos horas; retirar al terminar el registro. Política singleDevice conservada, sin degradación automática.

Despliegue fijado a un commit para evitar cambios por futuros pushes. Configuración optativa `railpack.bio-asa.json` fuerza proveedor Node en la raíz del monorepo y conserva el lockfile. Sólo el servicio de ensayo usa RAILPACK_CONFIG_FILE. Dos intentos previos fallaron por detección de Python y por instalación en subdirectorio sin lockfile; el intento posterior usa la raíz y Node explícito.

Predeploy: configure-approval-pilot.mjs en modo dry-run. La preparación no registra autenticadores ni completa compras.

## Resultado observado

Despliegue final `b3a79920-b969-40de-b0bf-a300053cf982`: SUCCESS. Compilación Next.js y TypeScript satisfactorios; predeploy dry-run: schemaReady=true y capabilityEnabled=true. PORT=3000 alinea aplicación, dominio y healthcheck; se corrigió un intento previo que no superó el healthcheck por esa discrepancia.

Comprobación HTTP del 2026-12-01T05:49:16Z: /api/health devuelve 200 y ok=true; /autorizacion-verificable devuelve 200 con requerimiento de sesión; /api/verified-authorization/state devuelve 401 sin sesión. La inspección visual de la ruta del piloto muestra el título de autorización verificable, el mensaje de inicio de sesión y su botón. No se efectuó login del usuario ni registro de autenticador.

El build informó 36 alertas de dependencias (incluidas 2 críticas). Se conservó el lockfile existente; no se aplicó npm audit fix. Su revisión queda pendiente antes de ampliar el uso. El resultado de despliegue no certifica seguridad integral.

Ensayo físico pendiente: entrar con la identidad previamente nominada, solicitar habilitación inicial, completar reverificación y registrar un autenticador aceptado por singleDevice. Después crear la compra sintética de 1,250.00 MXN, confirmar, consumir una vez y verificar expediente. Una passkey sincronizable puede ser rechazada por la política; no se reduce automáticamente esa protección.

La habilitación inicial vence según COTIZA_APPROVAL_BOOTSTRAP_UNTIL privado. El ticket no se publica. Retirar nominación y ticket temporales al terminar el alta; no hay renovación automática. Custodia HotVault, Testigo independiente e integración Mirror siguen pendientes.
