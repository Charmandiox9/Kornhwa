package cl.didg.kornhwa.data.remote

import cl.didg.kornhwa.BuildConfig
import cl.didg.kornhwa.data.local.SessionStore
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit

class ApiClient(
    private val sessionStore: SessionStore,
    initialBaseUrl: String = BuildConfig.DEFAULT_API_URL,
    initialToken: String? = null,
) {
    @Volatile
    private var currentBaseUrl: String = SessionStore.normalizeBaseUrl(initialBaseUrl)

    @Volatile
    private var currentToken: String? = initialToken?.takeIf { it.isNotBlank() }

    @Volatile
    private var capturedSignInToken: String? = null

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        explicitNulls = false
    }

    val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val request = chain.request()
            val token = currentToken
            val updatedRequest = if (!token.isNullOrBlank() && request.header("Authorization") == null) {
                request.newBuilder()
                    .header("Authorization", "Bearer $token")
                    .build()
            } else {
                request
            }

            val response = chain.proceed(updatedRequest)
            val path = request.url.encodedPath
            if ((path.endsWith("/api/auth/sign-in/email") || path.endsWith("/api/auth/sign-up/email")) &&
                response.isSuccessful
            ) {
                response.header("set-auth-token")?.takeIf { it.isNotBlank() }?.let { headerToken ->
                    capturedSignInToken = headerToken
                    currentToken = headerToken
                }
            }
            response
        }
        .build()

    @Volatile
    private var apiInstance: KornhwaApi = createApi(currentBaseUrl)

    private fun createApi(baseUrl: String): KornhwaApi {
        val normalized = SessionStore.normalizeBaseUrl(baseUrl)
        return Retrofit.Builder()
            .baseUrl("$normalized/")
            .client(okHttpClient)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(KornhwaApi::class.java)
    }

    fun getBaseUrl(): String = currentBaseUrl

    fun getToken(): String? = currentToken

    fun api(): KornhwaApi = apiInstance

    fun updateToken(token: String?) {
        currentToken = token?.takeIf { it.isNotBlank() }
    }

    fun updateBaseUrl(baseUrl: String) {
        val normalized = SessionStore.normalizeBaseUrl(baseUrl)
        if (normalized != currentBaseUrl) {
            currentBaseUrl = normalized
            apiInstance = createApi(normalized)
        }
    }

    suspend fun signIn(email: String, password: String): SignInResponse {
        capturedSignInToken = null
        val response = apiInstance.signIn(SignInRequest(email = email.trim(), password = password))
        if (!response.isSuccessful) {
            val message = when (response.code()) {
                401 -> "Correo o contraseña incorrectos."
                403 -> "No fue posible iniciar sesión con esta cuenta."
                else -> "Error al iniciar sesión (${response.code()})."
            }
            throw IllegalStateException(message)
        }
        val body = response.body() ?: SignInResponse()
        val token = capturedSignInToken
            ?: response.headers()["set-auth-token"]?.takeIf { it.isNotBlank() }
            ?: body.token?.takeIf { it.isNotBlank() }
        if (token != null) {
            currentToken = token
            sessionStore.saveToken(token)
        }
        return body.copy(token = token)
    }

    suspend fun signUp(name: String, email: String, password: String): SignInResponse {
        capturedSignInToken = null
        val response = apiInstance.signUp(
            SignUpRequest(
                name = name.trim(),
                email = email.trim(),
                password = password,
            ),
        )
        if (!response.isSuccessful) {
            val message = when (response.code()) {
                409, 422 -> "Ya existe una cuenta con este correo o los datos no son válidos."
                400 -> "Revisa los datos ingresados (la contraseña debe tener al menos 8 caracteres)."
                else -> "Error al crear la cuenta (${response.code()})."
            }
            throw IllegalStateException(message)
        }
        val body = response.body() ?: SignInResponse()
        val token = capturedSignInToken
            ?: response.headers()["set-auth-token"]?.takeIf { it.isNotBlank() }
            ?: body.token?.takeIf { it.isNotBlank() }
        if (token != null) {
            currentToken = token
            sessionStore.saveToken(token)
        }
        return body.copy(token = token)
    }

    suspend fun signOut() {
        runCatching { apiInstance.signOut() }
        currentToken = null
        capturedSignInToken = null
        sessionStore.clearToken()
    }

    suspend fun fetchCollection(): CollectionResponse {
        return CollectionResponse(items = apiInstance.libraryCollection())
    }
}

fun resolveMediaUrl(baseUrl: String, path: String?): String? {
    val trimmed = path?.trim().orEmpty()
    if (trimmed.isEmpty()) return null
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
        return trimmed
    }
    val base = SessionStore.normalizeBaseUrl(baseUrl)
    return if (trimmed.startsWith("/")) {
        "$base$trimmed"
    } else {
        "$base/$trimmed"
    }
}
