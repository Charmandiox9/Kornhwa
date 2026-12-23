package cl.didg.kornhwa.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bookmarks
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.outlined.Bookmarks
import androidx.compose.material.icons.outlined.DownloadForOffline
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.rounded.DownloadForOffline
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import cl.didg.kornhwa.BuildConfig
import cl.didg.kornhwa.data.downloads.DownloadManager
import cl.didg.kornhwa.data.local.OfflineStore
import cl.didg.kornhwa.data.local.SessionStore
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.data.remote.MeResponse
import cl.didg.kornhwa.ui.screens.CatalogScreen
import cl.didg.kornhwa.ui.screens.DownloadsScreen
import cl.didg.kornhwa.ui.screens.HomeScreen
import cl.didg.kornhwa.ui.screens.LibraryScreen
import cl.didg.kornhwa.ui.screens.NotificationsScreen
import cl.didg.kornhwa.ui.screens.ProfileScreen
import cl.didg.kornhwa.ui.screens.ReaderScreen
import cl.didg.kornhwa.ui.screens.WorkDetailScreen
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Canvas
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Surface

private data class BottomTab(
    val route: String,
    val label: String,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector,
)

private val bottomTabs = listOf(
    BottomTab("home", "Inicio", Icons.Filled.Home, Icons.Outlined.Home),
    BottomTab("catalog", "Catálogo", Icons.Filled.GridView, Icons.Outlined.GridView),
    BottomTab("library", "Biblioteca", Icons.Filled.Bookmarks, Icons.Outlined.Bookmarks),
    BottomTab("downloads", "Descargas", Icons.Rounded.DownloadForOffline, Icons.Outlined.DownloadForOffline),
    BottomTab("profile", "Perfil", Icons.Filled.Person, Icons.Outlined.Person),
)

@Composable
fun KornhwaApp(
    sessionStore: SessionStore,
    apiClient: ApiClient,
) {
    val navController = rememberNavController()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route

    val appContext = LocalContext.current.applicationContext
    val offlineStore = remember(appContext) { OfflineStore.getInstance(appContext) }
    val downloadManager = remember(appContext) { DownloadManager(appContext) }

    var baseUrl by remember { mutableStateOf(BuildConfig.DEFAULT_API_URL) }
    var currentUser by remember { mutableStateOf<MeResponse?>(null) }
    var isCheckingSession by remember { mutableStateOf(true) }
    var refreshKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(Unit) {
        val snapshot = sessionStore.getSnapshot()
        baseUrl = snapshot.baseUrl
        apiClient.updateBaseUrl(snapshot.baseUrl)
        apiClient.updateToken(snapshot.authToken)
        if (!snapshot.authToken.isNullOrBlank()) {
            runCatching { apiClient.api().me() }
                .onSuccess { me ->
                    currentUser = me
                    refreshKey++
                }
                .onFailure {
                    currentUser = null
                }
        }
        isCheckingSession = false
    }

    val isReaderRoute = currentRoute?.startsWith("reader/") == true
    val showBottomBar = !isReaderRoute && bottomTabs.any { it.route == currentRoute }

    Scaffold(
        containerColor = Canvas,
        bottomBar = {
            if (showBottomBar) {
                NavigationBar(containerColor = Surface) {
                    bottomTabs.forEach { tab ->
                        val selected = currentRoute == tab.route
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) {
                                        saveState = true
                                    }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = {
                                Icon(
                                    imageVector = if (selected) tab.selectedIcon else tab.unselectedIcon,
                                    contentDescription = tab.label,
                                )
                            },
                            label = { Text(text = tab.label) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = Accent,
                                selectedTextColor = Ink,
                                indicatorColor = Primary.copy(alpha = 0.24f),
                                unselectedIconColor = Muted,
                                unselectedTextColor = Muted,
                            ),
                        )
                    }
                }
            }
        },
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .then(if (isReaderRoute) Modifier else Modifier.padding(innerPadding)),
        ) {
            NavHost(
                navController = navController,
                startDestination = "home",
            ) {
                composable("home") {
                    HomeScreen(
                        apiClient = apiClient,
                        baseUrl = baseUrl,
                        refreshKey = refreshKey,
                        onWorkClick = { workId -> navController.navigate("work/$workId") },
                        onOpenChapter = { chapterId -> navController.navigate("reader/$chapterId") },
                        isAuthenticated = currentUser != null,
                        onOpenNotifications = { navController.navigate("notifications") },
                    )
                }
                composable("notifications") {
                    NotificationsScreen(
                        apiClient = apiClient,
                        baseUrl = baseUrl,
                        onBack = { navController.popBackStack() },
                        onOpenChapter = { chapterId -> navController.navigate("reader/$chapterId") },
                    )
                }
                composable("catalog") {
                    CatalogScreen(
                        apiClient = apiClient,
                        baseUrl = baseUrl,
                        refreshKey = refreshKey,
                        onWorkClick = { workId -> navController.navigate("work/$workId") },
                    )
                }
                composable("library") {
                    LibraryScreen(
                        apiClient = apiClient,
                        baseUrl = baseUrl,
                        isSignedIn = currentUser != null,
                        refreshKey = refreshKey,
                        onWorkClick = { workId -> navController.navigate("work/$workId") },
                        onGoToProfile = {
                            navController.navigate("profile") {
                                popUpTo(navController.graph.findStartDestination().id) {
                                    saveState = true
                                }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                    )
                }
                composable("downloads") {
                    DownloadsScreen(
                        baseUrl = baseUrl,
                        offlineStore = offlineStore,
                        downloadManager = downloadManager,
                        onOpenChapter = { chapterId -> navController.navigate("reader/$chapterId") },
                        onWorkClick = { workId -> navController.navigate("work/$workId") },
                    )
                }
                composable("profile") {
                    ProfileScreen(
                        apiClient = apiClient,
                        baseUrl = baseUrl,
                        currentUser = currentUser,
                        isCheckingSession = isCheckingSession,
                        onSignedIn = { me ->
                            currentUser = me
                            refreshKey++
                        },
                        onUserUpdated = { updated ->
                            currentUser = updated
                            refreshKey++
                        },
                        onSignedOut = {
                            currentUser = null
                            refreshKey++
                        },
                        onBaseUrlChanged = { newUrl ->
                            val normalized = sessionStore.saveBaseUrl(newUrl)
                            apiClient.updateBaseUrl(normalized)
                            baseUrl = normalized
                            refreshKey++
                        },
                    )
                }
                composable(
                    route = "work/{workId}",
                    arguments = listOf(navArgument("workId") { type = NavType.StringType }),
                ) { entry ->
                    val workId = entry.arguments?.getString("workId").orEmpty()
                    WorkDetailScreen(
                        apiClient = apiClient,
                        baseUrl = baseUrl,
                        workId = workId,
                        isAuthenticated = currentUser != null,
                        offlineStore = offlineStore,
                        downloadManager = downloadManager,
                        onBack = { navController.popBackStack() },
                        onOpenChapter = { chapterId -> navController.navigate("reader/$chapterId") },
                        onGoToLogin = {
                            navController.navigate("profile") {
                                popUpTo(navController.graph.findStartDestination().id) {
                                    saveState = true
                                }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        onWorkClick = { relatedId -> navController.navigate("work/$relatedId") },
                    )
                }
                composable(
                    route = "reader/{chapterId}",
                    arguments = listOf(navArgument("chapterId") { type = NavType.StringType }),
                ) { entry ->
                    val chapterId = entry.arguments?.getString("chapterId").orEmpty()
                    ReaderScreen(
                        apiClient = apiClient,
                        sessionStore = sessionStore,
                        offlineStore = offlineStore,
                        baseUrl = baseUrl,
                        chapterId = chapterId,
                        onBack = { navController.popBackStack() },
                        onNavigateChapter = { nextId ->
                            navController.navigate("reader/$nextId") {
                                popUpTo("reader/{chapterId}") { inclusive = true }
                            }
                        },
                    )
                }
            }
        }
    }
}
