package cl.didg.kornhwa.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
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
    private val readerDimKey = floatPreferencesKey("reader_dim")
    private val readerKeepScreenOnKey = booleanPreferencesKey("reader_keep_screen_on")

    private fun readerModeKey(workId: String) = stringPreferencesKey("reader_mode_$workId")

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

    suspend fun getReaderMode(workId: String): String? {
        if (workId.isBlank()) return null
        return context.sessionDataStore.data.first()[readerModeKey(workId)]
    }

    suspend fun saveReaderMode(workId: String, mode: String) {
        if (workId.isBlank()) return
        context.sessionDataStore.edit { prefs ->
            prefs[readerModeKey(workId)] = mode
        }
    }

    val readerDim: Flow<Float> = context.sessionDataStore.data.map { prefs ->
        (prefs[readerDimKey] ?: 0f).coerceIn(0f, 0.65f)
    }

    suspend fun getReaderDim(): Float = readerDim.first()

    suspend fun saveReaderDim(dim: Float) {
        val clamped = dim.coerceIn(0f, 0.65f)
        context.sessionDataStore.edit { prefs ->
            prefs[readerDimKey] = clamped
        }
    }

    val readerKeepScreenOn: Flow<Boolean> = context.sessionDataStore.data.map { prefs ->
        prefs[readerKeepScreenOnKey] ?: false
    }

    suspend fun getReaderKeepScreenOn(): Boolean = readerKeepScreenOn.first()

    suspend fun saveReaderKeepScreenOn(enabled: Boolean) {
        context.sessionDataStore.edit { prefs ->
            prefs[readerKeepScreenOnKey] = enabled
        }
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
