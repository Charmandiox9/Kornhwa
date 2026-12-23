package cl.didg.kornhwa.data.remote

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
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

    @POST("api/auth/sign-up/email")
    suspend fun signUp(@Body body: SignUpRequest): Response<SignInResponse>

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

    @GET("api/catalog/works/{id}/related")
    suspend fun relatedWorks(
        @Path("id") id: String,
        @Query("limit") limit: Int = 6,
    ): RelatedWorksResponse

    @GET("api/catalog/works/{id}/chapters")
    suspend fun workChapters(
        @Path("id") id: String,
        @Query("order") order: String = "desc",
        @Query("limit") limit: Int = 50,
        @Query("cursor") cursor: String? = null,
    ): WorkChaptersResponse

    @GET("api/library/collection")
    suspend fun libraryCollection(): List<CollectionEntryDto>

    @PUT("api/library/collection/{workId}")
    suspend fun upsertCollection(
        @Path("workId") workId: String,
        @Body body: UpsertCollectionRequest,
        @Header("X-Kornhwa") header: String = "library",
    ): Response<Unit>

    @DELETE("api/library/collection/{workId}")
    suspend fun removeCollection(
        @Path("workId") workId: String,
        @Header("X-Kornhwa") header: String = "library",
    ): Response<Unit>

    @GET("api/library/organizer")
    suspend fun libraryOrganizer(@Query("workId") workId: String): OrganizerResponse

    @PUT("api/library/favorites/{workId}")
    suspend fun addFavorite(
        @Path("workId") workId: String,
        @Header("X-Kornhwa") header: String = "library",
    ): FavoriteResponse

    @DELETE("api/library/favorites/{workId}")
    suspend fun removeFavorite(
        @Path("workId") workId: String,
        @Header("X-Kornhwa") header: String = "library",
    ): FavoriteResponse

    @PUT("api/library/ratings/{workId}")
    suspend fun upsertRating(
        @Path("workId") workId: String,
        @Body body: UpsertRatingRequest,
        @Header("X-Kornhwa") header: String = "library",
    ): RatingResponse

    @DELETE("api/library/ratings/{workId}")
    suspend fun removeRating(
        @Path("workId") workId: String,
        @Header("X-Kornhwa") header: String = "library",
    ): RatingResponse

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

    @DELETE("api/library/read/{chapterId}")
    suspend fun unmarkChapterRead(
        @Path("chapterId") chapterId: String,
        @Header("X-Kornhwa") header: String = "library",
    ): Response<Unit>

    @POST("api/library/read-up-to/{chapterId}")
    suspend fun markChaptersReadUpTo(
        @Path("chapterId") chapterId: String,
        @Header("X-Kornhwa") header: String = "library",
    ): Response<Unit>

    @GET("api/library/history")
    suspend fun libraryHistory(@Query("limit") limit: Int = 24): HistoryResponse

    @GET("api/library/recommendations")
    suspend fun libraryRecommendations(@Query("limit") limit: Int = 8): RecommendationsResponse

    @GET("api/library/notifications")
    suspend fun libraryNotifications(@Query("limit") limit: Int = 30): NotificationsResponse

    @PUT("api/library/notifications/read-all")
    suspend fun markAllNotificationsRead(
        @Header("X-Kornhwa") header: String = "library",
    ): Response<Unit>

    @PUT("api/library/notifications/{chapterId}/read")
    suspend fun markNotificationRead(
        @Path("chapterId") chapterId: String,
        @Header("X-Kornhwa") header: String = "library",
    ): Response<Unit>
}
