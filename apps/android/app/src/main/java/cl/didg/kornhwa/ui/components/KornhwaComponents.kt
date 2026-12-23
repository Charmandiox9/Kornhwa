package cl.didg.kornhwa.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BrokenImage
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cl.didg.kornhwa.data.remote.resolveMediaUrl
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Danger
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Surface
import cl.didg.kornhwa.ui.theme.SurfaceRaised
import coil3.compose.AsyncImage

fun formatWorkType(type: String): String = when (type.uppercase()) {
    "MANGA" -> "Manga"
    "MANHWA" -> "Manhwa"
    "MANHUA" -> "Manhua"
    "COMIC" -> "Cómic"
    else -> type.lowercase().replaceFirstChar { it.uppercase() }
}

fun formatWorkStatus(status: String): String = when (status.uppercase()) {
    "ONGOING" -> "En publicación"
    "COMPLETED" -> "Finalizado"
    "HIATUS" -> "En pausa"
    "CANCELLED" -> "Cancelado"
    else -> status.lowercase().replaceFirstChar { it.uppercase() }
}

fun formatCollectionStatus(status: String): String = when (status.uppercase()) {
    "READING" -> "Leyendo"
    "FOLLOWING" -> "Siguiendo"
    "PLAN_TO_READ" -> "Pendiente"
    "COMPLETED" -> "Completado"
    "PAUSED" -> "En pausa"
    "DROPPED" -> "Abandonado"
    else -> status.lowercase().replaceFirstChar { it.uppercase() }
}

fun isAdultRating(rating: String?): Boolean {
    val normalized = rating?.trim()?.uppercase().orEmpty()
    return normalized == "ADULT" || normalized == "NSFW" || normalized == "EROTICA" ||
        normalized == "18+" || normalized == "+18" || normalized == "R18"
}

@Composable
fun WorkCoverImage(
    baseUrl: String,
    coverPath: String?,
    contentDescription: String,
    modifier: Modifier = Modifier,
) {
    val url = resolveMediaUrl(baseUrl, coverPath)
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(SurfaceRaised)
            .border(1.dp, Line, RoundedCornerShape(12.dp)),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = Icons.Outlined.BrokenImage,
            contentDescription = null,
            tint = Muted.copy(alpha = 0.35f),
            modifier = Modifier.size(28.dp),
        )
        if (url != null) {
            AsyncImage(
                model = url,
                contentDescription = contentDescription,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

@Composable
fun WorkPosterCard(
    baseUrl: String,
    title: String,
    coverPath: String?,
    type: String,
    subtitle: String? = null,
    contentRating: String? = null,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(0.72f),
        ) {
            WorkCoverImage(
                baseUrl = baseUrl,
                coverPath = coverPath,
                contentDescription = title,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .align(Alignment.BottomCenter)
                    .clip(RoundedCornerShape(bottomStart = 12.dp, bottomEnd = 12.dp))
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(Color.Transparent, Color(0xCC101014)),
                        ),
                    ),
            )
            Box(
                modifier = Modifier
                    .padding(6.dp)
                    .align(Alignment.TopStart)
                    .clip(RoundedCornerShape(6.dp))
                    .background(Color(0xD9101014))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = formatWorkType(type),
                    style = MaterialTheme.typography.labelSmall,
                    color = Accent,
                )
            }
            if (isAdultRating(contentRating)) {
                Box(
                    modifier = Modifier
                        .padding(6.dp)
                        .align(Alignment.TopEnd)
                        .clip(RoundedCornerShape(6.dp))
                        .background(Danger.copy(alpha = 0.92f))
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = "+18",
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                        color = Ink,
                    )
                }
            }
        }
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmall,
            color = Ink,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        if (!subtitle.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = subtitle,
                style = MaterialTheme.typography.labelMedium,
                color = Muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun LoadingState(
    message: String = "Cargando…",
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        CircularProgressIndicator(
            color = Primary,
            trackColor = SurfaceRaised,
        )
        Spacer(modifier = Modifier.height(14.dp))
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = Muted,
        )
    }
}

@Composable
fun EmptyState(
    title: String,
    description: String,
    icon: ImageVector = Icons.Outlined.Inbox,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 32.dp, vertical = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier
                .size(56.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(Surface)
                .border(1.dp, Line, RoundedCornerShape(16.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = Accent,
                modifier = Modifier.size(28.dp),
            )
        }
        Spacer(modifier = Modifier.height(16.dp))
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            color = Ink,
            textAlign = TextAlign.Center,
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = description,
            style = MaterialTheme.typography.bodyMedium,
            color = Muted,
            textAlign = TextAlign.Center,
        )
        if (actionLabel != null && onAction != null) {
            Spacer(modifier = Modifier.height(18.dp))
            Button(
                onClick = onAction,
                colors = ButtonDefaults.buttonColors(containerColor = Primary, contentColor = Ink),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(text = actionLabel)
            }
        }
    }
}

@Composable
fun ErrorState(
    message: String,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    EmptyState(
        title = "No se pudo cargar",
        description = message,
        icon = Icons.Outlined.CloudOff,
        actionLabel = "Reintentar",
        onAction = onRetry,
        modifier = modifier,
    )
}
