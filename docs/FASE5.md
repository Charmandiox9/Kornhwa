# Fase 5 · Contrato de descargas, perfil y administración

Sin cambios de esquema Prisma: se reutilizan `User`, `UserRole`, `WorkAssignment`, `Work.downloadsEnabled`, `Chapter`, `ChapterRevision`, `Page` y `AuditEvent`. Todos los errores devuelven `{ message: string }` en español. Todas las respuestas usan `Cache-Control: no-store`.

Para mutaciones (`PATCH`, `POST`, `DELETE`) exigir `Origin` igual al origen de `BETTER_AUTH_URL` o cabecera `X-Kornhwa: account` / `X-Kornhwa: admin` cuando `Origin` no está presente, sin habilitar CORS.

## Descargas (`/api/downloads`)

- **`GET /api/downloads/chapters/:chapterId`**:
  - Exige sesión autenticada (`401` `"Inicia sesión para descargar capítulos."`).
  - Verifica que el capítulo esté `PUBLISHED`, su `currentRevision` esté `PUBLISHED` con `pageCount > 0`, y su obra no esté en `DRAFT`/`WITHDRAWN` (`404` `"Este capítulo no está disponible."`).
  - Verifica `work.downloadsEnabled === true` (`403` `"Las descargas están deshabilitadas para esta obra."`).
  - Descarga cada página desde S3 (SeaweedFS) en `position ASC`, genera un archivo **ZIP (método STORE)** con nombres `001.webp`, `002.webp`, etc.
  - Responde `200` con `Content-Type: application/zip`, `Content-Disposition: attachment; filename="<slug>-cap-<number>.zip"` y `Cache-Control: no-store`.
  - Registra `AuditEvent` con `action: "CHAPTER_DOWNLOADED"`, `subjectType: "CHAPTER"`, `subjectId: chapterId`, `actorId: user.id`.

## Edición de perfil (`/api/me`)

- **`PATCH /api/me`**: JSON `{ name: string }`.
  - Exige sesión y origen válido (`X-Kornhwa: account`).
  - Valida que `name` recortado tenga entre 1 y 80 caracteres (`400`).
  - Actualiza `user.name` en PostgreSQL y registra `AuditEvent` (`action: "PROFILE_UPDATED"`, `subjectType: "USER"`, `subjectId: user.id`).
  - Devuelve `{ id, email, name, roles }` con roles actualizados desde PostgreSQL (`["READER"]` si no hay roles explícitos).

## Administración (`/api/admin`)

Todos los endpoints exigen sesión verificada (`401`) y rol `ADMIN` (`403` `"Se requiere permiso de administrador."`) consultado en PostgreSQL en cada petición.

- **`GET /api/admin/users`**: devuelve `AdminUser[]`:
  `{ id, email, name, emailVerified, createdAt, roles: Role[], assignedWorkIds: string[] }` ordenado por `createdAt DESC`.
- **`POST /api/admin/users/:id/roles`**: JSON `{ role: "PUBLISHER" | "ADMIN" }`.
  - Verifica que el usuario exista (`404`), hace upsert de `UserRole`, registra `AuditEvent` (`action: "ROLE_GRANTED"`, `subjectType: "USER"`, `subjectId: id`, `metadata: { role }`).
  - Devuelve `{ userId: id, roles: Role[] }`.
- **`DELETE /api/admin/users/:id/roles/:role`**:
  - Solo acepta `PUBLISHER` o `ADMIN` (`400`).
  - Impide que un administrador se quite a sí mismo su propio rol `ADMIN` (`409` `"No puedes quitarte tu propio rol de administrador."`).
  - Borra `UserRole` si existe, registra `AuditEvent` (`action: "ROLE_REVOKED"`, `subjectType: "USER"`, `subjectId: id`, `metadata: { role }`).
  - Devuelve `{ userId: id, roles: Role[] }`.
- **`GET /api/admin/works`**: devuelve `AdminWork[]`:
  `{ id, title, type, status, downloadsEnabled, assignedUserIds: string[] }` ordenado por `updatedAt DESC`.
- **`POST /api/admin/works/:workId/assignments`**: JSON `{ userId: string }`.
  - Verifica que la obra y el usuario existan (`404`), hace upsert en `WorkAssignment`, registra `AuditEvent` (`action: "WORK_ASSIGNED"`, `subjectType: "WORK"`, `subjectId: workId`, `metadata: { userId }`).
  - Devuelve `{ workId, assignedUserIds: string[] }`.
- **`DELETE /api/admin/works/:workId/assignments/:userId`**:
  - Elimina la asignación si existe, registra `AuditEvent` (`action: "WORK_UNASSIGNED"`, `subjectType: "WORK"`, `subjectId: workId`, `metadata: { userId }`).
  - Devuelve `{ workId, assignedUserIds: string[] }`.
- **`GET /api/admin/audit`**: query params opcionales `action` y `limit` (por defecto `50`, máximo `100`).
  - Devuelve `{ id, action, subjectType, subjectId, metadata, createdAt, actor: { id, email, name } | null }[]` ordenado por `createdAt DESC`.

## Rutas y controles web

- **`#perfil`**: muestra el nombre editable (`PATCH /api/me`), correo, roles en español y enlace a `#admin` si tiene rol `ADMIN`.
- **`#admin`**: panel accesible solo para `ADMIN` con pestañas **Usuarios y roles**, **Asignaciones** y **Auditoría**.
- **`#serie/{workId}`** y **`#publicado/{chapterId}`**: si `downloadsEnabled === true` y hay sesión, muestra botón/enlace de descarga ZIP hacia `/api/downloads/chapters/:chapterId`. Si no está habilitado, no muestra un botón decorativo.
