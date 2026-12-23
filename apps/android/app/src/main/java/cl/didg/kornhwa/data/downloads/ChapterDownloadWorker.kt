package cl.didg.kornhwa.data.downloads

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import cl.didg.kornhwa.data.local.OfflineChapter
import cl.didg.kornhwa.data.local.OfflinePage
import cl.didg.kornhwa.data.local.OfflineStore
import cl.didg.kornhwa.data.local.SessionStore
import cl.didg.kornhwa.data.remote.ChapterReadResponse
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream

class ChapterDownloadWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        explicitNulls = false
    }

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val chapterId = inputData.getString(KEY_CHAPTER_ID)?.takeIf { it.isNotBlank() }
            ?: return@withContext Result.failure(workDataOf(KEY_ERROR to "Capítulo inválido."))

        val sessionStore = SessionStore(applicationContext)
        val offlineStore = OfflineStore.getInstance(applicationContext)
        val snapshot = sessionStore.getSnapshot()
        val token = snapshot.authToken
        val baseUrl = snapshot.baseUrl.trimEnd('/')

        if (token.isNullOrBlank()) {
            return@withContext Result.failure(
                workDataOf(KEY_ERROR to "Inicia sesión para descargar capítulos."),
            )
        }

        val tempDir = offlineStore.tempChapterDir(chapterId)
        val finalDir = offlineStore.chapterDir(chapterId)

        try {
            setProgress(workDataOf(KEY_PROGRESS to 2))

            // 1. Obtener metadatos del capítulo
            val metadataRequest = Request.Builder()
                .url("$baseUrl/api/catalog/chapters/$chapterId")
                .header("Authorization", "Bearer $token")
                .get()
                .build()

            val metadata = httpClient.newCall(metadataRequest).execute().use { response ->
                when (response.code) {
                    401 -> return@withContext Result.failure(
                        workDataOf(KEY_ERROR to "Sesión expirada. Inicia sesión de nuevo."),
                    )
                    403 -> return@withContext Result.failure(
                        workDataOf(KEY_ERROR to "No tienes permiso para descargar este capítulo."),
                    )
                    404 -> return@withContext Result.failure(
                        workDataOf(KEY_ERROR to "No se encontró el capítulo."),
                    )
                    in 200..299 -> {
                        val body = response.body?.string().orEmpty()
                        json.decodeFromString<ChapterReadResponse>(body)
                    }
                    else -> return@withContext Result.failure(
                        workDataOf(KEY_ERROR to "Error al consultar metadatos (${response.code})."),
                    )
                }
            }

            setProgress(workDataOf(KEY_PROGRESS to 10))

            // 2. Descargar ZIP autenticado
            val zipRequest = Request.Builder()
                .url("$baseUrl/api/downloads/chapters/$chapterId")
                .header("Authorization", "Bearer $token")
                .get()
                .build()

            if (tempDir.exists()) {
                tempDir.deleteRecursively()
            }
            tempDir.mkdirs()

            val canonicalTempDir = tempDir.canonicalFile
            var totalBytes = 0L
            var extractedCount = 0
            val expectedPages = metadata.pages.size.coerceAtLeast(1)

            httpClient.newCall(zipRequest).execute().use { response ->
                when (response.code) {
                    401 -> {
                        tempDir.deleteRecursively()
                        return@withContext Result.failure(
                            workDataOf(KEY_ERROR to "Sesión expirada. Inicia sesión de nuevo."),
                        )
                    }
                    403 -> {
                        tempDir.deleteRecursively()
                        return@withContext Result.failure(
                            workDataOf(KEY_ERROR to "Las descargas están deshabilitadas para esta obra."),
                        )
                    }
                    404 -> {
                        tempDir.deleteRecursively()
                        return@withContext Result.failure(
                            workDataOf(KEY_ERROR to "El archivo de descarga no está disponible."),
                        )
                    }
                    !in 200..299 -> {
                        tempDir.deleteRecursively()
                        return@withContext Result.failure(
                            workDataOf(KEY_ERROR to "Error al descargar el capítulo (${response.code})."),
                        )
                    }
                }

                val bodyStream = response.body?.byteStream()
                    ?: run {
                        tempDir.deleteRecursively()
                        return@withContext Result.failure(
                            workDataOf(KEY_ERROR to "La descarga llegó vacía."),
                        )
                    }

                val buffer = ByteArray(16 * 1024)
                ZipInputStream(bodyStream.buffered()).use { zip ->
                    while (true) {
                        val entry = zip.nextEntry ?: break
                        try {
                            if (entry.isDirectory) continue
                            val rawName = entry.name
                            if (rawName.contains("..") || rawName.startsWith("/") || rawName.startsWith("\\")) {
                                continue
                            }
                            val fileName = rawName.substringAfterLast('/').substringAfterLast('\\')
                            if (fileName.isBlank()) continue
                            val lower = fileName.lowercase()
                            val isSupportedImage = lower.endsWith(".webp") ||
                                lower.endsWith(".jpg") ||
                                lower.endsWith(".jpeg") ||
                                lower.endsWith(".png")
                            if (!isSupportedImage) continue

                            val outFile = File(canonicalTempDir, fileName)
                            if (!outFile.canonicalPath.startsWith(canonicalTempDir.path + File.separator)) {
                                continue
                            }

                            var entryBytes = 0L
                            FileOutputStream(outFile).use { fos ->
                                while (true) {
                                    val read = zip.read(buffer)
                                    if (read == -1) break
                                    fos.write(buffer, 0, read)
                                    entryBytes += read
                                }
                            }
                            totalBytes += entryBytes
                            extractedCount++

                            val pct = (10 + (extractedCount * 85) / expectedPages).coerceIn(10, 95)
                            setProgress(workDataOf(KEY_PROGRESS to pct))
                        } finally {
                            zip.closeEntry()
                        }
                    }
                }
            }

            // 3. Ordenar archivos por nombre natural
            val extractedFiles = tempDir.listFiles()
                ?.filter { it.isFile && it.length() > 0L }
                ?.sortedWith(NaturalFileNameComparator)
                .orEmpty()

            if (extractedFiles.isEmpty()) {
                tempDir.deleteRecursively()
                return@withContext Result.failure(
                    workDataOf(KEY_ERROR to "El paquete descargado no contiene imágenes válidas."),
                )
            }

            // 4. Mover atómicamente a la carpeta final
            if (finalDir.exists()) {
                finalDir.deleteRecursively()
            }
            finalDir.parentFile?.mkdirs()
            val moved = tempDir.renameTo(finalDir)
            if (!moved) {
                tempDir.copyRecursively(finalDir, overwrite = true)
                tempDir.deleteRecursively()
            }

            // 5. Emparejar archivos con metadatos de páginas
            val offlinePages = extractedFiles.mapIndexed { index, file ->
                val meta = metadata.pages.getOrNull(index)
                OfflinePage(
                    id = meta?.id ?: "${chapterId}_${index + 1}",
                    stableId = meta?.stableId ?: "${chapterId}_${index + 1}",
                    fileName = file.name,
                    width = meta?.width?.takeIf { it > 0 } ?: 800,
                    height = meta?.height?.takeIf { it > 0 } ?: 1200,
                )
            }

            val offlineChapter = OfflineChapter(
                chapterId = chapterId,
                workId = metadata.work.id,
                workTitle = metadata.work.title,
                workType = metadata.work.type,
                workCoverUrl = metadata.work.coverUrl,
                chapterNumber = metadata.number,
                chapterTitle = metadata.title,
                prevChapterId = metadata.prevChapterId,
                nextChapterId = metadata.nextChapterId,
                pages = offlinePages,
                totalBytes = totalBytes,
                downloadedAtEpochMs = System.currentTimeMillis(),
            )

            offlineStore.saveChapter(offlineChapter)
            setProgress(workDataOf(KEY_PROGRESS to 100))
            Result.success()
        } catch (e: CancellationException) {
            tempDir.deleteRecursively()
            throw e
        } catch (e: Exception) {
            tempDir.deleteRecursively()
            Result.failure(
                workDataOf(
                    KEY_ERROR to (e.localizedMessage ?: "No se pudo completar la descarga."),
                ),
            )
        }
    }

    companion object {
        const val KEY_CHAPTER_ID = "chapter_id"
        const val KEY_PROGRESS = "progress"
        const val KEY_ERROR = "error"
        const val TAG_DOWNLOAD = "kornhwa_download"
        const val TAG_CHAPTER_PREFIX = "chapter:"

        fun uniqueWorkName(chapterId: String): String = "download_chapter_$chapterId"
    }
}

private object NaturalFileNameComparator : Comparator<File> {
    private val chunkRegex = Regex("(\\d+|\\D+)")

    override fun compare(a: File, b: File): Int {
        val aParts = chunkRegex.findAll(a.name.lowercase()).map { it.value }.toList()
        val bParts = chunkRegex.findAll(b.name.lowercase()).map { it.value }.toList()
        val minLen = minOf(aParts.size, bParts.size)
        for (i in 0 until minLen) {
            val pa = aParts[i]
            val pb = bParts[i]
            val na = pa.toLongOrNull()
            val nb = pb.toLongOrNull()
            val cmp = if (na != null && nb != null) {
                na.compareTo(nb)
            } else {
                pa.compareTo(pb)
            }
            if (cmp != 0) return cmp
        }
        return aParts.size.compareTo(bParts.size)
    }
}
