# Kornhwa Android (Fase M1)

Aplicación móvil nativa de Kornhwa construida con **Kotlin**, **Jetpack Compose** y **Material 3**.

## Requisitos

- **Android Studio** (instalado en `D:\Program Files\Android`).
- **Android SDK 35** (Android 15) y **JDK 17** (incluido con Android Studio).

## Cómo abrir el proyecto

1. Abre **Android Studio**.
2. Selecciona **Open** y elige la carpeta `apps/android` dentro de este repositorio.
3. Espera a que termine la sincronización de Gradle (`Gradle Sync`).
   - Si Android Studio indica que falta **Android SDK 35**, acéptalo desde **Settings → Languages & Frameworks → Android SDK** y selecciona **API 35**.
   - Si Gradle solicita el wrapper o una versión de JDK, elige el **JetBrains Runtime (JDK 17+)** en **Settings → Build, Execution, Deployment → Build Tools → Gradle**.

## Compilar el APK de prueba

Desde Android Studio:

- Menú **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
- El APK de depuración se genera en `apps/android/app/build/outputs/apk/debug/app-debug.apk`.

También puedes ejecutar la app directamente en un emulador o dispositivo físico con **Run (`Shift+F10`)**.

## Servidor y pruebas locales

- Por defecto la app se conecta a `https://kornhwa.didg.cl`.
- Para apuntar a un entorno local en tu red LAN (por ejemplo `http://192.168.1.50:3000`), abre la pestaña **Perfil → Servidor**, escribe la URL y pulsa **Aplicar servidor**.
- El manifiesto habilita `usesCleartextTraffic="true"` únicamente para facilitar pruebas locales sobre HTTP.

## Alcance de la Fase M1

- **Inicio**: carrusel de destacados, últimos capítulos y recién agregados.
- **Catálogo**: búsqueda por texto, filtros por tipo (`Todos`, `Manga`, `Manhwa`, `Manhua`, `Cómic`) y grilla de 2 columnas.
- **Detalle de obra**: portada, metadatos, géneros, sinopsis y lista de capítulos publicados (el lector nativo vertical llega en la Fase M2; mientras tanto ofrece abrir el capítulo en el navegador).
- **Biblioteca**: colección del usuario autenticado (`/api/library/collection`) con filtro por estado.
- **Perfil**: inicio/cierre de sesión, selector de servidor y preferencia **Mostrar contenido para adultos (+18)** conectada a `PATCH /api/me` (`X-Kornhwa: account`).
