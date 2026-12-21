# Distribución opcional de imágenes

Coolify conserva el dominio y HTTPS. El servicio de Compose llamado `media` solo distribuye imágenes y mantiene la caché de Nginx. PostgreSQL, SeaweedFS, los originales, los ZIP, la autenticación y el resto de la API quedan fuera de sus rutas públicas.

## Activación local

1. Con la API configurada como indica el [README](../README.md), ejecutar `docker compose --profile media up -d --wait`. El servicio escucha en 127.0.0.1:8088 y espera NestJS en el puerto 4000 del host.
2. Definir `MEDIA_ORIGIN=http://127.0.0.1:8088` en `apps/web/.env.local` o en el entorno del proceso web. Reiniciar Next.js. Si se usa Next compilado, definirlo antes de compilar.
3. Verificar con `pnpm test:media` y dos lecturas de `http://localhost:3000/media/demo/hero.webp`. La cabecera X-Media-Cache indica HIT cuando la imagen está almacenada. La prueba de integración usa una obra temporal en la base de desarrollo y un objeto en el bucket privado local.
4. Para volver al modo directo, quitar MEDIA_ORIGIN, reiniciar Next.js y ejecutar `docker compose --profile media stop media`. Una configuración que apunta a un servicio apagado provocará errores. No se activa una ruta alternativa tras un rechazo de permisos.

## Contrato

| URL estable | Sin Nginx | Con Nginx |
|---|---|---|
| /media/demo/{nombre}.webp | Archivos estáticos de Next | Directorio de muestras montado en solo lectura mediante un servidor interno |
| /media/pages/{id} | NestJS consulta Prisma y transmite el WebP desde SeaweedFS | Nginx comprueba el estado por subsolicitud a NestJS antes de cada lectura. Solo obtiene el objeto del origen en ausencia de copia |

El identificador de una página es el de la fila por revisión. El identificador estable de progreso tiene otro propósito. Las páginas publicadas deben ser inmutables. Al corregir se crea otra revisión, con nuevas URL. Se deniega el acceso a revisiones antiguas, capítulos retirados, obras ocultas y borradores. Si la API no responde, las páginas protegidas por la comprobación dejan de servirse.

La caché de disco admite hasta 512 MiB, cinco minutos de vigencia e inactividad máxima de una hora. El navegador debe revalidar. Los dos tipos de rutas solo aceptan GET y HEAD sin parámetros. Las cookies y cabeceras de autorización del usuario no se reenvían al origen de imágenes. El volumen de caché es prescindible y se excluye de las copias de seguridad.

## VM con Coolify

El Compose del repositorio está destinado a desarrollo. Al preparar producción, enrutar /media/ hacia media:8080 si está habilitado, /api/ hacia api:4000 y el resto a la web. Usar MEDIA_API_HOST=api:4000 en la red privada, configurar API_ORIGIN para Next y montar el directorio de muestras solo si se desea conservarlas. Configurar el proxy para no almacenar las respuestas de la API. Reemplazar credenciales locales y verificar controles de acceso desde la VM antes de abrir el servicio.

Referencias de configuración en [perfiles de Compose](https://docs.docker.com/compose/how-tos/profiles/) y [proxy HTTP de Nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html).
