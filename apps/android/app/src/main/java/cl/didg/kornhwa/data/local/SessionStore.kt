package cl.didg.kornhwa.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import cl.didg.kornhwa.BuildConfig
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.sessionDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "kornhwa_session",
)

data class SessionState(
    val authToken: String?,
    val baseUrl: String,
)

class SessionStore(private val context: Context) {
    private val authTokenKey = stringPreferencesKey("auth_token")
    private val baseUrlKey = stringPreferencesKey("base_url")

    val authToken: Flow<String?> = context.sessionDataStore.data.map { prefs ->
        prefs[authTokenKey]?.takeIf { it.isNotBlank() }
    }

    val baseUrl: Flow<String> = context.sessionDataStore.data.map { prefs ->
        normalizeBaseUrl(prefs[baseUrlKey])
    }

    val session: Flow<SessionState> = context.sessionDataStore.data.map { prefs ->
        SessionState(
            authToken = prefs[authTokenKey]?.takeIf { it.isNotBlank() },
            baseUrl = normalizeBaseUrl(prefs[baseUrlKey]),
        )
    }

    suspend fun getSnapshot(): SessionState = session.first()

    suspend fun saveToken(token: String) {
        val clean = token.trim()
        if (clean.isEmpty()) return
        context.sessionDataStore.edit { prefs ->
            prefs[authTokenKey] = clean
        }
    }

    suspend fun clearToken() {
        context.sessionDataStore.edit { prefs ->
            prefs.remove(authTokenKey)
        }
    }

    suspend fun saveBaseUrl(url: String): String {
        val normalized = normalizeBaseUrl(url)
        context.sessionDataStore.edit { prefs ->
            prefs[baseUrlKey] = normalized
        }
        return normalized
    }

    companion object {
        fun normalizeBaseUrl(raw: String?): String {
            val trimmed = raw?.trim().orEmpty()
            val candidate = if (trimmed.isEmpty()) BuildConfig.DEFAULT_API_URL else trimmed
            val withScheme = if (candidate.startsWith("http://") || candidate.startsWith("https://")) {
                candidate
            } else {
                "https://$candidate"
            }
            return withScheme.trimEnd('/')
        }
    }
}
