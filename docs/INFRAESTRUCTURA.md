# Kornhwa · Despliegue en una VM

El entorno local utiliza PostgreSQL con Prisma, NestJS, Redis y SeaweedFS. Se verificó la entrega con y sin [Nginx multimedia](MEDIA.md). El despliegue en la VM con Coolify sigue pendiente.

## Servicios y red

```text
Navegador → HTTPS → proxy de Coolify
                      ├── /       → web (Next.js)
                      ├── /media/ → Nginx opcional → comprobación de publicación en NestJS
                      └── /api/*  → api (NestJS)
                                      ├── PostgreSQL ← worker
                                      ├── Redis / BullMQ → worker
                                      └── SeaweedFS S3 ← worker
```

- Mantener el prefijo /api al enrutar. El proxy de Coolify gestiona HTTPS para web, API y, si se habilita, la ruta multimedia. Mantener privados los puertos de datos, consolas y métricas.
- Tres aplicaciones en apps/web, apps/api y apps/worker. Compartir el esquema y cliente de Prisma entre API y trabajador, junto con contratos, tipos de trabajos y adaptador de objetos. El frontend consume la API y carece de credenciales de datos.
- PostgreSQL conserva usuarios, sesiones, roles, asignaciones, publicaciones, progreso y estado durable de las importaciones. Aplicar una vez por despliegue las migraciones revisadas con prisma migrate deploy antes de iniciar la nueva versión. Mantener compatibilidad con la anterior durante el cambio.
- Redis para BullMQ con volumen persistente, AOF, política noeviction y alertas de memoria. Añadir una instancia de caché independiente solo si las mediciones la justifican. Las sesiones y el progreso sobreviven a la pérdida de Redis.
- SMTP configurable para verificación y recuperación, con posibilidad de usar un servidor propio. Mailpit solo en desarrollo. Probar la entrega real antes de habilitar el registro público. Google queda fuera de las dependencias de arranque.

## Objetos, publicación y descarga

1. Probar SeaweedFS en un nodo con weed server -s3, credenciales explícitas y acceso anónimo bloqueado. Persistir volúmenes de datos y metadatos del master y del filer. Comenzar con un bucket privado y prefijos para originales, revisiones, temporales, miniaturas y descargas. Ajustar tamaño y crecimiento de volúmenes al disco disponible.
2. NestJS verifica rol y alcance vigentes, genera claves únicas y transmite la carga al prefijo temporal por streaming. Aplicar límites de bytes durante la transferencia y coordinar los límites y tiempos del proxy con los del estudio. Nunca aceptar una clave arbitraria del navegador.
3. Registrar la importación y su evento pendiente en una transacción de PostgreSQL. Un proceso despacha el evento a BullMQ y permite reconciliar trabajos perdidos. La cola transporta identificadores. El trabajador comprueba permisos actuales, procesa la revisión con límites de recursos y deduplica por trabajo y revisión.
4. El trabajador solo deja el borrador listo para revisar. Publicar requiere una petición autorizada en ese momento. Una revocación durante el procesamiento impide hacer visible el resultado. Registrar cambios de rol y publicación.
5. NestJS sirve las páginas de revisiones publicadas y comprueba la sesión y el permiso por obra para cada ZIP. Evitar cargar archivos completos en memoria. Medir latencia y consumo de la API para decidir si conviene separar la entrega de archivos.

## Ensayo de despliegue y recuperación

- Fijar versiones de imágenes y guardar secretos en Coolify. Configurar comprobaciones de salud, límites del trabajador y volúmenes persistentes. Probar que redesplegar conserva cuentas, cola y páginas.
- Validar con el cliente S3 las operaciones de escritura, consulta de metadatos, lectura parcial, borrado y cancelación de cargas multipartes. Verificar denegación anónima. Medir el espacio asignado al crear el bucket y subir un capítulo representativo.
- Una VM supone un punto único de fallo. Guardar copias diarias cifradas fuera del host, por ejemplo en otro equipo propio. Coordinar un punto de restauración coherente para PostgreSQL y SeaweedFS, guardar configuración y respaldar las claves por separado. Verificar restauración en una máquina limpia y reconstruir los trabajos pendientes desde PostgreSQL.
- Antes de dimensionar, medir CPU, RAM, espacio libre, crecimiento mensual, tiempo de conversión y transferencia con lecturas simultáneas. Definir alertas y reservar margen para temporales y ZIP. No se presupone alta disponibilidad.

## Referencias de operación

- [SeaweedFS y la interfaz S3](https://github.com/seaweedfs/seaweedfs/wiki/Amazon-S3-API)
- [Docker Compose en Coolify](https://coolify.io/docs/applications/builds/docker-compose)
- [BullMQ en producción](https://docs.bullmq.io/guide/going-to-production)
