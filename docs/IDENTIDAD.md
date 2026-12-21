# Identidad de Kornhwa

La API NestJS aloja Better Auth y persiste usuarios y sesiones mediante el adaptador Prisma de PostgreSQL. El proxy de Next conserva `/api` y envía esas solicitudes a la API. El contrato estándar de Better Auth queda en `/api/auth/*` e incluye registro e inicio con correo y contraseña, cierre de sesión, verificación de correo y recuperación/cambio de contraseña.

## Configuración

La API requiere `DATABASE_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `SMTP_HOST` y `SMTP_PORT`. `BETTER_AUTH_URL` es la URL pública usada para generar enlaces (en desarrollo: `http://localhost:3000`); el proxy Next envía `/api/*` a `localhost:4000`. `BETTER_AUTH_SECRET` debe ser aleatorio y privado. `SMTP_FROM` es opcional y define el remitente. `SMTP_USER` y `SMTP_PASSWORD` se pueden establecer juntos cuando el servidor exige autenticación; en desarrollo se puede dirigir SMTP a Mailpit. No registrar enlaces de verificación ni de restablecimiento.

La instancia SMTP usa TLS implícito para el puerto 465; para puertos locales como Mailpit se conecta sin TLS implícito. La configuración de producción debe ofrecer SMTP seguro y un remitente válido. La verificación de correo es obligatoria antes de iniciar sesión.

## Endpoints de aplicación

- `GET /api/me`: exige sesión. Devuelve `{ id, email, name, roles }`; sin roles asignados en la tabla `UserRole`, devuelve `roles: ["READER"]`.
- `GET /api/studio/access`: exige sesión y rol `PUBLISHER` o `ADMIN`; en caso contrario responde 401 o 403.
- `GET /api/admin/access`: exige sesión y rol `ADMIN`; en caso contrario responde 401 o 403.

Cada consulta protegida lee los roles actuales desde PostgreSQL; la sesión no contiene una copia confiable del rol. Las cuentas nuevas no pueden concederse privilegios mediante el registro. Este alcance no incorpora todavía una operación administrativa para asignar o revocar roles.

## Límites

Se verificaron los enlaces de correo desde la interfaz web con Mailpit. El cambio de contraseña revoca las sesiones previas. Antes de producción quedan la entrega con SMTP real, la revisión de límites de intentos, la prueba de expiración y el aprovisionamiento explícito del primer administrador. Las pruebas de permisos asignan y revocan roles únicamente sobre una cuenta temporal creada por el ensayo.
