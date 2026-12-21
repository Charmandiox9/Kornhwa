# API de Kornhwa

La aplicación NestJS se inicia en [main.ts](src/main.ts). Allí se configuran el proxy, el manejador de Better Auth y el prefijo `/api`. [AppModule](src/app.module.ts) reúne los módulos de dominio.

| Módulo                             | Responsabilidad                                                            |
| ---------------------------------- | -------------------------------------------------------------------------- |
| [auth](src/modules/auth)           | Better Auth, sesiones y correo de verificación y recuperación              |
| [identity](src/modules/identity)   | Perfil propio y comprobaciones de acceso a Estudio y administración        |
| [admin](src/modules/admin)         | Usuarios, roles, asignaciones, auditoría y diagnóstico de dependencias     |
| [catalog](src/modules/catalog)     | Consultas públicas de obras, géneros y capítulos                           |
| [library](src/modules/library)     | Colección personal, progreso y capítulos leídos                            |
| [studio](src/modules/studio)       | Obras, importaciones, orden de páginas, publicación, corrección y retirada |
| [media](src/modules/media)         | Acceso a portadas y páginas, incluida la autorización que consulta Nginx   |
| [downloads](src/modules/downloads) | Permiso de descarga y construcción del ZIP                                 |
| [health](src/modules/health)       | Señales de proceso vivo y disponibilidad del esquema                       |

## Dónde hacer cada cambio

- El archivo `*.module.ts` declara controladores, proveedores y dependencias. Cada controlador conserva las rutas, los parámetros y las cabeceras HTTP. Los servicios ejecutan los casos de uso y comprueban permisos y datos. Los archivos `*.dto.ts` describen contratos TypeScript. Validar también la entrada en ejecución.
- Para una nueva ruta protegida, importar `AuthModule` en el módulo correspondiente e inyectar `AuthService`. Obtener la sesión con `getSession` y comprobar el rol y la pertenencia en el servidor antes de operar.
- [DatabaseModule](src/infrastructure/database/database.module.ts) exporta una instancia compartida de Prisma para los servicios y Better Auth. El esquema y las migraciones siguen en [packages/database](../../packages/database/prisma).
- [Almacenamiento](src/infrastructure/storage) reúne el acceso a objetos S3, las portadas y la detección de formato. El procesamiento asíncrono sigue en el [worker](../worker/src).

## Estudio

El controlador delega en [WorksService](src/modules/studio/works.service.ts) y [ChaptersService](src/modules/studio/chapters.service.ts). [StudioAccessService](src/modules/studio/studio-access.service.ts) comprueba las asignaciones y vuelve a verificar los permisos en las escrituras transaccionales. El listado de obras y el detalle del capítulo leen páginas y estado de importación en una misma instantánea de PostgreSQL para evitar respuestas contradictorias si el worker termina durante la consulta.

La recepción multipart está en `uploads.ts`, la extracción de ZIP y CBZ en `archive.ts`, las validaciones de metadatos en `work.validation.ts` y la transformación de respuestas en `studio.mapper.ts`.

## Comprobaciones

Desde la raíz del repositorio, con las dependencias instaladas y el cliente Prisma generado, ejecutar `pnpm --filter @kornhwa/api typecheck`, `pnpm --filter @kornhwa/api test` y `pnpm --filter @kornhwa/api build`. La compilación limpia `dist` y conserva el punto de entrada `dist/main.js`.

Las pruebas unitarias viven junto al código. Las [integraciones de API](test) utilizan servicios locales y datos de prueba. Seguir la [guía de arranque](../../README.md) antes de ejecutar `pnpm test:auth`, `pnpm test:media`, `pnpm test:studio`, `pnpm test:library` y `pnpm test:phase5`. La comprobación aislada de objetos se ejecuta con `pnpm --filter @kornhwa/api test:s3`.
