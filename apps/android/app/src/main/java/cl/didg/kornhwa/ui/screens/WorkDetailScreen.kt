package cl.didg.kornhwa.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.BookmarkAdd
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cl.didg.kornhwa.data.downloads.DownloadManager
import cl.didg.kornhwa.data.downloads.DownloadState
import cl.didg.kornhwa.data.downloads.DownloadTaskStatus
import cl.didg.kornhwa.data.local.OfflineStore
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.data.remote.ChapterSummaryDto
import cl.didg.kornhwa.data.remote.UpsertCollectionRequest
import cl.didg.kornhwa.data.remote.UpsertRatingRequest
import cl.didg.kornhwa.data.remote.WorkCardDto
import cl.didg.kornhwa.data.remote.WorkDetailDto
import cl.didg.kornhwa.data.remote.WorkReadingStateDto
import cl.didg.kornhwa.ui.components.EmptyState
import cl.didg.kornhwa.ui.components.ErrorState
import cl.didg.kornhwa.ui.components.LoadingState
import cl.didg.kornhwa.ui.components.WorkCoverImage
import cl.didg.kornhwa.ui.components.WorkPosterCard
import cl.didg.kornhwa.ui.components.formatWorkStatus
import cl.didg.kornhwa.ui.components.formatWorkType
import cl.didg.kornhwa.ui.components.isAdultRating
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Canvas
import cl.didg.kornhwa.ui.theme.Danger
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Success
import cl.didg.kornhwa.ui.theme.Surface
import cl.didg.kornhwa.ui.theme.SurfaceRaised
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private val collectionStatusOptions = listOf(
    "FOLLOWING" to "Siguiendo",
    "READING" to "Leyendo",
    "PENDING" to "Pendiente",
    "COMPLETED" to "Terminado",
    "ON_HOLD" to "En pausa",
    "DROPPED" to "Abandonado",
)

private fun labelForCollectionStatus(status: String?): String? {
    val key = status?.trim()?.uppercase().orEmpty()
    return collectionStatusOptions.firstOrNull { it.first == key }?.second
}

private data class WorkDetailUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val detail: WorkDetailDto? = null,
    val chapters: List<ChapterSummaryDto> = emptyList(),
    val related: List<WorkCardDto> = emptyList(),
    val workState: WorkReadingStateDto? = null,
    val collectionStatus: String? = null,
    val isFavorite: Boolean = false,
    val userRating: Int? = null,
)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun WorkDetailScreen(
    apiClient: ApiClient,
    baseUrl: String,
    workId: String,
    isAuthenticated: Boolean,
    offlineStore: OfflineStore,
    downloadManager: DownloadManager,
    onBack: () -> Unit,
    onOpenChapter: (String) -> Unit,
    onGoToLogin: () -> Unit,
    onWorkClick: (String) -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf(WorkDetailUiState()) }
    var selectedOfflineChapter by remember { mutableStateOf<ChapterSummaryDto?>(null) }
    var showCollectionSheet by remember { mutableStateOf(false) }
    var showRatingDialog by remember { mutableStateOf(false) }
    var isUpdatingAction by remember { mutableStateOf(false) }

    val offlineIndex by offlineStore.index.collectAsStateWithLifecycle()
    val offlineChapterIds = remember(offlineIndex) {
        offlineIndex.chapters.map { it.chapterId }.toSet()
    }
    val activeDownloads by downloadManager.activeDownloads.collectAsStateWithLifecycle(
        initialValue = emptyMap(),
    )

    suspend fun refreshUserWorkState() {
        if (!isAuthenticated) return
        runCatching { apiClient.api().libraryWorkState(workId) }
            .onSuccess { ws ->
                state = state.copy(
                    workState = ws,
                    collectionStatus = ws.collection?.status ?: state.collectionStatus,
                )
            }
    }

    suspend fun loadWork() {
        state = state.copy(isLoading = true, error = null)
        runCatching {
            coroutineScope {
                val detailDeferred = async { apiClient.api().workDetail(workId) }
                val chaptersDeferred = async {
                    apiClient.api().workChapters(id = workId, order = "desc", limit = 100)
                }
                val relatedDeferred = async {
                    runCatching { apiClient.api().relatedWorks(id = workId, limit = 6).items }
                        .getOrDefault(emptyList())
                }
                val workStateDeferred = if (isAuthenticated) {
                    async { runCatching { apiClient.api().libraryWorkState(workId) }.getOrNull() }
                } else {
                    null
                }
                val organizerDeferred = if (isAuthenticated) {
                    async { runCatching { apiClient.api().libraryOrganizer(workId) }.getOrNull() }
                } else {
                    null
                }

                val workState = workStateDeferred?.await()
                val organizer = organizerDeferred?.await()
                WorkDetailUiState(
                    isLoading = false,
                    detail = detailDeferred.await(),
                    chapters = chaptersDeferred.await().items,
                    related = relatedDeferred.await(),
                    workState = workState,
                    collectionStatus = workState?.collection?.status,
                    isFavorite = organizer?.favorite ?: false,
                    userRating = organizer?.rating,
                )
            }
        }.onSuccess { loaded ->
            state = loaded
        }.onFailure { err ->
            state = state.copy(
                isLoading = false,
                error = err.localizedMessage ?: "No se pudo cargar la ficha de la obra.",
            )
        }
    }

    LaunchedEffect(baseUrl, workId, isAuthenticated) {
        loadWork()
    }

    val readChapterIds = remember(state.workState) {
        state.workState?.readChapterIds?.toSet().orEmpty()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Canvas),
    ) {
        TopAppBar(
            title = {
                Text(
                    text = state.detail?.title ?: "Detalle",
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                        contentDescription = "Volver",
                        tint = Ink,
                    )
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(
                containerColor = Canvas,
                titleContentColor = Ink,
            ),
        )

        when {
            state.isLoading -> LoadingState("Cargando obra…")
            state.error != null -> ErrorState(
                message = state.error.orEmpty(),
                onRetry = { scope.launch { loadWork() } },
            )
            state.detail == null -> EmptyState(
                title = "Obra no disponible",
                description = "No encontramos los datos de esta obra.",
                actionLabel = "Volver",
                onAction = onBack,
            )
            else -> {
                val detail = state.detail!!
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 28.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            WorkCoverImage(
                                baseUrl = baseUrl,
                                coverPath = detail.coverUrl,
                                contentDescription = detail.title,
                                modifier = Modifier
                                    .width(126.dp)
                                    .aspectRatio(0.72f),
                            )
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    text = detail.title,
                                    style = MaterialTheme.typography.titleLarge,
                                    color = Ink,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MetadataPill(text = formatWorkType(detail.type), highlighted = true)
                                    MetadataPill(text = formatWorkStatus(detail.status))
                                    if (isAdultRating(detail.contentRating)) {
                                        MetadataPill(text = "+18", isDanger = true)
                                    }
                                }
                                if (!detail.author.isNullOrBlank()) {
                                    Text(
                                        text = "Autor: ${detail.author}",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = Muted,
                                    )
                                }
                                if (!detail.artist.isNullOrBlank() && detail.artist != detail.author) {
                                    Text(
                                        text = "Artista: ${detail.artist}",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = Muted,
                                    )
                                }
                                if (!detail.demography.isNullOrBlank()) {
                                    Text(
                                        text = "Demografía: ${detail.demography}",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = Muted,
                                    )
                                }
                                Text(
                                    text = "${detail.chapterCount} capítulos publicados",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = Accent,
                                )
                            }
                        }
                    }

                    if (isAuthenticated) {
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                val statusLabel = labelForCollectionStatus(state.collectionStatus)
                                OutlinedButton(
                                    onClick = { showCollectionSheet = true },
                                    enabled = !isUpdatingAction,
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(
                                        1.dp,
                                        if (statusLabel != null) Primary.copy(alpha = 0.7f) else Line,
                                    ),
                                    colors = ButtonDefaults.outlinedButtonColors(
                                        containerColor = if (statusLabel != null) Primary.copy(alpha = 0.16f) else Surface,
                                        contentColor = if (statusLabel != null) Accent else Ink,
                                    ),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Icon(
                                        imageVector = if (statusLabel != null) {
                                            Icons.Rounded.Bookmark
                                        } else {
                                            Icons.Outlined.BookmarkAdd
                                        },
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = statusLabel ?: "Guardar en biblioteca",
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        style = MaterialTheme.typography.labelLarge,
                                    )
                                }

                                OutlinedButton(
                                    onClick = {
                                        if (isUpdatingAction) return@OutlinedButton
                                        val nextFav = !state.isFavorite
                                        state = state.copy(isFavorite = nextFav)
                                        scope.launch {
                                            isUpdatingAction = true
                                            runCatching {
                                                if (nextFav) {
                                                    apiClient.api().addFavorite(workId)
                                                } else {
                                                    apiClient.api().removeFavorite(workId)
                                                }
                                            }.onFailure {
                                                state = state.copy(isFavorite = !nextFav)
                                            }
                                            isUpdatingAction = false
                                        }
                                    },
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(
                                        1.dp,
                                        if (state.isFavorite) Danger.copy(alpha = 0.65f) else Line,
                                    ),
                                    colors = ButtonDefaults.outlinedButtonColors(
                                        containerColor = if (state.isFavorite) Danger.copy(alpha = 0.14f) else Surface,
                                        contentColor = if (state.isFavorite) Danger else Muted,
                                    ),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                                ) {
                                    Icon(
                                        imageVector = if (state.isFavorite) {
                                            Icons.Rounded.Favorite
                                        } else {
                                            Icons.Outlined.FavoriteBorder
                                        },
                                        contentDescription = if (state.isFavorite) "Quitar de favoritos" else "Marcar favorito",
                                        modifier = Modifier.size(18.dp),
                                    )
                                }

                                OutlinedButton(
                                    onClick = { showRatingDialog = true },
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(
                                        1.dp,
                                        if (state.userRating != null) Accent.copy(alpha = 0.65f) else Line,
                                    ),
                                    colors = ButtonDefaults.outlinedButtonColors(
                                        containerColor = if (state.userRating != null) Accent.copy(alpha = 0.14f) else Surface,
                                        contentColor = if (state.userRating != null) Accent else Ink,
                                    ),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                                ) {
                                    Icon(
                                        imageVector = if (state.userRating != null) {
                                            Icons.Rounded.Star
                                        } else {
                                            Icons.Outlined.StarOutline
                                        },
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = state.userRating?.toString() ?: "Valorar",
                                        style = MaterialTheme.typography.labelLarge,
                                    )
                                }
                            }
                        }
                    }

                    if (detail.genres.isNotEmpty()) {
                        item {
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                detail.genres.forEach { genre ->
                                    MetadataPill(text = genre)
                                }
                            }
                        }
                    }

                    if (!detail.synopsis.isNullOrBlank()) {
                        item {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(Surface)
                                    .border(1.dp, Line, RoundedCornerShape(12.dp))
                                    .padding(14.dp),
                            ) {
                                Text(
                                    text = "Sinopsis",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = Ink,
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = detail.synopsis,
                                    style = MaterialTheme.typography.bodyLarge,
                                    color = Muted,
                                )
                            }
                        }
                    }

                    if (state.chapters.isNotEmpty()) {
                        item {
                            val firstChapter = state.chapters.last()
                            val resumeChapter = if (isAuthenticated) {
                                state.workState?.savedChapter ?: state.workState?.nextUnreadChapter
                            } else {
                                null
                            }
                            val targetChapterId = resumeChapter?.id ?: firstChapter.id
                            val primaryButtonLabel = if (resumeChapter != null) {
                                "Continuar Cap. ${resumeChapter.number}"
                            } else {
                                "Leer capítulo ${firstChapter.number}"
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(
                                    onClick = { onOpenChapter(targetChapterId) },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = Primary,
                                        contentColor = Ink,
                                    ),
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(48.dp),
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.MenuBook,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(text = primaryButtonLabel)
                                }

                                if (detail.downloadsEnabled) {
                                    if (isAuthenticated) {
                                        val pendingChapterIds = state.chapters
                                            .map { it.id }
                                            .filterNot { it in offlineChapterIds }
                                        val allDownloaded = pendingChapterIds.isEmpty()

                                        OutlinedButton(
                                            onClick = {
                                                if (!allDownloaded) {
                                                    downloadManager.enqueueChapters(pendingChapterIds)
                                                }
                                            },
                                            enabled = !allDownloaded,
                                            shape = RoundedCornerShape(10.dp),
                                            border = BorderStroke(
                                                1.dp,
                                                if (allDownloaded) Success.copy(alpha = 0.5f) else Line,
                                            ),
                                            colors = ButtonDefaults.outlinedButtonColors(
                                                contentColor = Ink,
                                                disabledContentColor = Success,
                                            ),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height(46.dp),
                                        ) {
                                            Icon(
                                                imageVector = if (allDownloaded) {
                                                    Icons.Rounded.CheckCircle
                                                } else {
                                                    Icons.Rounded.Download
                                                },
                                                contentDescription = null,
                                                modifier = Modifier.size(18.dp),
                                            )
                                            Spacer(modifier = Modifier.width(8.dp))
                                            Text(
                                                text = if (allDownloaded) {
                                                    "Obra descargada"
                                                } else {
                                                    "Descargar obra (${pendingChapterIds.size})"
                                                },
                                            )
                                        }
                                    } else {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(RoundedCornerShape(10.dp))
                                                .background(Surface)
                                                .border(1.dp, Line, RoundedCornerShape(10.dp))
                                                .padding(horizontal = 12.dp, vertical = 10.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.Lock,
                                                contentDescription = null,
                                                tint = Accent,
                                                modifier = Modifier.size(18.dp),
                                            )
                                            Text(
                                                text = "Inicia sesión para descargar capítulos o la obra completa.",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = Muted,
                                                modifier = Modifier.weight(1f),
                                            )
                                            TextButton(
                                                onClick = onGoToLogin,
                                                colors = ButtonDefaults.textButtonColors(contentColor = Accent),
                                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                            ) {
                                                Text(
                                                    text = "Iniciar sesión",
                                                    style = MaterialTheme.typography.labelMedium.copy(
                                                        fontWeight = FontWeight.SemiBold,
                                                    ),
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    item {
                        Text(
                            text = "Capítulos (${state.chapters.size})",
                            style = MaterialTheme.typography.titleMedium,
                            color = Ink,
                        )
                    }

                    if (state.chapters.isEmpty()) {
                        item {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(Surface)
                                    .border(1.dp, Line, RoundedCornerShape(12.dp))
                                    .padding(20.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = "Aún no hay capítulos publicados.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Muted,
                                )
                            }
                        }
                    } else {
                        items(state.chapters, key = { it.id }) { chapter ->
                            val isDownloaded = chapter.id in offlineChapterIds
                            val isRead = chapter.id in readChapterIds
                            val taskStatus = activeDownloads[chapter.id]
                            ChapterRow(
                                chapter = chapter,
                                showDownloadAction = detail.downloadsEnabled && isAuthenticated,
                                showReadMenu = isAuthenticated,
                                isRead = isRead,
                                isDownloaded = isDownloaded,
                                taskStatus = taskStatus,
                                onClick = { onOpenChapter(chapter.id) },
                                onDownloadClick = {
                                    when {
                                        isDownloaded -> selectedOfflineChapter = chapter
                                        taskStatus?.state == DownloadState.QUEUED ||
                                            taskStatus?.state == DownloadState.DOWNLOADING -> {
                                            downloadManager.cancelChapter(chapter.id)
                                        }
                                        taskStatus?.state == DownloadState.FAILED -> {
                                            downloadManager.retryChapter(chapter.id)
                                        }
                                        else -> downloadManager.enqueueChapter(chapter.id)
                                    }
                                },
                                onToggleRead = {
                                    scope.launch {
                                        runCatching {
                                            if (isRead) {
                                                apiClient.api().unmarkChapterRead(chapter.id)
                                            } else {
                                                apiClient.api().markChapterRead(chapter.id)
                                            }
                                        }.onSuccess {
                                            refreshUserWorkState()
                                        }
                                    }
                                },
                                onMarkReadUpTo = {
                                    scope.launch {
                                        runCatching {
                                            apiClient.api().markChaptersReadUpTo(chapter.id)
                                        }.onSuccess {
                                            refreshUserWorkState()
                                        }
                                    }
                                },
                            )
                        }
                    }

                    if (state.related.isNotEmpty()) {
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "Obras relacionadas",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = Ink,
                                )
                                LazyRow(
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    items(state.related, key = { "related-${it.id}" }) { work ->
                                        WorkPosterCard(
                                            baseUrl = baseUrl,
                                            title = work.title,
                                            coverPath = work.coverUrl,
                                            type = work.type,
                                            subtitle = "${work.chapterCount} cap.",
                                            contentRating = work.contentRating,
                                            onClick = { onWorkClick(work.id) },
                                            modifier = Modifier.width(132.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCollectionSheet) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { showCollectionSheet = false },
            sheetState = sheetState,
            containerColor = SurfaceRaised,
            contentColor = Ink,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = "Estado en mi biblioteca",
                    style = MaterialTheme.typography.titleMedium,
                    color = Ink,
                    modifier = Modifier.padding(bottom = 6.dp),
                )
                collectionStatusOptions.forEach { (statusKey, label) ->
                    val selected = state.collectionStatus?.uppercase() == statusKey
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (selected) Primary.copy(alpha = 0.2f) else Surface)
                            .border(
                                1.dp,
                                if (selected) Primary.copy(alpha = 0.55f) else Line,
                                RoundedCornerShape(10.dp),
                            )
                            .clickable {
                                showCollectionSheet = false
                                val previous = state.collectionStatus
                                state = state.copy(collectionStatus = statusKey)
                                scope.launch {
                                    isUpdatingAction = true
                                    runCatching {
                                        apiClient.api().upsertCollection(
                                            workId = workId,
                                            body = UpsertCollectionRequest(status = statusKey),
                                        )
                                    }.onFailure {
                                        state = state.copy(collectionStatus = previous)
                                    }
                                    isUpdatingAction = false
                                }
                            }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = label,
                            style = MaterialTheme.typography.bodyLarge.copy(
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                            ),
                            color = if (selected) Accent else Ink,
                        )
                        if (selected) {
                            Icon(
                                imageVector = Icons.Rounded.Check,
                                contentDescription = null,
                                tint = Accent,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                }
                if (state.collectionStatus != null) {
                    Spacer(modifier = Modifier.height(6.dp))
                    TextButton(
                        onClick = {
                            showCollectionSheet = false
                            val previous = state.collectionStatus
                            state = state.copy(collectionStatus = null)
                            scope.launch {
                                isUpdatingAction = true
                                runCatching {
                                    apiClient.api().removeCollection(workId)
                                }.onFailure {
                                    state = state.copy(collectionStatus = previous)
                                }
                                isUpdatingAction = false
                            }
                        },
                        colors = ButtonDefaults.textButtonColors(contentColor = Danger),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.DeleteOutline,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp),
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(text = "Quitar de mi biblioteca")
                    }
                }
            }
        }
    }

    if (showRatingDialog) {
        AlertDialog(
            onDismissRequest = { showRatingDialog = false },
            containerColor = SurfaceRaised,
            titleContentColor = Ink,
            textContentColor = Muted,
            title = { Text("Valorar esta obra") },
            text = {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = if (state.userRating != null) {
                            "Tu valoración actual: ${state.userRating} de 5"
                        } else {
                            "Elige una puntuación de 1 a 5 estrellas"
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = Muted,
                    )
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        (1..5).forEach { score ->
                            val filled = (state.userRating ?: 0) >= score
                            IconButton(
                                onClick = {
                                    showRatingDialog = false
                                    val previous = state.userRating
                                    state = state.copy(userRating = score)
                                    scope.launch {
                                        runCatching {
                                            apiClient.api().upsertRating(
                                                workId = workId,
                                                body = UpsertRatingRequest(score = score),
                                            )
                                        }.onFailure {
                                            state = state.copy(userRating = previous)
                                        }
                                    }
                                },
                            ) {
                                Icon(
                                    imageVector = if (filled) Icons.Rounded.Star else Icons.Outlined.StarOutline,
                                    contentDescription = "$score estrellas",
                                    tint = if (filled) Accent else Muted,
                                    modifier = Modifier.size(32.dp),
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = { showRatingDialog = false },
                    colors = ButtonDefaults.textButtonColors(contentColor = Ink),
                ) {
                    Text("Cerrar")
                }
            },
            dismissButton = {
                if (state.userRating != null) {
                    TextButton(
                        onClick = {
                            showRatingDialog = false
                            val previous = state.userRating
                            state = state.copy(userRating = null)
                            scope.launch {
                                runCatching { apiClient.api().removeRating(workId) }
                                    .onFailure { state = state.copy(userRating = previous) }
                            }
                        },
                        colors = ButtonDefaults.textButtonColors(contentColor = Danger),
                    ) {
                        Text("Quitar valoración")
                    }
                }
            },
        )
    }

    val offlineDialogChapter = selectedOfflineChapter
    if (offlineDialogChapter != null) {
        AlertDialog(
            onDismissRequest = { selectedOfflineChapter = null },
            containerColor = SurfaceRaised,
            titleContentColor = Ink,
            textContentColor = Muted,
            title = { Text("Capítulo ${offlineDialogChapter.number} descargado") },
            text = {
                Text("Este capítulo está guardado en el dispositivo y listo para leer sin conexión.")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        selectedOfflineChapter = null
                        onOpenChapter(offlineDialogChapter.id)
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = Accent),
                ) {
                    Text("Leer offline")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        selectedOfflineChapter = null
                        scope.launch { offlineStore.deleteChapter(offlineDialogChapter.id) }
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = Danger),
                ) {
                    Text("Eliminar")
                }
            },
        )
    }
}

@Composable
private fun MetadataPill(
    text: String,
    highlighted: Boolean = false,
    isDanger: Boolean = false,
) {
    val bg = when {
        isDanger -> Danger.copy(alpha = 0.2f)
        highlighted -> Primary.copy(alpha = 0.22f)
        else -> SurfaceRaised
    }
    val textColor = when {
        isDanger -> Danger
        highlighted -> Accent
        else -> Muted
    }
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(bg)
            .border(1.dp, if (highlighted) Primary.copy(alpha = 0.45f) else Line, RoundedCornerShape(8.dp))
            .padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelSmall.copy(
                fontWeight = if (isDanger || highlighted) FontWeight.SemiBold else FontWeight.Medium,
            ),
            color = textColor,
        )
    }
}

@Composable
private fun ChapterRow(
    chapter: ChapterSummaryDto,
    showDownloadAction: Boolean,
    showReadMenu: Boolean,
    isRead: Boolean,
    isDownloaded: Boolean,
    taskStatus: DownloadTaskStatus?,
    onClick: () -> Unit,
    onDownloadClick: () -> Unit,
    onToggleRead: () -> Unit,
    onMarkReadUpTo: () -> Unit,
) {
    var menuExpanded by remember { mutableStateOf(false) }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(Surface)
            .border(1.dp, Line, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(start = 14.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = "Capítulo ${chapter.number}",
                    style = MaterialTheme.typography.titleSmall,
                    color = if (isRead) Muted else Ink,
                )
                if (isRead) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = "Leído",
                        tint = Success,
                        modifier = Modifier.size(15.dp),
                    )
                }
            }
            if (!chapter.title.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(2.dp))
                Text(
                    text = chapter.title,
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (showDownloadAction) {
                IconButton(onClick = onDownloadClick) {
                    when {
                        isDownloaded -> Icon(
                            imageVector = Icons.Rounded.CheckCircle,
                            contentDescription = "Capítulo descargado",
                            tint = Success,
                            modifier = Modifier.size(20.dp),
                        )

                        taskStatus?.state == DownloadState.DOWNLOADING -> {
                            if (taskStatus.progress > 0) {
                                CircularProgressIndicator(
                                    progress = { (taskStatus.progress / 100f).coerceIn(0f, 1f) },
                                    color = Accent,
                                    trackColor = SurfaceRaised,
                                    strokeWidth = 2.5.dp,
                                    modifier = Modifier.size(20.dp),
                                )
                            } else {
                                CircularProgressIndicator(
                                    color = Accent,
                                    trackColor = SurfaceRaised,
                                    strokeWidth = 2.5.dp,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        }

                        taskStatus?.state == DownloadState.QUEUED -> {
                            CircularProgressIndicator(
                                color = Muted,
                                trackColor = SurfaceRaised,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(20.dp),
                            )
                        }

                        taskStatus?.state == DownloadState.FAILED -> Icon(
                            imageVector = Icons.Rounded.Download,
                            contentDescription = "Reintentar descarga",
                            tint = Danger,
                            modifier = Modifier.size(20.dp),
                        )

                        else -> Icon(
                            imageVector = Icons.Rounded.Download,
                            contentDescription = "Descargar capítulo",
                            tint = Muted,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }
            }
            if (showReadMenu) {
                Box {
                    IconButton(onClick = { menuExpanded = true }) {
                        Icon(
                            imageVector = Icons.Rounded.MoreVert,
                            contentDescription = "Opciones del capítulo",
                            tint = Muted,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                    DropdownMenu(
                        expanded = menuExpanded,
                        onDismissRequest = { menuExpanded = false },
                        containerColor = SurfaceRaised,
                    ) {
                        DropdownMenuItem(
                            text = {
                                Text(
                                    text = if (isRead) "Marcar como no leído" else "Marcar como leído",
                                    color = Ink,
                                )
                            },
                            onClick = {
                                menuExpanded = false
                                onToggleRead()
                            },
                        )
                        DropdownMenuItem(
                            text = {
                                Text(
                                    text = "Marcar leídos hasta aquí",
                                    color = Ink,
                                )
                            },
                            onClick = {
                                menuExpanded = false
                                onMarkReadUpTo()
                            },
                        )
                    }
                }
            } else {
                Icon(
                    imageVector = Icons.Outlined.MenuBook,
                    contentDescription = "Leer capítulo",
                    tint = Accent,
                    modifier = Modifier
                        .padding(end = 8.dp)
                        .size(20.dp),
                )
            }
        }
    }
}
