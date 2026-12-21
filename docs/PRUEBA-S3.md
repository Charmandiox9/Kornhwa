# Ensayo local de SeaweedFS S3

Este ensayo valida el almacenamiento real de SeaweedFS desde el AWS SDK v3. La API local escucha en el puerto 4000. La API no expone rutas de prueba: se ejecuta por CLI con `pnpm --filter @kornhwa/api test:s3`.

1. Copia `.env.example` a `.env` y arranca `docker compose -p kornhwa -f compose.yaml up -d`.
2. Ejecuta `pnpm --filter @kornhwa/api test:s3` desde la raíz.
3. El cliente crea un bucket temporal de nombre aleatorio, escribe un objeto, exige HTTP 403 en lectura anónima, verifica metadatos y lectura completa, pide un rango parcial, lista con credenciales, inicia multipart, sube una parte de 5 MiB y aborta la carga. Después prueba un segundo abort y comprueba HTTP 404 tras eliminar el objeto.

El bucket no tiene lectura anónima configurada; la única identidad de desarrollo se define en `infra/seaweedfs/s3.json`. Los puertos de PostgreSQL, Redis, S3 y Mailpit están ligados a `127.0.0.1`. Las credenciales de `.env.example` son solo locales.

La prueba no crea objetos públicos ni comprueba políticas de producción, límites de tamaño, concurrencia, rendimiento, recuperación tras pérdida de volumen ni multipart completo. El cliente S3 usado para las operaciones está autenticado.
