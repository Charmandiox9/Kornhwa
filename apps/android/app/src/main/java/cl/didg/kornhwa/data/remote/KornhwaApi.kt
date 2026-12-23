package cl.didg.kornhwa.data.remote

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

interface KornhwaApi {
    @POST("api/auth/sign-in/email")
    suspend fun signIn(@Body body: SignInRequest): Response<SignInResponse>

    @POST("api/auth/sign-out")
    suspend fun signOut(): Response<Unit>

    @GET("api/me")
    suspend fun me(): MeResponse

    @PATCH("api/me")
    suspend fun updateMe(
        @Body body: UpdateMeRequest,
        @Header("X-Kornhwa") header: String = "account",
    ): MeResponse

    @GET("api/catalog/summary")
    suspend fun catalogSummary(
        @Query("q") q: String? = null,
        @Query("type") type: String? = null,
        @Query("sort") sort: String? = null,
        @Query("featured") featured: String? = null,
        @Query("limit") limit: Int = 24,
        @Query("page") page: Int? = null,
        @Query("cursor") cursor: String? = null,
    ): CatalogSummaryResponse

    @GET("api/catalog/latest")
    suspend fun catalogLatest(
        @Query("type") type: String? = null,
        @Query("limit") limit: Int = 18,
        @Query("cursor") cursor: String? = null,
    ): LatestFeedResponse

    @GET("api/catalog/works/{id}")
    suspend fun workDetail(@Path("id") id: String): WorkDetailDto

    @GET("api/catalog/works/{id}/chapters")
    suspend fun workChapters(
        @Path("id") id: String,
        @Query("order") order: String = "desc",
        @Query("limit") limit: Int = 50,
        @Query("cursor") cursor: String? = null,
    ): WorkChaptersResponse

    @GET("api/library/collection")
    suspend fun libraryCollection(): List<CollectionEntryDto>

    @GET("api/catalog/chapters/{id}")
    suspend fun chapterRead(@Path("id") id: String): ChapterReadResponse

    @GET("api/library/works/{workId}")
    suspend fun libraryWorkState(@Path("workId") workId: String): WorkReadingStateDto

    @PUT("api/library/progress/{workId}")
    suspend fun updateReadingProgress(
        @Path("workId") workId: String,
        @Body body: UpdateProgressRequest,
        @Header("X-Kornhwa") header: String = "library",
    ): ReadingProgressDto

    @POST("api/library/read/{chapterId}")
    suspend fun markChapterRead(
        @Path("chapterId") chapterId: String,
        @Header("X-Kornhwa") header: String = "library",
    ): Response<Unit>
}
