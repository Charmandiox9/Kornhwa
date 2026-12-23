package cl.didg.kornhwa.ui.screens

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
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.data.remote.WorkCardDto
import cl.didg.kornhwa.ui.components.EmptyState
import cl.didg.kornhwa.ui.components.ErrorState
import cl.didg.kornhwa.ui.components.LoadingState
import cl.didg.kornhwa.ui.components.WorkPosterCard
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Surface
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private data class TypeFilter(val label: String, val value: String?)

private val typeFilters = listOf(
    TypeFilter("Todos", null),
    TypeFilter("Manga", "MANGA"),
    TypeFilter("Manhwa", "MANHWA"),
    TypeFilter("Manhua", "MANHUA"),
    TypeFilter("Cómic", "COMIC"),
)

private data class CatalogUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val items: List<WorkCardDto> = emptyList(),
)

@Composable
fun CatalogScreen(
    apiClient: ApiClient,
    baseUrl: String,
    refreshKey: Int,
    onWorkClick: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var selectedType by remember { mutableStateOf<String?>(null) }
    var state by remember { mutableStateOf(CatalogUiState()) }

    suspend fun loadCatalog(search: String, type: String?) {
        state = state.copy(isLoading = true, error = null)
        runCatching {
            apiClient.api().catalogSummary(
                q = search.trim().takeIf { it.isNotEmpty() },
                type = type,
                sort = "popular",
                limit = 40,
            )
        }.onSuccess { response ->
            state = CatalogUiState(isLoading = false, items = response.items)
        }.onFailure { err ->
            state = state.copy(
                isLoading = false,
                error = err.localizedMessage ?: "No se pudo cargar el catálogo.",
            )
        }
    }

    LaunchedEffect(baseUrl, refreshKey, selectedType, query) {
        if (query.isNotBlank()) {
            delay(320)
        }
        loadCatalog(query, selectedType)
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Text(
            text = "Catálogo",
            style = MaterialTheme.typography.headlineMedium,
            color = Ink,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 10.dp),
        )

        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = {
                Text(text = "Buscar por título o autor…", color = Muted)
            },
            leadingIcon = {
                Icon(imageVector = Icons.Outlined.Search, contentDescription = null, tint = Muted)
            },
            trailingIcon = {
                if (query.isNotEmpty()) {
                    IconButton(onClick = { query = "" }) {
                        Icon(
                            imageVector = Icons.Outlined.Close,
                            contentDescription = "Limpiar búsqueda",
                            tint = Muted,
                        )
                    }
                }
            },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(
                onSearch = { scope.launch { loadCatalog(query, selectedType) } },
            ),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = Surface,
                unfocusedContainerColor = Surface,
                focusedBorderColor = Primary,
                unfocusedBorderColor = Line,
                focusedTextColor = Ink,
                unfocusedTextColor = Ink,
                cursorColor = Accent,
            ),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp),
        )

        Spacer(modifier = Modifier.height(10.dp))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            typeFilters.forEach { filter ->
                val selected = selectedType == filter.value
                FilterChip(
                    selected = selected,
                    onClick = { selectedType = filter.value },
                    label = { Text(text = filter.label) },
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

        Spacer(modifier = Modifier.height(8.dp))

        when {
            state.isLoading -> LoadingState("Buscando en el catálogo…")
            state.error != null -> ErrorState(
                message = state.error.orEmpty(),
                onRetry = { scope.launch { loadCatalog(query, selectedType) } },
            )
            state.items.isEmpty() -> EmptyState(
                title = "Sin resultados",
                description = if (query.isNotBlank()) {
                    "No encontramos obras que coincidan con «${query.trim()}»."
                } else {
                    "No hay obras disponibles en esta categoría."
                },
                actionLabel = if (query.isNotBlank() || selectedType != null) "Limpiar filtros" else null,
                onAction = if (query.isNotBlank() || selectedType != null) {
                    {
                        query = ""
                        selectedType = null
                    }
                } else {
                    null
                },
            )
            else -> LazyVerticalGrid(
                columns = GridCells.Fixed(2),
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 24.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                items(state.items, key = { it.id }) { work ->
                    WorkPosterCard(
                        baseUrl = baseUrl,
                        title = work.title,
                        coverPath = work.coverUrl,
                        type = work.type,
                        subtitle = "${work.chapterCount} cap.",
                        contentRating = work.contentRating,
                        onClick = { onWorkClick(work.id) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}
