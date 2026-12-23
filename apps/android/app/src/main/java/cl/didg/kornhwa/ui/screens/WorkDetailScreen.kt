package cl.didg.kornhwa.ui.screens

import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.OpenInBrowser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.data.remote.ChapterSummaryDto
import cl.didg.kornhwa.data.remote.WorkDetailDto
import cl.didg.kornhwa.ui.components.EmptyState
import cl.didg.kornhwa.ui.components.ErrorState
import cl.didg.kornhwa.ui.components.LoadingState
import cl.didg.kornhwa.ui.components.WorkCoverImage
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
import cl.didg.kornhwa.ui.theme.Surface
import cl.didg.kornhwa.ui.theme.SurfaceRaised
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private data class WorkDetailUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val detail: WorkDetailDto? = null,
    val chapters: List<ChapterSummaryDto> = emptyList(),
)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun WorkDetailScreen(
    apiClient: ApiClient,
    baseUrl: String,
    workId: String,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf(WorkDetailUiState()) }
    var selectedChapter by remember { mutableStateOf<ChapterSummaryDto?>(null) }

    suspend fun loadWork() {
        state = state.copy(isLoading = true, error = null)
        runCatching {
            coroutineScope {
                val detailDeferred = async { apiClient.api().workDetail(workId) }
                val chaptersDeferred = async {
                    apiClient.api().workChapters(id = workId, order = "desc", limit = 100)
                }
                WorkDetailUiState(
                    isLoading = false,
                    detail = detailDeferred.await(),
                    chapters = chaptersDeferred.await().items,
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

    LaunchedEffect(baseUrl, workId) {
        loadWork()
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
                            ChapterRow(
                                chapter = chapter,
                                onClick = { selectedChapter = chapter },
                            )
                        }
                    }
                }
            }
        }
    }

    selectedChapter?.let { chapter ->
        val chapterWebUrl = "${baseUrl.trimEnd('/')}/leer/${chapter.id}"
        AlertDialog(
            onDismissRequest = { selectedChapter = null },
            containerColor = SurfaceRaised,
            titleContentColor = Ink,
            textContentColor = Muted,
            title = {
                Text(
                    text = buildString {
                        append("Capítulo ${chapter.number}")
                        if (!chapter.title.isNullOrBlank()) {
                            append(" · ${chapter.title}")
                        }
                    },
                )
            },
            text = {
                Text(
                    text = "El lector nativo vertical se incorpora en la Fase M2. Mientras tanto, puedes abrir este capítulo en el navegador.",
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        selectedChapter = null
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(chapterWebUrl))
                        runCatching { context.startActivity(intent) }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Primary, contentColor = Ink),
                ) {
                    Icon(
                        imageVector = Icons.Outlined.OpenInBrowser,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(text = "Abrir en navegador")
                }
            },
            dismissButton = {
                TextButton(onClick = { selectedChapter = null }) {
                    Text(text = "Cerrar", color = Muted)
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
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(Surface)
            .border(1.dp, Line, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "Capítulo ${chapter.number}",
                style = MaterialTheme.typography.titleSmall,
                color = Ink,
            )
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
        Icon(
            imageVector = Icons.Outlined.MenuBook,
            contentDescription = "Leer capítulo",
            tint = Accent,
            modifier = Modifier.size(20.dp),
        )
    }
}
