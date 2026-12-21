# Fase 4 · Contrato de catálogo, lector y seguimiento

Sin cambios de esquema Prisma: se reutilizan `Collection`, `ReadingProgress`, `ReadChapter` y `Page.stableId`. Todos los errores devuelven `{ message: string }` en español. Las mutaciones de `/api/library` exigen sesión verificada y `Origin` igual al origen de `BETTER_AUTH_URL` o cabecera `X-Kornhwa: library` (si `Origin` no viene presente), sin habilitar CORS.

## Catálogo público (`/api/catalog`)

Sin sesión obligatoria. Todas las respuestas usan `Cache-Control: no-store`. Solo exponen obras con `status NOT IN ('DRAFT', 'WITHDRAWN')` y capítulos con `status = 'PUBLISHED'` y `currentRevision.status = 'PUBLISHED'` y `pageCount > 0` pertenecientes a la obra visible.

- **`GET /api/catalog`**: acepta query params opcionales:
  - `q` (búsqueda insensible a mayúsculas en `title` o `author`).
  - `type` (`MANGA` | `MANHWA` | `MANHUA` | `COMIC`).
  - `genre` (nombre exacto de género).
  - `status` (`ONGOING` | `COMPLETED` | `HIATUS` | `CANCELLED`).
  Devuelve `WorkSummary[]`:
  `{ id, title, author: string | null, synopsis, type, status, genres: string[], downloadsEnabled: boolean, cover: string, chapters: [{ id, title: string | null, number: string, publishedAt: string, editorialOrder: number }] }`.
- **`GET /api/catalog/genres`**: devuelve `string[]` ordenado alfabéticamente con los géneros presentes en obras visibles con capítulos publicados.
- **`GET /api/catalog/works/:id`**: devuelve `WorkSummary` para una obra visible con al menos un capítulo publicado, o `404` (`"Esta obra no está disponible."`).
- **`GET /api/catalog/chapters/:id`**: devuelve:
  `{ id, title: string | null, number: string, publishedAt: string, editorialOrder: number, work: { id, title, type }, prevChapterId: string | null, nextChapterId: string | null, pages: [{ id, stableId, width, height }] }`.
  - `prevChapterId` y `nextChapterId` se calculan sobre los capítulos publicados de la misma obra ordenados por `editorialOrder ASC`.
  - `id` es `Page.id` (para `/media/pages/:id`). `stableId` es `Page.stableId` (para `ReadingProgress.pageId`).

## Biblioteca personal (`/api/library`)

Todos los endpoints exigen sesión autenticada (`401` si no hay sesión) y aíslan estrictamente los datos por `userId` de la sesión (`never` aceptar `userId` desde body/query).

### Colección (`Collection`)

Estados válidos (`CollectionStatus`): `FOLLOWING`, `PENDING`, `COMPLETED`, `ON_HOLD`, `DROPPED`.

- **`GET /api/library/collection`**: devuelve `CollectionEntry[]`:
  `{ workId, status, updatedAt, work: { id, title, type, status, cover: string | null, latestChapter: { id, number, title, publishedAt } | null }, progress: { chapterId, pageId, position: string, version: number, updatedAt } | null }`.
  - Solo devuelve obras visibles (si una obra fue retirada, se omite de la lista sin borrar el registro).
  - Si `progress` existe, se adjunta aunque el usuario no tenga colección todavía? No: este endpoint lista filas de `Collection` del usuario, enriquecidas con su `progress`.
- **`GET /api/library/works/:workId`**: devuelve `{ collection: { status, updatedAt } | null, progress: { chapterId, pageId, position: string, version: number, updatedAt } | null, readChapterIds: string[] }` para el usuario actual. Permite hidratar la ficha y el lector en una sola petición.
- **`PUT /api/library/collection/:workId`**: JSON `{ status: CollectionStatus }`. Valida que la obra exista y no esté en `DRAFT`/`WITHDRAWN` (`404`). Hace upsert por `(userId, workId)` y devuelve `{ workId, status, updatedAt }`.
- **`DELETE /api/library/collection/:workId`**: elimina solo la fila de `Collection` del usuario (NO borra `ReadingProgress` ni `ReadChapter`). Idempotente: devuelve `{ removed: true }`.

### Progreso de lectura (`ReadingProgress`)

- **`PUT /api/library/progress/:workId`**: JSON `{ chapterId: string, pageId: string, position: number, version: number }`.
  - `pageId` es el `Page.stableId` (no `Page.id`).
  - `position` debe estar entre `0` y `1`.
  - Verifica que el capítulo esté publicado y pertenezca a `workId`, y que exista una página con `stableId === pageId` en su revisión publicada (`404` si no).
  - Control de concurrencia optimista:
    - Si no existe fila previa: `version` debe ser `0`; se crea con `version: 1`.
    - Si existe fila previa con `existing.version !== version`: devuelve **`409`** con `{ message: "Tu progreso cambió en otro dispositivo.", current: { chapterId, pageId, position, version, updatedAt } }`.
    - Si coincide: actualiza e incrementa `version` en 1.
  - Devuelve `{ workId, chapterId, pageId, position: string, version: number, updatedAt }`.

### Capítulos leídos (`ReadChapter`)

- **`POST /api/library/read/:chapterId`**: verifica que el capítulo esté publicado (`404`), hace upsert de `(userId, chapterId)` y devuelve `{ chapterId, read: true }`.
- **`DELETE /api/library/read/:chapterId`**: elimina `(userId, chapterId)` si existe (idempotente) y devuelve `{ chapterId, read: false }`.

## Etiquetas de interfaz (español)

| Enum | Etiqueta UI |
|---|---|
| `FOLLOWING` | Siguiendo |
| `PENDING` | Pendiente |
| `COMPLETED` | Terminado |
| `ON_HOLD` | En pausa |
| `DROPPED` | Abandonado |
| `ONGOING` | En curso |
| `HIATUS` | En pausa |
| `CANCELLED` | Cancelado |
| `MANHWA` | Manhwa |
| `MANHUA` | Manhua |
| `MANGA` | Manga |
| `COMIC` | Cómic |

## Rutas web

- `#inicio`, `#biblioteca`, `#ultimos`: usan `/api/catalog` con filtros reales por tipo, género, estado y búsqueda.
- `#serie/{workId}`: ficha real con estado en `Mis manhwas`, progreso (`Continuar capítulo X`), capítulos con marca de leído.
- `#publicado/{chapterId}`: lector continuo y por páginas, navegación por teclado (`ArrowLeft`/`ArrowRight`/`Escape`), capítulo anterior y siguiente, reanudación automática por `stableId`, guardado de progreso con manejo de `409` y marcado de capítulo leído.
- `#mis-manhwas`: colección persistente filtrable por estado para usuarios autenticados (con aviso de iniciar sesión para visitantes), mostrando que quitar de la lista conserva el progreso.
