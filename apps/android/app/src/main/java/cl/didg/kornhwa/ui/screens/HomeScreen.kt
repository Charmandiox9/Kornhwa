package cl.didg.kornhwa.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.data.remote.HistoryItemDto
import cl.didg.kornhwa.data.remote.LatestChapterDto
import cl.didg.kornhwa.data.remote.WorkCardDto
import cl.didg.kornhwa.ui.components.EmptyState
import cl.didg.kornhwa.ui.components.ErrorState
import cl.didg.kornhwa.ui.components.LoadingState
import cl.didg.kornhwa.ui.components.WorkCoverImage
import cl.didg.kornhwa.ui.components.WorkPosterCard
import cl.didg.kornhwa.ui.components.formatWorkType
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Danger
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Surface
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private data class HomeUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val featured: List<WorkCardDto> = emptyList(),
    val latest: List<LatestChapterDto> = emptyList(),
    val recent: List<WorkCardDto> = emptyList(),
    val continueReading: List<HistoryItemDto> = emptyList(),
    val recommendations: List<WorkCardDto> = emptyList(),
    val unreadNotifications: Int = 0,
)

@Composable
fun HomeScreen(
    apiClient: ApiClient,
    baseUrl: String,
    refreshKey: Int,
    onWorkClick: (String) -> Unit,
    onOpenChapter: (String) -> Unit,
    isAuthenticated: Boolean = false,
    onOpenNotifications: () -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf(HomeUiState()) }

    suspend fun loadHome() {
        state = state.copy(isLoading = true, error = null)
        runCatching {
            coroutineScope {
                val featuredDeferred = async {
                    apiClient.api().catalogSummary(featured = "true", limit = 10)
                }
                val latestDeferred = async {
                    apiClient.api().catalogLatest(limit = 12)
                }
                val recentDeferred = async {
                    apiClient.api().catalogSummary(sort = "new", limit = 12)
                }
                val historyDeferred = if (isAuthenticated) {
                    async {
                        runCatching { apiClient.api().libraryHistory(limit = 24).items }
                            .getOrElse { emptyList() }
                    }
                } else {
                    null
                }
                val recommendationsDeferred = if (isAuthenticated) {
                    async {
                        runCatching { apiClient.api().libraryRecommendations(limit = 8).items }
                            .getOrElse { emptyList() }
                    }
                } else {
                    null
                }
                val unreadDeferred = if (isAuthenticated) {
                    async {
                        runCatching { apiClient.api().libraryNotifications(limit = 1).unread }
                            .getOrDefault(0)
                    }
                } else {
                    null
                }

                val dedupedHistory = historyDeferred?.await()
                    ?.distinctBy { it.work.id }
                    ?.take(6)
                    .orEmpty()

                HomeUiState(
                    isLoading = false,
                    featured = featuredDeferred.await().items,
                    latest = latestDeferred.await().items,
                    recent = recentDeferred.await().items,
                    continueReading = dedupedHistory,
                    recommendations = recommendationsDeferred?.await().orEmpty(),
                    unreadNotifications = unreadDeferred?.await() ?: 0,
                )
            }
        }.onSuccess { loaded ->
            state = loaded
        }.onFailure { err ->
            state = state.copy(
                isLoading = false,
                error = err.localizedMessage ?: "Revisa tu conexión e inténtalo nuevamente.",
            )
        }
    }

    LaunchedEffect(baseUrl, refreshKey, isAuthenticated) {
        loadHome()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 8.dp, top = 16.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Kornhwa",
                    style = MaterialTheme.typography.headlineMedium,
                    color = Ink,
                )
                Text(
                    text = "Explora manga, manhwa y cómic",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (isAuthenticated) {
                    IconButton(onClick = onOpenNotifications) {
                        BadgedBox(
                            badge = {
                                if (state.unreadNotifications > 0) {
                                    Badge(
                                        containerColor = Danger,
                                        contentColor = Ink,
                                    ) {
                                        val label = if (state.unreadNotifications > 99) {
                                            "99+"
                                        } else {
                                            state.unreadNotifications.toString()
                                        }
                                        Text(text = label)
                                    }
                                }
                            },
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Notifications,
                                contentDescription = "Notificaciones",
                                tint = Ink,
                            )
                        }
                    }
                }
                IconButton(onClick = { scope.launch { loadHome() } }) {
                    Icon(
                        imageVector = Icons.Outlined.Refresh,
                        contentDescription = "Actualizar inicio",
                        tint = Muted,
                    )
                }
            }
        }

        when {
            state.isLoading -> LoadingState("Cargando novedades…")
            state.error != null -> ErrorState(
                message = state.error.orEmpty(),
                onRetry = { scope.launch { loadHome() } },
            )
            state.featured.isEmpty() && state.latest.isEmpty() && state.recent.isEmpty() -> EmptyState(
                title = "Sin obras disponibles",
                description = "Aún no hay capítulos publicados en este servidor.",
                actionLabel = "Reintentar",
                onAction = { scope.launch { loadHome() } },
            )
            else -> LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(22.dp),
            ) {
                if (state.continueReading.isNotEmpty()) {
                    item {
                        SectionHeader(title = "Continuar leyendo")
                        Spacer(modifier = Modifier.height(10.dp))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(state.continueReading, key = { "history-${it.work.id}" }) { item ->
                                ContinueReadingCard(
                                    baseUrl = baseUrl,
                                    item = item,
                                    onClick = { onOpenChapter(item.chapterId) },
                                )
                            }
                        }
                    }
                }

                if (state.featured.isNotEmpty()) {
                    item {
                        SectionHeader(title = "Destacados")
                        Spacer(modifier = Modifier.height(10.dp))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(state.featured, key = { "featured-${it.id}" }) { work ->
                                WorkPosterCard(
                                    baseUrl = baseUrl,
                                    title = work.title,
                                    coverPath = work.coverUrl,
                                    type = work.type,
                                    subtitle = "${work.chapterCount} cap.",
                                    contentRating = work.contentRating,
                                    onClick = { onWorkClick(work.id) },
                                    modifier = Modifier.width(136.dp),
                                )
                            }
                        }
                    }
                }

                if (state.recommendations.isNotEmpty()) {
                    item {
                        SectionHeader(title = "Recomendados para ti")
                        Spacer(modifier = Modifier.height(10.dp))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(state.recommendations, key = { "rec-${it.id}" }) { work ->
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

                if (state.latest.isNotEmpty()) {
                    item {
                        SectionHeader(title = "Últimos capítulos")
                        Spacer(modifier = Modifier.height(10.dp))
                        Column(
                            modifier = Modifier.padding(horizontal = 16.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            state.latest.forEach { entry ->
                                LatestChapterRow(
                                    baseUrl = baseUrl,
                                    entry = entry,
                                    onClick = {
                                        if (entry.id.isNotBlank()) {
                                            onOpenChapter(entry.id)
                                        } else {
                                            onWorkClick(entry.work.id)
                                        }
                                    },
                                )
                            }
                        }
                    }
                }

                if (state.recent.isNotEmpty()) {
                    item {
                        SectionHeader(title = "Recién agregados")
                        Spacer(modifier = Modifier.height(10.dp))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(state.recent, key = { "recent-${it.id}" }) { work ->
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

@Composable
private fun SectionHeader(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.titleLarge,
        color = Ink,
        modifier = Modifier.padding(horizontal = 16.dp),
    )
}

@Composable
private fun ContinueReadingCard(
    baseUrl: String,
    item: HistoryItemDto,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .width(232.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(Surface)
            .border(1.dp, Line, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        WorkCoverImage(
            baseUrl = baseUrl,
            coverPath = item.work.coverUrl,
            contentDescription = item.work.title,
            modifier = Modifier
                .width(50.dp)
                .height(68.dp),
        )
        Spacer(modifier = Modifier.width(10.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = item.work.title,
                style = MaterialTheme.typography.titleSmall,
                color = Ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = "Cap. ${item.chapter.number}",
                style = MaterialTheme.typography.labelLarge,
                color = Accent,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = formatWorkType(item.work.type),
                style = MaterialTheme.typography.labelSmall,
                color = Muted,
            )
        }
    }
}

@Composable
private fun LatestChapterRow(
    baseUrl: String,
    entry: LatestChapterDto,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Surface)
            .border(1.dp, Line, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        WorkCoverImage(
            baseUrl = baseUrl,
            coverPath = entry.coverUrl ?: entry.work.coverUrl,
            contentDescription = entry.work.title,
            modifier = Modifier
                .width(52.dp)
                .height(72.dp),
        )
        Spacer(modifier = Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = entry.work.title,
                style = MaterialTheme.typography.titleSmall,
                color = Ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(3.dp))
            val chapterLabel = buildString {
                append("Capítulo ${entry.number}")
                if (!entry.title.isNullOrBlank()) {
                    append(" · ${entry.title}")
                }
            }
            Text(
                text = chapterLabel,
                style = MaterialTheme.typography.bodyMedium,
                color = Accent,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = "${formatWorkType(entry.work.type)} · ${entry.work.chapterCount} cap.",
                style = MaterialTheme.typography.labelMedium,
                color = Muted,
            )
        }
    }
}
