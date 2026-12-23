package cl.didg.kornhwa.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.DoneAll
import androidx.compose.material.icons.outlined.MenuBook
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.data.remote.NotificationItemDto
import cl.didg.kornhwa.ui.components.EmptyState
import cl.didg.kornhwa.ui.components.ErrorState
import cl.didg.kornhwa.ui.components.LoadingState
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Canvas
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Surface
import cl.didg.kornhwa.ui.theme.SurfaceRaised
import kotlinx.coroutines.launch

private data class NotificationsUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val unread: Int = 0,
    val items: List<NotificationItemDto> = emptyList(),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(
    apiClient: ApiClient,
    baseUrl: String,
    onBack: () -> Unit,
    onOpenChapter: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf(NotificationsUiState()) }
    var isMarkingAll by remember { mutableStateOf(false) }

    suspend fun loadNotifications() {
        state = state.copy(isLoading = true, error = null)
        runCatching {
            apiClient.api().libraryNotifications(limit = 50)
        }.onSuccess { response ->
            state = NotificationsUiState(
                isLoading = false,
                unread = response.unread,
                items = response.items,
            )
        }.onFailure { err ->
            state = state.copy(
                isLoading = false,
                error = err.localizedMessage ?: "No se pudieron cargar las notificaciones.",
            )
        }
    }

    LaunchedEffect(baseUrl) {
        loadNotifications()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Canvas),
    ) {
        TopAppBar(
            title = {
                Text(
                    text = "Notificaciones",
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
            actions = {
                if (state.unread > 0) {
                    TextButton(
                        onClick = {
                            if (isMarkingAll) return@TextButton
                            scope.launch {
                                isMarkingAll = true
                                runCatching {
                                    apiClient.api().markAllNotificationsRead()
                                }.onSuccess {
                                    state = state.copy(
                                        unread = 0,
                                        items = state.items.map { it.copy(read = true) },
                                    )
                                }
                                isMarkingAll = false
                            }
                        },
                        enabled = !isMarkingAll,
                        colors = ButtonDefaults.textButtonColors(contentColor = Accent),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.DoneAll,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp),
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(text = "Marcar todas")
                    }
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(
                containerColor = Canvas,
                titleContentColor = Ink,
            ),
        )

        when {
            state.isLoading -> LoadingState("Cargando notificaciones…")
            state.error != null -> ErrorState(
                message = state.error.orEmpty(),
                onRetry = { scope.launch { loadNotifications() } },
            )
            state.items.isEmpty() -> EmptyState(
                title = "Sin notificaciones",
                description = "Aquí aparecerán los nuevos capítulos de las obras que sigues.",
                actionLabel = "Actualizar",
                onAction = { scope.launch { loadNotifications() } },
            )
            else -> LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                items(state.items, key = { it.id }) { item ->
                    NotificationRow(
                        item = item,
                        onClick = {
                            if (!item.read) {
                                state = state.copy(
                                    unread = (state.unread - 1).coerceAtLeast(0),
                                    items = state.items.map {
                                        if (it.id == item.id) it.copy(read = true) else it
                                    },
                                )
                                scope.launch {
                                    runCatching { apiClient.api().markNotificationRead(item.id) }
                                }
                            }
                            onOpenChapter(item.id)
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun NotificationRow(
    item: NotificationItemDto,
    onClick: () -> Unit,
) {
    val bgColor = if (item.read) Surface else SurfaceRaised
    val borderColor = if (item.read) Line else Primary.copy(alpha = 0.55f)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(bgColor)
            .border(1.dp, borderColor, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (!item.read) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(Accent),
            )
        } else {
            Spacer(modifier = Modifier.size(8.dp))
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = item.workTitle,
                style = MaterialTheme.typography.titleSmall.copy(
                    fontWeight = if (item.read) FontWeight.Medium else FontWeight.SemiBold,
                ),
                color = if (item.read) Muted else Ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(2.dp))
            val chapterLabel = buildString {
                append("Capítulo ${item.number}")
                if (!item.title.isNullOrBlank()) {
                    append(" · ${item.title}")
                }
            }
            Text(
                text = chapterLabel,
                style = MaterialTheme.typography.bodyMedium,
                color = if (item.read) Muted else Accent,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (!item.publishedAt.isNullOrBlank() && item.publishedAt.length >= 10) {
                Spacer(modifier = Modifier.height(2.dp))
                Text(
                    text = item.publishedAt.take(10),
                    style = MaterialTheme.typography.labelSmall,
                    color = Muted,
                )
            }
        }
        Icon(
            imageVector = Icons.Outlined.MenuBook,
            contentDescription = "Abrir capítulo",
            tint = if (item.read) Muted else Accent,
            modifier = Modifier.size(20.dp),
        )
    }
}
