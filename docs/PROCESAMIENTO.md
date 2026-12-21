# Procesamiento de capítulos (fase 1)

Paquete privado `@kornhwa/worker`, separado del transporte de cola/almacenamiento. `processPdf` conserva páginas PDF; `processImages` ordena nombres naturalmente (`1, 2, 10`). Ambos generan WebP de lectura y miniatura por página en el directorio destino. Cada página se escribe secuencialmente para acotar memoria; el directorio debe ser temporal y solo hacerse visible cuando el trabajo completo termine.

Límites iniciales replican la propuesta: 150 MiB por lote, 15 MiB por imagen, 200 páginas y 40 MP por página. Sharp aplica orientación EXIF antes de codificar. PDF protegido, roto o no renderizable e imágenes inválidas producen `ProcessingError` con códigos `LIMIT` o `INVALID`; formatos no admitidos por el decodificador se reportan inválidos. El llamador debe borrar salidas temporales tras fallo y gestionar permisos/reintentos. No se implementan identidad, almacenamiento S3, cola ni publicación.

## Validación reproducible

Desde la raíz, tras incorporar el workspace e instalar sus dependencias: `pnpm --filter @kornhwa/worker build`, `typecheck`, `test` y `bench`. El benchmark crea PNG y un PDF local sintético (sin contenido de terceros), mide duración, delta RSS y tamaño total de lectura+miniaturas. La memoria reportada es RSS observado en el proceso, no un límite máximo de contenedor; la cantidad de páginas del PDF de ejemplo es una y las imágenes son doce de 900×1400, por lo que no sustituyen muestras representativas.

La suite cubre orden natural, salida WebP, lote vacío, tamaño excedido e imagen corrupta. Faltan ensayos con PDF cifrado, multipágina, rotación, megapíxeles límite y lote representativo. No se reportan mediciones hasta poder instalar `@napi-rs/canvas` de forma coordinada.

## Medición local

Ejecución en Windows, Node/pnpm del entorno de desarrollo, benchmark sintético generado por `pnpm --filter @kornhwa/worker bench`:

| Entrada | Páginas | Tiempo | Delta RSS | Salida WebP total |
|---|---:|---:|---:|---:|
| 12 PNG de 900×1400 | 12 | 1716.5 ms | 4,923,392 B | 31,464 B |
| PDF sintético de una página | 1 | 932.4 ms | 203,718,656 B | 2,524 B |

RSS pico observado por muestreo cada 10 ms en la corrida: 519,438,336 B. El delta RSS del PDF incluye la inicialización de PDF.js y no representa memoria por página; se debe repetir con PDFs de hasta 200 páginas y medir en un proceso de trabajador limpio antes de dimensionar producción. Las cifras dependen de CPU, sistema, compilación nativa y contenido sintético.

Build y typecheck terminaron sin errores. Tests: 4 aprobados, 0 fallidos. El test inicial encontró un bloqueo EBUSY al eliminar WebP después de inspeccionarlo desde Sharp en Windows; ahora se inspecciona desde buffer y pasa.


## Ensayo integrado con ilustraciones

Con `pnpm test:web`, Chromium genera un PDF de seis páginas a partir de las portadas. En Windows, el PDF de 4 074 360 bytes se convirtió en 2551 ms y produjo 679 448 bytes de páginas WebP. Las seis imágenes independientes se convirtieron en 533 ms y produjeron 489 828 bytes. Estos tamaños excluyen miniaturas. El proceso conjunto alcanzó 563 584 KiB de RSS máximo.

Dos versiones de @napi-rs/canvas impedían renderizar imágenes incrustadas. Se alineó el trabajador con la versión 1.2.1 de canvas usada por PDF.js y se verificaron las seis páginas en ambas entradas. Las pruebas sintéticas anteriores corresponden al ensayo preliminar.