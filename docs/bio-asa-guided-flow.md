# Bio ASA: corrección del recorrido de ensayo

La captura del usuario mostró un botón oscuro sin etiqueta legible y un formulario sin una siguiente acción clara. La consulta del entorno de ensayo confirmó cero credenciales activas, cero solicitudes y cero habilitaciones de registro vigentes.

Cambios: separar clases del botón principal para evitar colores incompatibles; presentar tres pasos y el estado de preparación; explicar reverificación y registro una sola vez; impedir solicitudes dirigidas a un aprobador sin autenticador compatible también en servidor; reconocer expiración administrativa; mostrar enlace directo de revisión en móvil sin depender del generador QR; añadir retorno explícito desde aprobación al paso de ejecución. La política singleDevice y las pruebas de firma se conservan. No se acredita compatibilidad de Face ID.

Validación: 67 pruebas focalizadas aprobadas, sin fallos ni omisiones; TypeScript, ESLint de archivos modificados y diff-check satisfactorios. Pruebas DOM verifican que el formulario no continúa sin preparación, acepta el importe de ejemplo y ofrece enlace móvil después de crear; PostgreSQL temporal comprueba rechazo sin autenticador y disponibilidad de alta vencida. No se registró un autenticador real ni se ejecutó una autorización del usuario.

Se conserva el formato decimal de dos posiciones usando [.] en el patrón HTML, sin atribuirle un fallo adicional no observado.
