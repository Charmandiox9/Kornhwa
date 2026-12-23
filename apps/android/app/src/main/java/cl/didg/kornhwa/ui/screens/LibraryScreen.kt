package cl.didg.kornhwa.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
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
import cl.didg.kornhwa.data.remote.CollectionEntryDto
import cl.didg.kornhwa.ui.components.EmptyState
import cl.didg.kornhwa.ui.components.ErrorState
import cl.didg.kornhwa.ui.components.LoadingState
import cl.didg.kornhwa.ui.components.WorkCoverImage
import cl.didg.kornhwa.ui.components.formatCollectionStatus
import cl.didg.kornhwa.ui.components.formatWorkType
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Surface
import kotlinx.coroutines.launch

private data class LibraryUiState(
    val isLoading: Boolean = false,
    val error: String? = null,
    val items: List<CollectionEntryDto> = emptyList(),
)

@Composable
fun LibraryScreen(
    apiClient: ApiClient,
    baseUrl: String,
    isSignedIn: Boolean,
    refreshKey: Int,
    onWorkClick: (String) -> Unit,
    onGoToProfile: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf(LibraryUiState()) }
    var selectedStatus by remember { mutableStateOf<String?>(null) }

    suspend fun loadCollection() {
        if (!isSignedIn) {
            state = LibraryUiState()
            return
        }
        state = state.copy(isLoading = true, error = null)
        runCatching {
            apiClient.fetchCollection()
        }.onSuccess { response ->
            state = LibraryUiState(isLoading = false, items = response.items)
        }.onFailure { err ->
            state = state.copy(
                isLoading = false,
                error = err.localizedMessage ?: "No se pudo cargar tu biblioteca.",
            )
        }
    }

    LaunchedEffect(baseUrl, isSignedIn, refreshKey) {
        loadCollection()
    }

    val availableStatuses = remember(state.items) {
        state.items.map { it.status }.distinct()
    }
    val filteredItems = remember(state.items, selectedStatus) {
        if (selectedStatus == null) {
            state.items
        } else {
            state.items.filter { it.status == selectedStatus }
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 8.dp, top = 16.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "Biblioteca",
                style = MaterialTheme.typography.headlineMedium,
                color = Ink,
            )
            if (isSignedIn) {
                IconButton(onClick = { scope.launch { loadCollection() } }) {
                    Icon(
                        imageVector = Icons.Outlined.Refresh,
                        contentDescription = "Actualizar biblioteca",
                        tint = Muted,
                    )
                }
            }
        }

        when {
            !isSignedIn -> EmptyState(
                title = "Tu biblioteca está protegida",
                description = "Inicia sesión desde tu perfil para ver tus obras guardadas y tu progreso.",
                icon = Icons.Outlined.Lock,
                actionLabel = "Ir a Perfil",
                onAction = onGoToProfile,
            )
            state.isLoading -> LoadingState("Cargando tu biblioteca…")
            state.error != null -> ErrorState(
                message = state.error.orEmpty(),
                onRetry = { scope.launch { loadCollection() } },
            )
            state.items.isEmpty() -> EmptyState(
                title = "Aún no tienes obras guardadas",
                description = "Guarda manga, manhwa o cómic desde la web o el catálogo para seguirlos aquí.",
                icon = Icons.Outlined.BookmarkBorder,
            )
            else -> {
                if (availableStatuses.size > 1) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        FilterChip(
                            selected = selectedStatus == null,
                            onClick = { selectedStatus = null },
                            label = { Text("Todas (${state.items.size})") },
                            shape = RoundedCornerShape(10.dp),
                            colors = FilterChipDefaults.filterChipColors(
                                containerColor = Surface,
                                labelColor = Muted,
                                selectedContainerColor = Primary,
                                selectedLabelColor = Ink,
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = selectedStatus == null,
                                borderColor = Line,
                                selectedBorderColor = Primary,
                            ),
                        )
                        availableStatuses.forEach { status ->
                            val count = state.items.count { it.status == status }
                            val selected = selectedStatus == status
                            FilterChip(
                                selected = selected,
                                onClick = { selectedStatus = status },
                                label = { Text("${formatCollectionStatus(status)} ($count)") },
                                shape = RoundedCornerShape(10.dp),
                                colors = FilterChipDefaults.filterChipColors(
                                    containerColor = Surface,
                                    labelColor = Muted,
                                    selectedContainerColor = Primary,
                                    selectedLabelColor = Ink,
                                ),
                                border = FilterChipDefaults.filterChipBorder(
                                    enabled = true,
                                    selected = selected,
                                    borderColor = Line,
                                    selectedBorderColor = Primary,
                                ),
                            )
                        }
                    }
                }

                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(filteredItems, key = { it.workId }) { entry ->
                        CollectionEntryRow(
                            baseUrl = baseUrl,
                            entry = entry,
                            onClick = { onWorkClick(entry.work.id) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CollectionEntryRow(
    baseUrl: String,
    entry: CollectionEntryDto,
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
            coverPath = entry.work.coverUrl,
            contentDescription = entry.work.title,
            modifier = Modifier
                .width(56.dp)
                .height(78.dp),
        )
        Spacer(modifier = Modifier.width(12.dp))
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Text(
                text = entry.work.title,
                style = MaterialTheme.typography.titleSmall,
                color = Ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = "${formatCollectionStatus(entry.status)} · ${formatWorkType(entry.work.type)}",
                style = MaterialTheme.typography.labelMedium,
                color = Accent,
            )
            val progressText = if (entry.chapterCount > 0) {
                "${entry.readCount} / ${entry.chapterCount} leídos"
            } else {
                "Sin capítulos publicados"
            }
            Text(
                text = progressText,
                style = MaterialTheme.typography.bodyMedium,
                color = Muted,
            )
        }
    }
}
