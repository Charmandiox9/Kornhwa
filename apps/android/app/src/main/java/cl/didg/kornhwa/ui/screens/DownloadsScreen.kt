package cl.didg.kornhwa.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.DeleteSweep
import androidx.compose.material.icons.outlined.DownloadForOffline
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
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
import cl.didg.kornhwa.data.local.OfflineChapter
import cl.didg.kornhwa.data.local.OfflineStore
import cl.didg.kornhwa.ui.components.EmptyState
import cl.didg.kornhwa.ui.components.WorkCoverImage
import cl.didg.kornhwa.ui.components.formatWorkType
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Canvas
import cl.didg.kornhwa.ui.theme.Danger
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Surface
import cl.didg.kornhwa.ui.theme.SurfaceRaised
import kotlinx.coroutines.launch
import java.util.Locale

private data class OfflineWorkGroup(
    val workId: String,
    val workTitle: String,
    val workType: String,
    val workCoverUrl: String?,
    val chapters: List<OfflineChapter>,
    val totalBytes: Long,
)

@Composable
fun DownloadsScreen(
    baseUrl: String,
    offlineStore: OfflineStore,
    downloadManager: DownloadManager,
    onOpenChapter: (String) -> Unit,
    onWorkClick: (String) -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    val offlineIndex by offlineStore.index.collectAsStateWithLifecycle()
    val activeDownloadsMap by downloadManager.activeDownloads.collectAsStateWithLifecycle(
        initialValue = emptyMap(),
    )

    val chapters = offlineIndex.chapters
    val totalBytes = remember(chapters) { chapters.sumOf { it.totalBytes } }
    val workGroups = remember(chapters) {
        chapters
            .groupBy { it.workId }
            .map { (workId, workChapters) ->
                val first = workChapters.first()
                OfflineWorkGroup(
                    workId = workId,
                    workTitle = first.workTitle,
                    workType = first.workType,
                    workCoverUrl = first.workCoverUrl,
                    chapters = workChapters.sortedBy {
                        it.chapterNumber.toDoubleOrNull() ?: Double.MAX_VALUE
                    },
                    totalBytes = workChapters.sumOf { it.totalBytes },
                )
            }
            .sortedBy { it.workTitle.lowercase(Locale.getDefault()) }
    }

    val activeDownloads = remember(activeDownloadsMap) {
        activeDownloadsMap.values.sortedWith(
            compareBy<DownloadTaskStatus> {
                when (it.state) {
                    DownloadState.DOWNLOADING -> 0
                    DownloadState.QUEUED -> 1
                    DownloadState.FAILED -> 2
                }
            }.thenBy { it.chapterId },
        )
    }

    val expandedStates = remember { mutableStateMapOf<String, Boolean>() }
    var showClearAllDialog by remember { mutableStateOf(false) }
    var workToDelete by remember { mutableStateOf<OfflineWorkGroup?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Canvas),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                text = "Descargas",
                style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold),
                color = Ink,
            )

            // Resumen de almacenamiento
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Surface)
                    .border(1.dp, Line, RoundedCornerShape(12.dp))
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = formatBytes(totalBytes),
                        style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                        color = Ink,
                    )
                    Text(
                        text = if (chapters.size == 1) {
                            "1 capítulo offline"
                        } else {
                            "${chapters.size} capítulos offline"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = Muted,
                    )
                }

                if (chapters.isNotEmpty()) {
                    OutlinedButton(
                        onClick = { showClearAllDialog = true },
                        shape = RoundedCornerShape(8.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Danger),
                        border = androidx.compose.foundation.BorderStroke(1.dp, Danger.copy(alpha = 0.45f)),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.DeleteSweep,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "Borrar todo",
                            style = MaterialTheme.typography.labelMedium,
                        )
                    }
                }
            }
        }

        if (workGroups.isEmpty() && activeDownloads.isEmpty()) {
            EmptyState(
                title = "Todavía no tienes capítulos descargados",
                description = "Abre cualquier obra con descargas habilitadas e inicia sesión para guardar capítulos y leerlos sin conexión.",
                icon = Icons.Outlined.DownloadForOffline,
            )
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (activeDownloads.isNotEmpty()) {
                    item(key = "active_header") {
                        Text(
                            text = "En progreso (${activeDownloads.size})",
                            style = MaterialTheme.typography.titleMedium,
                            color = Ink,
                        )
                    }

                    items(activeDownloads, key = { "active_${it.chapterId}" }) { task ->
                        ActiveDownloadRow(
                            task = task,
                            onCancel = { downloadManager.cancelChapter(task.chapterId) },
                            onRetry = { downloadManager.retryChapter(task.chapterId) },
                        )
                    }
                }

                if (workGroups.isNotEmpty()) {
                    item(key = "offline_header") {
                        Text(
                            text = "Obras descargadas (${workGroups.size})",
                            style = MaterialTheme.typography.titleMedium,
                            color = Ink,
                            modifier = Modifier.padding(top = if (activeDownloads.isNotEmpty()) 8.dp else 0.dp),
                        )
                    }

                    items(workGroups, key = { "work_${it.workId}" }) { group ->
                        val isExpanded = expandedStates[group.workId] ?: true
                        OfflineWorkCard(
                            baseUrl = baseUrl,
                            group = group,
                            isExpanded = isExpanded,
                            onToggleExpand = { expandedStates[group.workId] = !isExpanded },
                            onOpenWork = { onWorkClick(group.workId) },
                            onOpenChapter = onOpenChapter,
                            onDeleteChapter = { chapterId ->
                                scope.launch { offlineStore.deleteChapter(chapterId) }
                            },
                            onDeleteWork = { workToDelete = group },
                        )
                    }
                }
            }
        }
    }

    if (showClearAllDialog) {
        AlertDialog(
            onDismissRequest = { showClearAllDialog = false },
            containerColor = SurfaceRaised,
            titleContentColor = Ink,
            textContentColor = Muted,
            title = { Text("Borrar todas las descargas") },
            text = {
                Text("Se eliminarán los ${chapters.size} capítulos guardados en el dispositivo (${formatBytes(totalBytes)}). Podrás volver a descargarlos cuando quieras.")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showClearAllDialog = false
                        scope.launch { offlineStore.clearAll() }
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = Danger),
                ) {
                    Text("Borrar todo")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { showClearAllDialog = false },
                    colors = ButtonDefaults.textButtonColors(contentColor = Muted),
                ) {
                    Text("Cancelar")
                }
            },
        )
    }

    val pendingDeleteWork = workToDelete
    if (pendingDeleteWork != null) {
        AlertDialog(
            onDismissRequest = { workToDelete = null },
            containerColor = SurfaceRaised,
            titleContentColor = Ink,
            textContentColor = Muted,
            title = { Text("Eliminar descargas de la obra") },
            text = {
                Text("Se eliminarán ${pendingDeleteWork.chapters.size} capítulo(s) de \"${pendingDeleteWork.workTitle}\" (${formatBytes(pendingDeleteWork.totalBytes)}).")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        workToDelete = null
                        scope.launch { offlineStore.deleteWork(pendingDeleteWork.workId) }
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = Danger),
                ) {
                    Text("Eliminar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { workToDelete = null },
                    colors = ButtonDefaults.textButtonColors(contentColor = Muted),
                ) {
                    Text("Cancelar")
                }
            },
        )
    }
}

@Composable
private fun ActiveDownloadRow(
    task: DownloadTaskStatus,
    onCancel: () -> Unit,
    onRetry: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Surface)
            .border(
                1.dp,
                if (task.state == DownloadState.FAILED) Danger.copy(alpha = 0.45f) else Line,
                RoundedCornerShape(12.dp),
            )
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Capítulo ${task.chapterId.take(8)}…",
                    style = MaterialTheme.typography.titleSmall,
                    color = Ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                val statusText = when (task.state) {
                    DownloadState.QUEUED -> "En cola…"
                    DownloadState.DOWNLOADING -> "Descargando… ${task.progress}%"
                    DownloadState.FAILED -> task.error ?: "No se pudo completar la descarga."
                }
                Text(
                    text = statusText,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (task.state == DownloadState.FAILED) Danger else Muted,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                if (task.state == DownloadState.FAILED) {
                    IconButton(onClick = onRetry) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = "Reintentar descarga",
                            tint = Accent,
                        )
                    }
                } else {
                    IconButton(onClick = onCancel) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Cancelar descarga",
                            tint = Muted,
                        )
                    }
                }
            }
        }

        if (task.state == DownloadState.DOWNLOADING) {
            LinearProgressIndicator(
                progress = { (task.progress / 100f).coerceIn(0f, 1f) },
                color = Primary,
                trackColor = SurfaceRaised,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(4.dp)
                    .clip(RoundedCornerShape(4.dp)),
            )
        } else if (task.state == DownloadState.QUEUED) {
            LinearProgressIndicator(
                color = Accent,
                trackColor = SurfaceRaised,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(4.dp)
                    .clip(RoundedCornerShape(4.dp)),
            )
        }
    }
}

@Composable
private fun OfflineWorkCard(
    baseUrl: String,
    group: OfflineWorkGroup,
    isExpanded: Boolean,
    onToggleExpand: () -> Unit,
    onOpenWork: () -> Unit,
    onOpenChapter: (String) -> Unit,
    onDeleteChapter: (String) -> Unit,
    onDeleteWork: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Surface)
            .border(1.dp, Line, RoundedCornerShape(12.dp)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onToggleExpand)
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            WorkCoverImage(
                baseUrl = baseUrl,
                coverPath = group.workCoverUrl,
                contentDescription = group.workTitle,
                modifier = Modifier
                    .width(50.dp)
                    .aspectRatio(0.72f)
                    .clickable(onClick = onOpenWork),
            )

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = group.workTitle,
                    style = MaterialTheme.typography.titleSmall,
                    color = Ink,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = "${formatWorkType(group.workType)} · ${group.chapters.size} cap. · ${formatBytes(group.totalBytes)}",
                    style = MaterialTheme.typography.bodySmall,
                    color = Muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            IconButton(onClick = onDeleteWork) {
                Icon(
                    imageVector = Icons.Outlined.Delete,
                    contentDescription = "Eliminar obra descargada",
                    tint = Danger,
                    modifier = Modifier.size(20.dp),
                )
            }

            Icon(
                imageVector = if (isExpanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                contentDescription = if (isExpanded) "Contraer" else "Expandir",
                tint = Muted,
            )
        }

        AnimatedVisibility(visible = isExpanded) {
            Column(modifier = Modifier.fillMaxWidth()) {
                group.chapters.forEach { chapter ->
                    HorizontalDivider(color = Line, thickness = 1.dp)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onOpenChapter(chapter.chapterId) }
                            .padding(start = 14.dp, end = 6.dp, top = 10.dp, bottom = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Capítulo ${chapter.chapterNumber}",
                                style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
                                color = Ink,
                            )
                            val subtitle = buildString {
                                if (!chapter.chapterTitle.isNullOrBlank()) {
                                    append(chapter.chapterTitle)
                                    append(" · ")
                                }
                                append("${chapter.pages.size} págs. · ${formatBytes(chapter.totalBytes)}")
                            }
                            Text(
                                text = subtitle,
                                style = MaterialTheme.typography.bodySmall,
                                color = Muted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Outlined.MenuBook,
                                contentDescription = "Leer offline",
                                tint = Accent,
                                modifier = Modifier
                                    .padding(horizontal = 6.dp)
                                    .size(18.dp),
                            )
                            IconButton(onClick = { onDeleteChapter(chapter.chapterId) }) {
                                Icon(
                                    imageVector = Icons.Outlined.Delete,
                                    contentDescription = "Eliminar capítulo",
                                    tint = Muted,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

fun formatBytes(bytes: Long): String {
    if (bytes <= 0L) return "0 B"
    val kb = bytes / 1024.0
    if (kb < 1024.0) return String.format(Locale.getDefault(), "%.0f KB", kb)
    val mb = kb / 1024.0
    if (mb < 1024.0) return String.format(Locale.getDefault(), "%.1f MB", mb)
    val gb = mb / 1024.0
    return String.format(Locale.getDefault(), "%.2f GB", gb)
}
