package cl.didg.kornhwa.data.remote

import kotlinx.serialization.Serializable

@Serializable
data class SignInRequest(
    val email: String,
    val password: String,
)

@Serializable
data class SignUpRequest(
    val name: String,
    val email: String,
    val password: String,
)

@Serializable
data class AuthUserDto(
    val id: String? = null,
    val email: String? = null,
    val name: String? = null,
)

@Serializable
data class SignInResponse(
    val token: String? = null,
    val user: AuthUserDto? = null,
)

@Serializable
data class MeResponse(
    val id: String,
    val email: String,
    val name: String? = null,
    val roles: List<String> = emptyList(),
    val showAdultContent: Boolean = false,
)

@Serializable
data class UpdateMeRequest(
    val name: String? = null,
    val showAdultContent: Boolean? = null,
)

@Serializable
data class CatalogSummaryResponse(
    val items: List<WorkCardDto> = emptyList(),
    val total: Int? = null,
    val page: Int? = null,
    val nextCursor: String? = null,
    val hasMore: Boolean = false,
)

@Serializable
data class LatestFeedResponse(
    val items: List<LatestChapterDto> = emptyList(),
    val nextCursor: String? = null,
    val hasMore: Boolean = false,
)

@Serializable
data class LatestChapterWorkDto(
    val id: String,
    val slug: String? = null,
    val title: String,
    val type: String,
    val status: String,
    val synopsis: String? = null,
    val coverUrl: String? = null,
    val chapterCount: Int = 0,
)

@Serializable
data class LatestChapterDto(
    val id: String,
    val title: String? = null,
    val number: String,
    val publishedAt: String? = null,
    val editorialOrder: Int? = null,
    val coverUrl: String? = null,
    val work: LatestChapterWorkDto,
)

@Serializable
data class WorkCardDto(
    val id: String,
    val title: String,
    val type: String,
    val status: String,
    val synopsis: String? = null,
    val demography: String? = null,
    val coverUrl: String? = null,
    val chapterCount: Int = 0,
    val ratingAverage: Double? = null,
    val ratingCount: Int = 0,
    val contentRating: String? = null,
)

@Serializable
data class WorkDetailDto(
    val id: String,
    val title: String,
    val type: String,
    val status: String,
    val synopsis: String? = null,
    val author: String? = null,
    val artist: String? = null,
    val demography: String? = null,
    val contentRating: String? = null,
    val coverUrl: String? = null,
    val genres: List<String> = emptyList(),
    val downloadsEnabled: Boolean = false,
    val chapterCount: Int = 0,
    val latestChapterCoverUrl: String? = null,
)

@Serializable
data class ChapterSummaryDto(
    val id: String,
    val title: String? = null,
    val number: String,
    val publishedAt: String? = null,
    val editorialOrder: Int? = null,
    val coverUrl: String? = null,
)

@Serializable
data class WorkChaptersResponse(
    val items: List<ChapterSummaryDto> = emptyList(),
    val total: Int? = null,
    val hasMore: Boolean = false,
    val nextCursor: String? = null,
)

@Serializable
data class CollectionWorkDto(
    val id: String,
    val title: String,
    val type: String,
    val status: String,
    val coverUrl: String? = null,
    val latestChapter: ChapterSummaryDto? = null,
)

@Serializable
data class CollectionNextChapterDto(
    val id: String,
    val number: String,
    val title: String? = null,
)

@Serializable
data class CollectionEntryDto(
    val workId: String,
    val status: String,
    val note: String? = null,
    val updatedAt: String? = null,
    val chapterCount: Int = 0,
    val readCount: Int = 0,
    val nextUnreadChapter: CollectionNextChapterDto? = null,
    val work: CollectionWorkDto,
)

@Serializable
data class CollectionResponse(
    val items: List<CollectionEntryDto> = emptyList(),
)

@Serializable
data class ReaderPageDto(
    val id: String,
    val stableId: String,
    val width: Int = 0,
    val height: Int = 0,
)

@Serializable
data class ReaderWorkDto(
    val id: String,
    val title: String,
    val type: String,
    val coverUrl: String? = null,
)

@Serializable
data class ChapterReadResponse(
    val id: String,
    val number: String,
    val title: String? = null,
    val work: ReaderWorkDto,
    val prevChapterId: String? = null,
    val nextChapterId: String? = null,
    val pages: List<ReaderPageDto> = emptyList(),
)

@Serializable
data class ReadingProgressDto(
    val chapterId: String? = null,
    val pageId: String? = null,
    val position: Double? = null,
    val version: Int = 0,
)

@Serializable
data class SavedChapterRefDto(
    val id: String,
    val number: String,
)

@Serializable
data class WorkCollectionStateDto(
    val status: String,
    val updatedAt: String? = null,
)

@Serializable
data class WorkReadingStateDto(
    val collection: WorkCollectionStateDto? = null,
    val progress: ReadingProgressDto? = null,
    val readChapterIds: List<String> = emptyList(),
    val savedChapter: SavedChapterRefDto? = null,
    val nextUnreadChapter: SavedChapterRefDto? = null,
)

@Serializable
data class UpdateProgressRequest(
    val chapterId: String,
    val pageId: String,
    val position: Double,
    val version: Int,
)

@Serializable
data class UpsertCollectionRequest(
    val status: String,
)

@Serializable
data class UpsertRatingRequest(
    val score: Int,
)

@Serializable
data class OrganizerResponse(
    val favorite: Boolean = false,
    val rating: Int? = null,
)

@Serializable
data class FavoriteResponse(
    val favorite: Boolean = false,
)

@Serializable
data class RatingResponse(
    val workId: String? = null,
    val score: Int? = null,
)

@Serializable
data class HistoryChapterDto(
    val id: String,
    val number: String,
    val title: String? = null,
)

@Serializable
data class HistoryWorkDto(
    val id: String,
    val slug: String? = null,
    val title: String,
    val type: String,
    val coverUrl: String? = null,
)

@Serializable
data class HistoryItemDto(
    val chapterId: String,
    val readAt: String? = null,
    val chapter: HistoryChapterDto,
    val work: HistoryWorkDto,
)

@Serializable
data class HistoryResponse(
    val items: List<HistoryItemDto> = emptyList(),
)

@Serializable
data class RecommendationsResponse(
    val basedOnGenres: List<String> = emptyList(),
    val items: List<WorkCardDto> = emptyList(),
)

@Serializable
data class RelatedWorksResponse(
    val items: List<WorkCardDto> = emptyList(),
    val total: Int = 0,
)

@Serializable
data class NotificationItemDto(
    val id: String,
    val workTitle: String,
    val number: String,
    val title: String? = null,
    val publishedAt: String? = null,
    val read: Boolean = false,
)

@Serializable
data class NotificationsResponse(
    val unread: Int = 0,
    val total: Int = 0,
    val items: List<NotificationItemDto> = emptyList(),
)
