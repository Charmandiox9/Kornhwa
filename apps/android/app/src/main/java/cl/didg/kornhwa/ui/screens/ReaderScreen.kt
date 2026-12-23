package cl.didg.kornhwa.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.NavigateBefore
import androidx.compose.material.icons.automirrored.rounded.NavigateNext
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cl.didg.kornhwa.data.local.OfflineStore
import cl.didg.kornhwa.data.local.SessionStore
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.data.remote.ChapterReadResponse
import cl.didg.kornhwa.data.remote.ReaderPageDto
import cl.didg.kornhwa.data.remote.ReaderWorkDto
import cl.didg.kornhwa.data.remote.UpdateProgressRequest
import cl.didg.kornhwa.ui.components.EmptyState
import cl.didg.kornhwa.ui.components.ErrorState
import cl.didg.kornhwa.ui.components.LoadingState
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Success
import cl.didg.kornhwa.ui.theme.Surface
import cl.didg.kornhwa.ui.theme.SurfaceRaised
import coil3.compose.SubcomposeAsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File
import kotlin.math.roundToInt

private val ReaderBackground = Color(0xFF0A0A0E)
private val ReaderBarBackground = Color(0xE6101014)

enum class ReaderMode(val label: String) {
    CONTINUOUS("Continuo"),
    PAGED_LTR("Por páginas"),
    MANGA_RTL("Manga RTL"),
}

private fun defaultReaderModeForWorkType(type: String): ReaderMode {
    return when (type.uppercase()) {
        "MANGA" -> ReaderMode.MANGA_RTL
        "COMIC" -> ReaderMode.PAGED_LTR
        else -> ReaderMode.CONTINUOUS
    }
}

private fun parseReaderMode(raw: String?, workType: String): ReaderMode {
    return ReaderMode.entries.firstOrNull { it.name == raw }
        ?: defaultReaderModeForWorkType(workType)
}

private fun clampPanOffset(
    offset: Offset,
    scale: Float,
    containerWidthPx: Float,
    containerHeightPx: Float,
): Offset {
    if (scale <= 1.01f) return Offset.Zero
    val maxX = ((containerWidthPx * (scale - 1f)) / 2f).coerceAtLeast(0f)
    val maxY = ((containerHeightPx * (scale - 1f)) / 2f).coerceAtLeast(0f)
    return Offset(
        x = offset.x.coerceIn(-maxX, maxX),
        y = offset.y.coerceIn(-maxY, maxY),
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReaderScreen(
    apiClient: ApiClient,
    sessionStore: SessionStore,
    offlineStore: OfflineStore,
    baseUrl: String,
    chapterId: String,
    onBack: () -> Unit,
    onNavigateChapter: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val view = LocalView.current

    var isLoading by remember(chapterId) { mutableStateOf(true) }
    var errorMessage by remember(chapterId) { mutableStateOf<String?>(null) }
    var chapter by remember(chapterId) { mutableStateOf<ChapterReadResponse?>(null) }
    var isOfflineMode by remember(chapterId) { mutableStateOf(false) }
    var offlineFilesByPageId by remember(chapterId) { mutableStateOf<Map<String, File>>(emptyMap()) }

    var readerMode by remember(chapterId) { mutableStateOf(ReaderMode.CONTINUOUS) }
    var dimLevel by remember { mutableFloatStateOf(0f) }
    var keepScreenOn by remember { mutableStateOf(false) }

    var showBars by remember(chapterId) { mutableStateOf(true) }
    var showSettingsSheet by remember { mutableStateOf(false) }

    var currentPageIndex by remember(chapterId) { mutableIntStateOf(0) }
    var initialTargetPageIndex by remember(chapterId) { mutableIntStateOf(0) }
    var hasAppliedInitialPage by remember(chapterId) { mutableStateOf(false) }

    var progressVersion by remember(chapterId) { mutableIntStateOf(0) }
    var progressLoaded by remember(chapterId) { mutableStateOf(false) }
    var markedRead by remember(chapterId) { mutableStateOf(false) }

    val pageRetryTokens = remember(chapterId) { mutableStateMapOf<String, Int>() }

    DisposableEffect(view, keepScreenOn) {
        val previous = view.keepScreenOn
        view.keepScreenOn = keepScreenOn
        onDispose {
            view.keepScreenOn = previous
        }
    }

    suspend fun loadChapterAndState() {
        isLoading = true
        errorMessage = null
        runCatching {
            val offline = offlineStore.getChapter(chapterId)
            val useOffline = offline != null && offlineStore.areChapterFilesPresent(offline)

            val loadedChapter: ChapterReadResponse
            if (useOffline && offline != null) {
                loadedChapter = ChapterReadResponse(
                    id = offline.chapterId,
                    number = offline.chapterNumber,
                    title = offline.chapterTitle,
                    work = ReaderWorkDto(
                        id = offline.workId,
                        title = offline.workTitle,
                        type = offline.workType,
                        coverUrl = offline.workCoverUrl,
                    ),
                    prevChapterId = offline.prevChapterId,
                    nextChapterId = offline.nextChapterId,
                    pages = offline.pages.map { p ->
                        ReaderPageDto(
                            id = p.id,
                            stableId = p.stableId,
                            width = p.width,
                            height = p.height,
                        )
                    },
                )
                offlineFilesByPageId = offline.pages.associate { p ->
                    p.id to offlineStore.pageFile(chapterId, p.fileName)
                }
                isOfflineMode = true
            } else {
                loadedChapter = apiClient.api().chapterRead(chapterId)
                offlineFilesByPageId = emptyMap()
                isOfflineMode = false
            }

            val savedMode = sessionStore.getReaderMode(loadedChapter.work.id)
            val savedDim = sessionStore.getReaderDim()
            val savedKeepScreenOn = sessionStore.getReaderKeepScreenOn()

            readerMode = parseReaderMode(savedMode, loadedChapter.work.type)
            dimLevel = savedDim
            keepScreenOn = savedKeepScreenOn

            var startIndex = 0
            if (!apiClient.getToken().isNullOrBlank()) {
                runCatching { apiClient.api().libraryWorkState(loadedChapter.work.id) }
                    .onSuccess { workState ->
                        progressVersion = workState.progress?.version ?: 0
                        if (chapterId in workState.readChapterIds) {
                            markedRead = true
                        }
                        if (workState.progress?.chapterId == chapterId && loadedChapter.pages.isNotEmpty()) {
                            val byStableId = loadedChapter.pages.indexOfFirst {
                                it.stableId == workState.progress.pageId
                            }
                            startIndex = when {
                                byStableId >= 0 -> byStableId
                                workState.progress.position != null && loadedChapter.pages.size > 1 -> {
                                    (workState.progress.position * (loadedChapter.pages.size - 1))
                                        .roundToInt()
                                        .coerceIn(0, loadedChapter.pages.lastIndex)
                                }
                                else -> 0
                            }
                        }
                    }
            }

            initialTargetPageIndex = startIndex
            currentPageIndex = startIndex
            hasAppliedInitialPage = false
            progressLoaded = true
            chapter = loadedChapter
            isLoading = false
        }.onFailure { err ->
            isLoading = false
            errorMessage = err.localizedMessage ?: "No se pudo cargar este capítulo."
        }
    }

    LaunchedEffect(baseUrl, chapterId) {
        loadChapterAndState()
    }

    // Sincronización de progreso con debounce (~1200 ms)
    LaunchedEffect(chapter?.id, currentPageIndex, progressLoaded) {
        val loaded = chapter ?: return@LaunchedEffect
        if (!progressLoaded || loaded.pages.isEmpty()) return@LaunchedEffect
        if (apiClient.getToken().isNullOrBlank()) return@LaunchedEffect

        delay(1200)

        val safeIndex = currentPageIndex.coerceIn(0, loaded.pages.lastIndex)
        val page = loaded.pages[safeIndex]
        val position = if (loaded.pages.size <= 1) {
            1.0
        } else {
            (safeIndex.toDouble() / (loaded.pages.size - 1).toDouble()).coerceIn(0.0, 1.0)
        }

        runCatching {
            apiClient.api().updateReadingProgress(
                workId = loaded.work.id,
                body = UpdateProgressRequest(
                    chapterId = loaded.id,
                    pageId = page.stableId,
                    position = position,
                    version = progressVersion,
                ),
            )
        }.onSuccess { updated ->
            progressVersion = updated.version
        }
    }

    // Marcar capítulo como leído una sola vez al llegar a la última página
    LaunchedEffect(chapter?.id, currentPageIndex, markedRead, progressLoaded) {
        val loaded = chapter ?: return@LaunchedEffect
        if (!progressLoaded || markedRead || loaded.pages.isEmpty()) return@LaunchedEffect
        if (apiClient.getToken().isNullOrBlank()) return@LaunchedEffect
        if (currentPageIndex >= loaded.pages.lastIndex) {
            markedRead = true
            runCatching {
                apiClient.api().markChapterRead(loaded.id)
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(ReaderBackground),
    ) {
        when {
            isLoading -> {
                LoadingState("Cargando capítulo…")
            }

            errorMessage != null -> {
                Column(modifier = Modifier.fillMaxSize()) {
                    ReaderMinimalTopBar(title = "Lector", onBack = onBack)
                    ErrorState(
                        message = errorMessage.orEmpty(),
                        onRetry = { scope.launch { loadChapterAndState() } },
                    )
                }
            }

            chapter == null || chapter!!.pages.isEmpty() -> {
                Column(modifier = Modifier.fillMaxSize()) {
                    ReaderMinimalTopBar(
                        title = chapter?.work?.title ?: "Lector",
                        onBack = onBack,
                    )
                    EmptyState(
                        title = "Sin páginas disponibles",
                        description = "Este capítulo no tiene páginas publicadas todavía.",
                        actionLabel = "Volver",
                        onAction = onBack,
                    )
                }
            }

            else -> {
                val loaded = chapter!!
                val pages = loaded.pages
                val listState = rememberLazyListState()
                val pagerState = rememberPagerState(
                    initialPage = currentPageIndex.coerceIn(0, pages.lastIndex),
                    pageCount = { pages.size },
                )

                var zoomScale by remember(chapterId, readerMode) { mutableFloatStateOf(1f) }
                var panOffset by remember(chapterId, readerMode) { mutableStateOf(Offset.Zero) }

                LaunchedEffect(loaded.id, readerMode, hasAppliedInitialPage) {
                    if (!hasAppliedInitialPage) {
                        val target = initialTargetPageIndex.coerceIn(0, pages.lastIndex)
                        if (readerMode == ReaderMode.CONTINUOUS) {
                            listState.scrollToItem(target)
                        } else {
                            pagerState.scrollToPage(target)
                        }
                        currentPageIndex = target
                        hasAppliedInitialPage = true
                    }
                }

                // Actualizar índice al cambiar de modo para mantener la misma página
                LaunchedEffect(readerMode) {
                    if (!hasAppliedInitialPage) return@LaunchedEffect
                    val target = currentPageIndex.coerceIn(0, pages.lastIndex)
                    zoomScale = 1f
                    panOffset = Offset.Zero
                    if (readerMode == ReaderMode.CONTINUOUS) {
                        listState.scrollToItem(target)
                    } else {
                        pagerState.scrollToPage(target)
                    }
                }

                val continuousCurrentIndex by remember(pages.size) {
                    derivedStateOf {
                        val lastVisible = listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index
                        if (lastVisible != null && lastVisible >= pages.lastIndex) {
                            pages.lastIndex
                        } else {
                            listState.firstVisibleItemIndex.coerceIn(0, pages.lastIndex)
                        }
                    }
                }

                LaunchedEffect(readerMode, continuousCurrentIndex) {
                    if (readerMode == ReaderMode.CONTINUOUS && hasAppliedInitialPage) {
                        currentPageIndex = continuousCurrentIndex
                    }
                }

                LaunchedEffect(readerMode, pagerState.currentPage) {
                    if (readerMode != ReaderMode.CONTINUOUS && hasAppliedInitialPage) {
                        currentPageIndex = pagerState.currentPage.coerceIn(0, pages.lastIndex)
                        zoomScale = 1f
                        panOffset = Offset.Zero
                    }
                }

                BoxWithConstraints(
                    modifier = Modifier
                        .fillMaxSize()
                        .clipToBounds(),
                ) {
                    val containerWidthPx = constraints.maxWidth.toFloat()
                    val containerHeightPx = constraints.maxHeight.toFloat()

                    val gestureModifier = Modifier.pointerInput(readerMode, containerWidthPx, containerHeightPx) {
                        awaitEachGesture {
                            awaitFirstDown(requireUnconsumed = false)
                            do {
                                val event = awaitPointerEvent()
                                val pressedCount = event.changes.count { it.pressed }
                                val isPinch = pressedCount >= 2
                                val isZoomed = zoomScale > 1.01f

                                if (isPinch || isZoomed) {
                                    val zoomChange = event.calculateZoom()
                                    val panChange = event.calculatePan()
                                    val maxScale = if (readerMode == ReaderMode.CONTINUOUS) 3f else 3.2f
                                    val newScale = (zoomScale * zoomChange).coerceIn(1f, maxScale)
                                    val nextOffset = if (newScale <= 1.01f) {
                                        Offset.Zero
                                    } else {
                                        clampPanOffset(
                                            offset = panOffset + panChange,
                                            scale = newScale,
                                            containerWidthPx = containerWidthPx,
                                            containerHeightPx = containerHeightPx,
                                        )
                                    }
                                    zoomScale = newScale
                                    panOffset = nextOffset

                                    event.changes.forEach { change ->
                                        if (change.positionChanged()) {
                                            change.consume()
                                        }
                                    }
                                }
                            } while (event.changes.any { it.pressed })
                        }
                    }

                    if (readerMode == ReaderMode.CONTINUOUS) {
                        LazyColumn(
                            state = listState,
                            userScrollEnabled = zoomScale <= 1.01f,
                            contentPadding = PaddingValues(0.dp),
                            verticalArrangement = Arrangement.spacedBy(0.dp),
                            modifier = Modifier
                                .fillMaxSize()
                                .then(gestureModifier)
                                .pointerInput(Unit) {
                                    detectTapGestures(
                                        onTap = { showBars = !showBars },
                                        onDoubleTap = {
                                            if (zoomScale > 1.01f) {
                                                zoomScale = 1f
                                                panOffset = Offset.Zero
                                            } else {
                                                zoomScale = 2f
                                                panOffset = Offset.Zero
                                            }
                                        },
                                    )
                                }
                                .graphicsLayer {
                                    scaleX = zoomScale
                                    scaleY = zoomScale
                                    translationX = panOffset.x
                                    translationY = panOffset.y
                                },
                        ) {
                            itemsIndexed(
                                items = pages,
                                key = { _, page -> page.id },
                            ) { index, page ->
                                val retryCount = pageRetryTokens[page.id] ?: 0
                                val safeAspectRatio = if (page.width > 0 && page.height > 0) {
                                    (page.width.toFloat() / page.height.toFloat()).coerceIn(0.2f, 4f)
                                } else {
                                    0.7f
                                }
                                ReaderPageImage(
                                    baseUrl = baseUrl,
                                    page = page,
                                    localFile = offlineFilesByPageId[page.id],
                                    pageNumber = index + 1,
                                    retryCount = retryCount,
                                    contentScale = ContentScale.FillWidth,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .aspectRatio(safeAspectRatio),
                                    onRetry = {
                                        pageRetryTokens[page.id] = retryCount + 1
                                    },
                                )
                            }

                            item(key = "chapter_footer") {
                                ChapterFooterNavigation(
                                    chapterNumber = loaded.number,
                                    hasPrev = loaded.prevChapterId != null,
                                    hasNext = loaded.nextChapterId != null,
                                    onPrev = {
                                        loaded.prevChapterId?.let(onNavigateChapter)
                                    },
                                    onNext = {
                                        loaded.nextChapterId?.let(onNavigateChapter)
                                    },
                                )
                            }
                        }
                    } else {
                        val isRtl = readerMode == ReaderMode.MANGA_RTL
                        HorizontalPager(
                            state = pagerState,
                            reverseLayout = isRtl,
                            userScrollEnabled = zoomScale <= 1.01f,
                            beyondViewportPageCount = 1,
                            modifier = Modifier
                                .fillMaxSize()
                                .then(gestureModifier)
                                .pointerInput(isRtl, pages.size) {
                                    detectTapGestures(
                                        onTap = { tapOffset ->
                                            val width = size.width.toFloat().coerceAtLeast(1f)
                                            val third = width / 3f
                                            when {
                                                tapOffset.x < third -> {
                                                    val target = if (isRtl) {
                                                        pagerState.currentPage + 1
                                                    } else {
                                                        pagerState.currentPage - 1
                                                    }
                                                    if (target in pages.indices) {
                                                        scope.launch { pagerState.animateScrollToPage(target) }
                                                    } else if (isRtl && loaded.nextChapterId != null) {
                                                        onNavigateChapter(loaded.nextChapterId)
                                                    } else if (!isRtl && loaded.prevChapterId != null) {
                                                        onNavigateChapter(loaded.prevChapterId)
                                                    }
                                                }
                                                tapOffset.x > third * 2f -> {
                                                    val target = if (isRtl) {
                                                        pagerState.currentPage - 1
                                                    } else {
                                                        pagerState.currentPage + 1
                                                    }
                                                    if (target in pages.indices) {
                                                        scope.launch { pagerState.animateScrollToPage(target) }
                                                    } else if (isRtl && loaded.prevChapterId != null) {
                                                        onNavigateChapter(loaded.prevChapterId)
                                                    } else if (!isRtl && loaded.nextChapterId != null) {
                                                        onNavigateChapter(loaded.nextChapterId)
                                                    }
                                                }
                                                else -> {
                                                    showBars = !showBars
                                                }
                                            }
                                        },
                                        onDoubleTap = {
                                            if (zoomScale > 1.01f) {
                                                zoomScale = 1f
                                                panOffset = Offset.Zero
                                            } else {
                                                zoomScale = 2.2f
                                                panOffset = Offset.Zero
                                            }
                                        },
                                    )
                                },
                        ) { pageIndex ->
                            val page = pages[pageIndex]
                            val retryCount = pageRetryTokens[page.id] ?: 0
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(ReaderBackground)
                                    .graphicsLayer {
                                        if (pageIndex == pagerState.currentPage) {
                                            scaleX = zoomScale
                                            scaleY = zoomScale
                                            translationX = panOffset.x
                                            translationY = panOffset.y
                                        }
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                ReaderPageImage(
                                    baseUrl = baseUrl,
                                    page = page,
                                    localFile = offlineFilesByPageId[page.id],
                                    pageNumber = pageIndex + 1,
                                    retryCount = retryCount,
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier.fillMaxSize(),
                                    onRetry = {
                                        pageRetryTokens[page.id] = retryCount + 1
                                    },
                                )
                            }
                        }
                    }
                }

                // Barra superior inmersiva
                AnimatedVisibility(
                    visible = showBars,
                    enter = fadeIn() + slideInVertically { -it },
                    exit = fadeOut() + slideOutVertically { -it },
                    modifier = Modifier.align(Alignment.TopCenter),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(ReaderBarBackground)
                            .statusBarsPadding()
                            .padding(horizontal = 6.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        IconButton(onClick = onBack) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                                contentDescription = "Volver",
                                tint = Ink,
                            )
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .padding(horizontal = 4.dp),
                        ) {
                            Text(
                                text = loaded.work.title,
                                style = MaterialTheme.typography.titleMedium,
                                color = Ink,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    text = "Cap. ${loaded.number} · Pág. ${currentPageIndex + 1} / ${pages.size}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = Muted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (isOfflineMode) {
                                    Box(
                                        modifier = Modifier
                                            .background(
                                                color = Success.copy(alpha = 0.18f),
                                                shape = RoundedCornerShape(6.dp),
                                            )
                                            .border(
                                                width = 1.dp,
                                                color = Success.copy(alpha = 0.45f),
                                                shape = RoundedCornerShape(6.dp),
                                            )
                                            .padding(horizontal = 6.dp, vertical = 1.dp),
                                    ) {
                                        Text(
                                            text = "Offline",
                                            style = MaterialTheme.typography.labelSmall.copy(
                                                fontWeight = FontWeight.SemiBold,
                                            ),
                                            color = Success,
                                        )
                                    }
                                }
                            }
                        }
                        IconButton(onClick = { showSettingsSheet = true }) {
                            Icon(
                                imageVector = Icons.Rounded.Tune,
                                contentDescription = "Ajustes del lector",
                                tint = Ink,
                            )
                        }
                    }
                }

                // Barra inferior inmersiva
                AnimatedVisibility(
                    visible = showBars,
                    enter = fadeIn() + slideInVertically { it },
                    exit = fadeOut() + slideOutVertically { it },
                    modifier = Modifier.align(Alignment.BottomCenter),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(ReaderBarBackground)
                            .navigationBarsPadding()
                            .padding(horizontal = 8.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        IconButton(
                            onClick = { loaded.prevChapterId?.let(onNavigateChapter) },
                            enabled = loaded.prevChapterId != null,
                        ) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Rounded.NavigateBefore,
                                contentDescription = "Capítulo anterior",
                                tint = if (loaded.prevChapterId != null) Ink else Muted.copy(alpha = 0.35f),
                            )
                        }

                        if (pages.size > 1) {
                            Slider(
                                value = (currentPageIndex + 1).toFloat(),
                                onValueChange = { raw ->
                                    val target = (raw.roundToInt() - 1).coerceIn(0, pages.lastIndex)
                                    if (target != currentPageIndex) {
                                        currentPageIndex = target
                                        zoomScale = 1f
                                        panOffset = Offset.Zero
                                        scope.launch {
                                            if (readerMode == ReaderMode.CONTINUOUS) {
                                                listState.scrollToItem(target)
                                            } else {
                                                pagerState.scrollToPage(target)
                                            }
                                        }
                                    }
                                },
                                valueRange = 1f..pages.size.toFloat(),
                                colors = SliderDefaults.colors(
                                    thumbColor = Accent,
                                    activeTrackColor = Primary,
                                    inactiveTrackColor = Line,
                                ),
                                modifier = Modifier
                                    .weight(1f)
                                    .padding(horizontal = 6.dp),
                            )
                        } else {
                            Spacer(modifier = Modifier.weight(1f))
                        }

                        IconButton(
                            onClick = { loaded.nextChapterId?.let(onNavigateChapter) },
                            enabled = loaded.nextChapterId != null,
                        ) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Rounded.NavigateNext,
                                contentDescription = "Siguiente capítulo",
                                tint = if (loaded.nextChapterId != null) Ink else Muted.copy(alpha = 0.35f),
                            )
                        }
                    }
                }

                // Hoja de ajustes del lector
                if (showSettingsSheet) {
                    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
                    ModalBottomSheet(
                        onDismissRequest = { showSettingsSheet = false },
                        sheetState = sheetState,
                        containerColor = SurfaceRaised,
                        contentColor = Ink,
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp)
                                .padding(bottom = 28.dp),
                            verticalArrangement = Arrangement.spacedBy(20.dp),
                        ) {
                            Text(
                                text = "Ajustes de lectura",
                                style = MaterialTheme.typography.titleLarge,
                                color = Ink,
                            )

                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    text = "Modo de lectura",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = Muted,
                                )
                                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                                    ReaderMode.entries.forEachIndexed { index, mode ->
                                        SegmentedButton(
                                            selected = readerMode == mode,
                                            onClick = {
                                                readerMode = mode
                                                scope.launch {
                                                    sessionStore.saveReaderMode(loaded.work.id, mode.name)
                                                }
                                            },
                                            shape = SegmentedButtonDefaults.itemShape(
                                                index = index,
                                                count = ReaderMode.entries.size,
                                            ),
                                            colors = SegmentedButtonDefaults.colors(
                                                activeContainerColor = Primary.copy(alpha = 0.28f),
                                                activeContentColor = Accent,
                                                activeBorderColor = Primary,
                                                inactiveContainerColor = Surface,
                                                inactiveContentColor = Muted,
                                                inactiveBorderColor = Line,
                                            ),
                                            label = {
                                                Text(
                                                    text = mode.label,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                    style = MaterialTheme.typography.labelMedium,
                                                )
                                            },
                                        )
                                    }
                                }
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "Atenuación nocturna",
                                        style = MaterialTheme.typography.labelLarge,
                                        color = Muted,
                                    )
                                    Text(
                                        text = "${(dimLevel * 100).roundToInt()}%",
                                        style = MaterialTheme.typography.labelLarge.copy(
                                            fontWeight = FontWeight.SemiBold,
                                        ),
                                        color = Accent,
                                    )
                                }
                                Slider(
                                    value = dimLevel,
                                    onValueChange = { next ->
                                        dimLevel = next.coerceIn(0f, 0.65f)
                                    },
                                    onValueChangeFinished = {
                                        scope.launch {
                                            sessionStore.saveReaderDim(dimLevel)
                                        }
                                    },
                                    valueRange = 0f..0.65f,
                                    colors = SliderDefaults.colors(
                                        thumbColor = Accent,
                                        activeTrackColor = Primary,
                                        inactiveTrackColor = Line,
                                    ),
                                )
                            }

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "Mantener pantalla encendida",
                                        style = MaterialTheme.typography.bodyLarge,
                                        color = Ink,
                                    )
                                    Text(
                                        text = "Evita que el dispositivo se suspenda al leer",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Muted,
                                    )
                                }
                                Spacer(modifier = Modifier.width(12.dp))
                                Switch(
                                    checked = keepScreenOn,
                                    onCheckedChange = { enabled ->
                                        keepScreenOn = enabled
                                        scope.launch {
                                            sessionStore.saveReaderKeepScreenOn(enabled)
                                        }
                                    },
                                    colors = SwitchDefaults.colors(
                                        checkedThumbColor = Ink,
                                        checkedTrackColor = Primary,
                                        uncheckedThumbColor = Muted,
                                        uncheckedTrackColor = Surface,
                                    ),
                                )
                            }
                        }
                    }
                }
            }
        }

        // Overlay de atenuación nocturna (sin interceptar gestos)
        if (dimLevel > 0.005f) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = dimLevel)),
            )
        }
    }
}

@Composable
private fun ReaderMinimalTopBar(
    title: String,
    onBack: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(ReaderBarBackground)
            .statusBarsPadding()
            .padding(horizontal = 6.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) {
            Icon(
                imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                contentDescription = "Volver",
                tint = Ink,
            )
        }
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            color = Ink,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun ReaderPageImage(
    baseUrl: String,
    page: ReaderPageDto,
    localFile: File?,
    pageNumber: Int,
    retryCount: Int,
    contentScale: ContentScale,
    modifier: Modifier = Modifier,
    onRetry: () -> Unit,
) {
    val context = LocalContext.current
    val dataSource: Any = localFile ?: "${baseUrl.trimEnd('/')}/api/media/pages/${page.id}"
    val request = remember(dataSource, retryCount) {
        ImageRequest.Builder(context)
            .data(dataSource)
            .memoryCacheKey("${page.id}_${localFile != null}_$retryCount")
            .apply {
                if (localFile == null) {
                    diskCacheKey(page.id)
                }
            }
            .crossfade(false)
            .build()
    }

    SubcomposeAsyncImage(
        model = request,
        contentDescription = "Página $pageNumber",
        contentScale = contentScale,
        modifier = modifier,
        loading = {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(ReaderBackground),
                contentAlignment = Alignment.Center,
            ) {
                CircularProgressIndicator(
                    color = Accent.copy(alpha = 0.65f),
                    strokeWidth = 2.dp,
                    modifier = Modifier.size(28.dp),
                )
            }
        },
        error = {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Surface)
                    .padding(16.dp),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(
                        text = "No se pudo cargar la página $pageNumber",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Muted,
                        textAlign = TextAlign.Center,
                    )
                    OutlinedButton(
                        onClick = onRetry,
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Accent),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp),
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(text = "Reintentar página $pageNumber")
                    }
                }
            }
        },
    )
}

@Composable
private fun ChapterFooterNavigation(
    chapterNumber: String,
    hasPrev: Boolean,
    hasNext: Boolean,
    onPrev: () -> Unit,
    onNext: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(ReaderBackground)
            .padding(horizontal = 16.dp, vertical = 28.dp)
            .navigationBarsPadding(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = "Fin del capítulo $chapterNumber",
            style = MaterialTheme.typography.titleSmall,
            color = Muted,
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            OutlinedButton(
                onClick = onPrev,
                enabled = hasPrev,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(
                    width = 1.dp,
                    color = if (hasPrev) Line else Line.copy(alpha = 0.4f),
                ),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = Ink,
                    disabledContentColor = Muted.copy(alpha = 0.35f),
                ),
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp),
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.NavigateBefore,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = "Capítulo anterior",
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Button(
                onClick = onNext,
                enabled = hasNext,
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = Primary,
                    contentColor = Ink,
                    disabledContainerColor = Surface,
                    disabledContentColor = Muted.copy(alpha = 0.4f),
                ),
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp),
            ) {
                Text(
                    text = "Siguiente capítulo",
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(modifier = Modifier.width(4.dp))
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.NavigateNext,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                )
            }
        }
    }
}
