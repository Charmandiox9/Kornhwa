package cl.didg.kornhwa.data.local

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File

@Serializable
data class OfflinePage(
    val id: String,
    val stableId: String,
    val fileName: String,
    val width: Int,
    val height: Int,
)

@Serializable
data class OfflineChapter(
    val chapterId: String,
    val workId: String,
    val workTitle: String,
    val workType: String,
    val workCoverUrl: String? = null,
    val chapterNumber: String,
    val chapterTitle: String? = null,
    val prevChapterId: String? = null,
    val nextChapterId: String? = null,
    val pages: List<OfflinePage>,
    val totalBytes: Long,
    val downloadedAtEpochMs: Long,
)

@Serializable
data class OfflineIndex(
    val chapters: List<OfflineChapter> = emptyList(),
)

class OfflineStore(context: Context) {
    private val appContext = context.applicationContext
    private val rootDir = File(appContext.filesDir, "offline")
    private val chaptersDir = File(rootDir, "chapters")
    private val indexFile = File(rootDir, "index.json")

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    private val mutex = Mutex()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _index = MutableStateFlow(OfflineIndex())
    val index: StateFlow<OfflineIndex> = _index.asStateFlow()

    init {
        scope.launch {
            reloadFromDisk()
        }
    }

    private suspend fun reloadFromDisk() {
        mutex.withLock {
            _index.value = readIndexLocked()
        }
    }

    private fun readIndexLocked(): OfflineIndex {
        if (!indexFile.exists()) return OfflineIndex()
        return runCatching {
            val raw = indexFile.readText(Charsets.UTF_8)
            json.decodeFromString<OfflineIndex>(raw)
        }.getOrDefault(OfflineIndex())
    }

    private fun writeIndexLocked(newIndex: OfflineIndex) {
        if (!rootDir.exists()) {
            rootDir.mkdirs()
        }
        val tmpFile = File(rootDir, "index.json.tmp")
        val serialized = json.encodeToString(newIndex)
        tmpFile.writeText(serialized, Charsets.UTF_8)
        if (!tmpFile.renameTo(indexFile)) {
            tmpFile.copyTo(indexFile, overwrite = true)
            tmpFile.delete()
        }
    }

    fun chapterDir(chapterId: String): File = File(chaptersDir, chapterId)

    fun tempChapterDir(chapterId: String): File = File(chaptersDir, "${chapterId}_tmp")

    fun getChapter(chapterId: String): OfflineChapter? {
        return _index.value.chapters.firstOrNull { it.chapterId == chapterId }
    }

    fun pageFile(chapterId: String, fileName: String): File {
        return File(chapterDir(chapterId), fileName)
    }

    fun areChapterFilesPresent(chapter: OfflineChapter): Boolean {
        if (chapter.pages.isEmpty()) return false
        return chapter.pages.all { page ->
            val file = pageFile(chapter.chapterId, page.fileName)
            file.exists() && file.isFile && file.length() > 0L
        }
    }

    suspend fun saveChapter(chapter: OfflineChapter) = withContext(Dispatchers.IO) {
        mutex.withLock {
            val current = readIndexLocked()
            val updatedChapters = current.chapters
                .filterNot { it.chapterId == chapter.chapterId } + chapter
            val updated = OfflineIndex(
                chapters = updatedChapters.sortedByDescending { it.downloadedAtEpochMs },
            )
            writeIndexLocked(updated)
            _index.value = updated
        }
    }

    suspend fun deleteChapter(chapterId: String) = withContext(Dispatchers.IO) {
        mutex.withLock {
            val dir = chapterDir(chapterId)
            if (dir.exists()) {
                dir.deleteRecursively()
            }
            val tmpDir = tempChapterDir(chapterId)
            if (tmpDir.exists()) {
                tmpDir.deleteRecursively()
            }
            val current = readIndexLocked()
            val updated = OfflineIndex(
                chapters = current.chapters.filterNot { it.chapterId == chapterId },
            )
            writeIndexLocked(updated)
            _index.value = updated
        }
    }

    suspend fun deleteWork(workId: String) = withContext(Dispatchers.IO) {
        mutex.withLock {
            val current = readIndexLocked()
            val toDelete = current.chapters.filter { it.workId == workId }
            toDelete.forEach { chapter ->
                val dir = chapterDir(chapter.chapterId)
                if (dir.exists()) {
                    dir.deleteRecursively()
                }
                val tmpDir = tempChapterDir(chapter.chapterId)
                if (tmpDir.exists()) {
                    tmpDir.deleteRecursively()
                }
            }
            val updated = OfflineIndex(
                chapters = current.chapters.filterNot { it.workId == workId },
            )
            writeIndexLocked(updated)
            _index.value = updated
        }
    }

    suspend fun clearAll() = withContext(Dispatchers.IO) {
        mutex.withLock {
            if (chaptersDir.exists()) {
                chaptersDir.deleteRecursively()
            }
            val updated = OfflineIndex()
            writeIndexLocked(updated)
            _index.value = updated
        }
    }

    companion object {
        @Volatile
        private var instance: OfflineStore? = null

        fun getInstance(context: Context): OfflineStore {
            return instance ?: synchronized(this) {
                instance ?: OfflineStore(context.applicationContext).also { instance = it }
            }
        }
    }
}
