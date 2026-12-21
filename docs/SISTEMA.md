# Kornhwa · Definición del sistema v0.2

**Propuesta para revisión.** El objetivo de la primera versión es que un publicador publique un capítulo ordenado y un lector lo encuentre, lo guarde, lo lea y pueda retomarlo desde otro dispositivo. Interfaz en español, prioridad móvil y contenido alojado por Kornhwa.

## 1. Alcance y acceso

| Acción | Visitante | Lector registrado | Publicador | Administrador |
|---|---|---|---|---|
| Buscar, ver fichas y leer publicaciones | Sí | Sí | Sí | Sí |
| Progreso | Dispositivo | Cuenta | Cuenta | Cuenta |
| Mis manhwas, perfil y descargas habilitadas | No | Sí | Sí | Sí |
| Crear obras y publicar capítulos | No | No | Obras asignadas o propias | Todas |
| Asignar roles, retirar cualquier publicación y revisar auditoría | No | No | No | Sí |

Toda cuenta nueva empieza como lector. El administrador inicial se provisiona explícitamente en el entorno. Solo administración concede o revoca el rol de publicador. El alcance propuesto permite crear obras y gestionar o retirar las propias y las asignadas mientras conserve el rol y la autorización. No hay grupos de publicación en el MVP. Las descargas requieren autorización por obra y están desactivadas por defecto. El catálogo incluye manga, manhwa, manhua y cómic. «Mis manhwas» abarca los cuatro formatos.

Quedan para versiones posteriores los comentarios, puntuaciones, recomendaciones personalizadas, pagos, aplicaciones nativas, publicación abierta, traducciones paralelas y lectura sin conexión dentro de la web.

## 2. Mapa de páginas

| Ruta | Contenido y acciones principales |
|---|---|
| / | Inicio con destacado editorial, continuar leyendo si hay historial, novedades y acceso al catálogo |
| /biblioteca | Catálogo público con buscador por título o alias, filtros de formato, género y estado editorial, orden alfabético o por actualización, paginación |
| /ultimos | Capítulos por fecha de publicación descendente. Alternar entre todo y obras en seguimiento al iniciar sesión |
| /obra/[slug] | Portada, título, autoría, sinopsis, géneros, estado, guardar, empezar o continuar, últimos capítulos y lista completa con búsqueda y orden reversible |
| /leer/[slug]/[capituloId] | Lector sin navegación global, selector de capítulos, modo, avance y descarga cuando corresponda |
| /mis-manhwas | Colección privada con pestañas por estado, conteos, búsqueda y acción para retomar |
| /ingresar, /registro, /recuperar, /restablecer | Correo y contraseña, verificación por enlace, recuperación y retorno a la página original |
| /perfil | Alias, avatar, preferencias de lectura, historial privado, gestionar sesiones, cerrar sesión y eliminar cuenta |
| /estudio | Obras asignadas, borradores, estado de procesamiento, incidencias y reintentos |
| /estudio/obras/nueva, /estudio/obras/[id] | Crear o modificar metadatos, portada, permiso de descarga y capítulos |
| /estudio/obras/[id]/capitulos/[idCapitulo] | Importar, ordenar, previsualizar, publicar, corregir o retirar. Usar nuevo para iniciar un borrador |
| /admin | Usuarios, roles, asignaciones, revisión de publicaciones y registro de acciones |
| /privacidad, /terminos, /contacto | Información de cuenta, condiciones y canal para reportar incidencias de contenido |

Conservar filtros y paginación en la URL. Al volver de una ficha restaurar la posición del catálogo. Ofrecer acceso a la biblioteca desde una colección vacía y limpiar filtros cuando no haya resultados. Distinguir recurso inexistente, falta de acceso y error temporal con reintento.

## 3. Reglas de lectura y colección

- **Obra** con título, alias opcionales, autoría, idioma, sinopsis, portada, tipo, géneros y estado editorial (en emisión, finalizada, en pausa o cancelada). Una edición en español por obra en la primera versión. Advertir sobre títulos similares y admitir homónimos con identificador distinto.
- **Capítulo** con número decimal único por obra, título opcional y posición editorial explícita para especiales. El primer capítulo se determina por orden editorial. Las novedades se ordenan por primera publicación y desempate por ID. Corregir una errata conserva la fecha.
- **Colección** con una entrada por usuario y obra. Guardar propone Pendiente. Se puede elegir Siguiendo, Pendiente, Terminado, En pausa o Abandonado y cambiar libremente. Leer no cambia el estado elegido. Quitar de la colección conserva el historial. Una nueva publicación mantiene Terminado hasta que el lector decida cambiarlo.
- **Progreso** separado de la colección. Guardar capítulo, página estable y posición relativa al detener el desplazamiento y al salir. Conservar capítulos leídos aparte del último punto visitado. Al llegar al final registrar el capítulo como leído, sin declarar terminada la obra. Releer permite retroceder.
- **Sincronización** mediante versión de progreso. Ante dos escrituras sobre la misma versión, la segunda recibe un conflicto y permite elegir qué posición conservar. Al iniciar sesión ofrecer importar el historial local sin sobrescribir avances existentes automáticamente.
- **Lector** vertical continuo por defecto para manhwa y manhua, paginado para manga y cómic. Permitir cambiar modo, dirección horizontal y ancho. Flechas, gestos y botones equivalentes. Precargar páginas cercanas, reservar su altura y reintentar una imagen sin reiniciar el capítulo.
- **Privacidad** del perfil e historial por defecto. Al eliminar la cuenta, revocar sesiones y borrar datos personales de lectura. Transferir las obras editoriales a administración y desvincular los datos personales de auditoría.
- **Descarga** de un capítulo por ZIP con imágenes numeradas en orden de lectura. Informar tamaño y estado de preparación. Retirar una publicación impide emitir enlaces nuevos. Los archivos ya descargados permanecen en el dispositivo.

## 4. Estudio editorial

1. Elegir o crear obra. Definir número y título del capítulo. Guardar como borrador privado.
2. Importar un PDF o un lote de JPG, PNG o WebP. Límites iniciales para validar con muestras reales de prueba: 150 MB por lote, 15 MB por imagen, 200 páginas y 40 megapíxeles por imagen procesada. Indicar el límite antes de iniciar.
3. Validar contenido real y dimensiones. Rechazar PDF protegido, ilegible o fuera de límites. Conservar el orden del PDF y ordenar imágenes naturalmente (1, 2, 10). Respetar orientación. Señalar páginas vacías o repetidas para revisión manual.
4. Mostrar progreso por archivo. Tras una interrupción, recuperar el borrador y reintentar los fallos. No exponer archivos incompletos. Mostrar miniaturas numeradas, arrastre, botones de desplazamiento, envío a posición, eliminar, reemplazar y deshacer. Guardar el orden explícito con control de versión.
5. Previsualizar en el lector y confirmar obra, número, número de páginas y autorización para publicar. Impedir publicación si faltan páginas, hay posiciones repetidas o el número ya existe.
6. Publicar la revisión completa en una transacción. Una corrección crea una nueva revisión mientras la anterior sigue legible. Conservar la página del lector por ID si sigue presente y ofrecer la posición válida más cercana si fue eliminada.

Estados de revisión de capítulo: borrador → procesando → listo para revisar → publicado → retirado. Un fallo de procesamiento permite reintentar desde fallido. La obra pasa de borrador a publicada con su primer capítulo y puede retirarse con todos sus capítulos. Los derivados temporales sin referencia se limpian tras 24 horas.

## 5. Diseño visual y navegación

Referencias aportadas para explorar patrones de catálogo y lectura: [ManhwaWeb](https://manhwaweb.com), [YupManga](https://www.yupmanga.com) y [Lector Ikigai](https://lectorikigai.aplikando.com). Identidad original y portadas propias o autorizadas.

- **Dirección visual** oscura y editorial, protagonismo de portadas 2:3 y tipografía clara. Logotipo Kornhwa con una K inspirada en páginas abiertas. Fondo #101014, superficie #1B1B22, texto #F5F5FA, secundario #B8B8C7, acento #B69AFF y botón primario #6941C6 con texto blanco. Usar icono y texto para los estados.
- **Sistema** con Manrope para títulos e Inter para cuerpo, tamaños base 16 px y metadatos 14 px. Espaciado en múltiplos de 4 px, radios de 8 a 12 px. Iconos Lucide. Ancho máximo 1280 px. Catálogo de 2, 4 o 6 columnas según espacio disponible.
- **Escritorio** con marca, Inicio, Biblioteca, Últimos, Mis manhwas, búsqueda y cuenta. Estudio y administración dentro de cuenta según permisos. En móvil, barra inferior con Inicio, Biblioteca, Últimos y Mi lista. Búsqueda y perfil arriba. Ocultar ambas barras durante la lectura.
- **Inicio** con un destacado estático, sin rotación automática. Continuar leyendo tiene prioridad para lectores recurrentes. Las novedades muestran portada, título, capítulo y tiempo desde publicación. Abrir la portada lleva a la obra y el número lleva al lector.
- **Accesibilidad** con objetivo WCAG 2.2 AA, foco visible, controles táctiles de 44 px, reducción de movimiento, diálogo con retorno de foco y alternativas al arrastre. Verificar contraste y zoom antes de aceptar diseños.

### Bocetos de estructura

```text
Inicio · escritorio
[Kornhwa] Inicio  Biblioteca  Últimos  Mis manhwas    [Buscar] [Perfil]
[Obra destacada · sinopsis · Leer · Guardar          | Ilustración   ]
Continuar leyendo                                          Ver historial
[Portada · Cap. 8 · pág. 6] [Portada · Cap. 2 · pág. 3] [...]
Últimos capítulos                                            Ver todos
[Portada]  [Portada]  [Portada]  [Portada]  [Portada]  [Portada]
[Título ]  [Título ]  [Título ]  [Título ]  [Título ]  [Título ]

Lector · móvil                Estudio · escritorio
[Volver] [Cap. 8 ▾] [Ajustes]  [Obra / capítulo]      [Borrador guardado]
[                          ]  [Importar PDF o imágenes] [Previsualizar]
[       Página actual      ]  [01 ↔] [02 ↔] [03 ↔] [04 ↔] [05 ↔]
[                          ]  [Mover a…] [Quitar] [Deshacer]
[Anterior] [6/24] [Siguiente]  [Validación y avisos]          [Publicar]
```

## 6. Arquitectura de referencia

Ver [despliegue y almacenamiento](INFRAESTRUCTURA.md) para el diseño de la VM y sus pruebas.

| Capa | Elección y motivo |
|---|---|
| Aplicación | Next.js App Router, React y TypeScript estricto. Renderizado de catálogo en servidor y componentes interactivos para lector y estudio |
| Interfaz | Tailwind CSS con variables de diseño, Radix UI para diálogos y menús, Lucide y dnd-kit para ordenación |
| Backend | NestJS sobre Node.js LTS, API REST y OpenAPI. Monolito modular de cuentas, catálogo, lectura y publicación. Next.js consume la API |
| Identidad | Correo y contraseña, verificación y recuperación vía SMTP configurable y autohospedable. Better Auth en NestJS con sesiones en PostgreSQL como propuesta técnica. Google queda como opción futura, sin dependencia para registrarse o iniciar sesión |
| Datos | PostgreSQL con Prisma ORM, migraciones y restricciones transaccionales. Búsqueda por título normalizado y alias |
| Archivos | SeaweedFS privado mediante API S3. NestJS autoriza y transmite los archivos por streaming |
| Procesamiento | BullMQ sobre Redis persistente y proceso Node separado. PDF.js y canvas para rasterizar, Sharp para orientación, miniaturas y optimización. ZIP por streaming |
| Desarrollo | Monorepo pnpm y Turborepo. Docker Compose con PostgreSQL, Redis, SeaweedFS y Mailpit local. Producción en una VM con Coolify |
| Calidad | ESLint, Prettier, Vitest, Testing Library, Playwright y comprobación de tipos en CI |

### Datos y contratos

- Identidad con usuarios, sesiones, verificaciones y asignaciones editoriales por obra. Catálogo con obras, alias, géneros, capítulos, revisiones y páginas. Cada página guarda clave privada de objeto, dimensiones, bytes, posición e ID estable.
- Colección y progreso únicos por usuario y obra. Historial de lectura por usuario y capítulo. Trabajos de importación y descarga con clave de idempotencia. Auditoría de cambios de rol, publicación y retirada.
- Lectura pública mediante GET /api/works, /api/works/{slug}, /api/latest y /api/chapters/{id}. Colección mediante PUT o DELETE /api/me/library/{workId}. Progreso mediante PUT /api/me/progress/{workId}.
- Estudio mediante POST /api/studio/works, POST /api/studio/works/{id}/chapters, POST /api/studio/revisions/{id}/imports, PUT /api/studio/revisions/{id}/pages y POST /api/studio/revisions/{id}/publish. Descargas mediante POST /api/chapters/{id}/downloads. Consultar tareas con GET /api/jobs/{id} comprobando titularidad.
- Listados paginados, fechas UTC, errores con código estable y detalle por campo. Conflictos devuelven 409 y tareas asíncronas 202. No almacenar URLs temporales como identificadores.

### Operación y controles

- Comprobar rol, asignación y estado de publicación antes de servir archivos. La lectura pública solo recibe derivados de revisiones publicadas. Los enlaces de descarga de la API caducan en cinco minutos como máximo y requieren una sesión vigente. Sesiones con cookies seguras en producción, protección CSRF y límites por cuenta e IP.
- Procesar archivos en un entorno aislado, sin acceso general a la red, con recursos y tiempo acotados. Reintentos idempotentes. Reutilizar ZIP por revisión durante 24 horas y limitar inicialmente a una preparación simultánea por usuario.
- Medir errores, tiempo de importación, cola, almacenamiento y tráfico. Estimar el coste mensual con capítulos por mes × tamaño medio almacenado, más lecturas y descargas × bytes transferidos. Definir presupuesto y alertas antes de abrir el servicio.
- Copias diarias de base de datos, copias externas de objetos y metadatos y ensayo de restauración antes de producción. Objetivos iniciales de recuperación de 24 horas de datos como máximo y restauración en 4 horas. Validarlos en la VM de destino.
