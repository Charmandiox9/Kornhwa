package cl.didg.kornhwa.data.downloads

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.workDataOf
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

enum class DownloadState {
    QUEUED,
    DOWNLOADING,
    FAILED,
}

data class DownloadTaskStatus(
    val chapterId: String,
    val state: DownloadState,
    val progress: Int = 0,
    val error: String? = null,
)

class DownloadManager(context: Context) {
    private val workManager = WorkManager.getInstance(context.applicationContext)

    private val networkConstraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

    val activeDownloads: Flow<Map<String, DownloadTaskStatus>> =
        workManager.getWorkInfosByTagFlow(ChapterDownloadWorker.TAG_DOWNLOAD)
            .map { infos ->
                val result = linkedMapOf<String, DownloadTaskStatus>()
                for (info in infos) {
                    val chapterId = info.tags
                        .firstOrNull { it.startsWith(ChapterDownloadWorker.TAG_CHAPTER_PREFIX) }
                        ?.removePrefix(ChapterDownloadWorker.TAG_CHAPTER_PREFIX)
                        ?.takeIf { it.isNotBlank() }
                        ?: continue

                    val mapped = when (info.state) {
                        WorkInfo.State.ENQUEUED,
                        WorkInfo.State.BLOCKED,
                        -> DownloadTaskStatus(
                            chapterId = chapterId,
                            state = DownloadState.QUEUED,
                            progress = 0,
                        )

                        WorkInfo.State.RUNNING -> DownloadTaskStatus(
                            chapterId = chapterId,
                            state = DownloadState.DOWNLOADING,
                            progress = info.progress.getInt(ChapterDownloadWorker.KEY_PROGRESS, 0)
                                .coerceIn(0, 100),
                        )

                        WorkInfo.State.FAILED -> DownloadTaskStatus(
                            chapterId = chapterId,
                            state = DownloadState.FAILED,
                            progress = 0,
                            error = info.outputData.getString(ChapterDownloadWorker.KEY_ERROR),
                        )

                        WorkInfo.State.SUCCEEDED,
                        WorkInfo.State.CANCELLED,
                        -> null
                    }

                    if (mapped != null) {
                        val existing = result[chapterId]
                        if (existing == null || mapped.state == DownloadState.DOWNLOADING ||
                            (existing.state == DownloadState.FAILED && mapped.state == DownloadState.QUEUED)
                        ) {
                            result[chapterId] = mapped
                        }
                    }
                }
                result
            }

    fun enqueueChapter(chapterId: String) {
        if (chapterId.isBlank()) return
        val request = OneTimeWorkRequestBuilder<ChapterDownloadWorker>()
            .setConstraints(networkConstraints)
            .setInputData(workDataOf(ChapterDownloadWorker.KEY_CHAPTER_ID to chapterId))
            .addTag(ChapterDownloadWorker.TAG_DOWNLOAD)
            .addTag("${ChapterDownloadWorker.TAG_CHAPTER_PREFIX}$chapterId")
            .build()

        workManager.enqueueUniqueWork(
            ChapterDownloadWorker.uniqueWorkName(chapterId),
            ExistingWorkPolicy.KEEP,
            request,
        )
    }

    fun enqueueChapters(chapterIds: List<String>) {
        chapterIds.distinct().forEach { chapterId ->
            enqueueChapter(chapterId)
        }
    }

    fun cancelChapter(chapterId: String) {
        if (chapterId.isBlank()) return
        workManager.cancelUniqueWork(ChapterDownloadWorker.uniqueWorkName(chapterId))
    }

    fun retryChapter(chapterId: String) {
        if (chapterId.isBlank()) return
        val request = OneTimeWorkRequestBuilder<ChapterDownloadWorker>()
            .setConstraints(networkConstraints)
            .setInputData(workDataOf(ChapterDownloadWorker.KEY_CHAPTER_ID to chapterId))
            .addTag(ChapterDownloadWorker.TAG_DOWNLOAD)
            .addTag("${ChapterDownloadWorker.TAG_CHAPTER_PREFIX}$chapterId")
            .build()

        workManager.enqueueUniqueWork(
            ChapterDownloadWorker.uniqueWorkName(chapterId),
            ExistingWorkPolicy.REPLACE,
            request,
        )
    }
}
