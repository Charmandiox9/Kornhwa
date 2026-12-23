package cl.didg.kornhwa

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.remember
import cl.didg.kornhwa.data.local.SessionStore
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.ui.KornhwaApp
import cl.didg.kornhwa.ui.theme.KornhwaTheme
import coil3.ImageLoader
import coil3.compose.setSingletonImageLoaderFactory
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(0xFF101014.toInt()),
            navigationBarStyle = SystemBarStyle.dark(0xFF1B1B22.toInt()),
        )

        val sessionStore = SessionStore(applicationContext)
        val apiClient = ApiClient(sessionStore = sessionStore)

        setContent {
            setSingletonImageLoaderFactory { context ->
                ImageLoader.Builder(context)
                    .components {
                        add(OkHttpNetworkFetcherFactory(callFactory = { apiClient.okHttpClient }))
                    }
                    .crossfade(true)
                    .build()
            }

            val retainedSessionStore = remember { sessionStore }
            val retainedApiClient = remember { apiClient }

            KornhwaTheme {
                KornhwaApp(
                    sessionStore = retainedSessionStore,
                    apiClient = retainedApiClient,
                )
            }
        }
    }
}
