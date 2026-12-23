package cl.didg.kornhwa.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import cl.didg.kornhwa.data.remote.ApiClient
import cl.didg.kornhwa.data.remote.MeResponse
import cl.didg.kornhwa.data.remote.UpdateMeRequest
import cl.didg.kornhwa.ui.theme.Accent
import cl.didg.kornhwa.ui.theme.Danger
import cl.didg.kornhwa.ui.theme.Ink
import cl.didg.kornhwa.ui.theme.Line
import cl.didg.kornhwa.ui.theme.Muted
import cl.didg.kornhwa.ui.theme.Primary
import cl.didg.kornhwa.ui.theme.Success
import cl.didg.kornhwa.ui.theme.Surface
import cl.didg.kornhwa.ui.theme.SurfaceRaised
import kotlinx.coroutines.launch

@Composable
fun ProfileScreen(
    apiClient: ApiClient,
    baseUrl: String,
    currentUser: MeResponse?,
    isCheckingSession: Boolean,
    onSignedIn: (MeResponse) -> Unit,
    onUserUpdated: (MeResponse) -> Unit,
    onSignedOut: () -> Unit,
    onBaseUrlChanged: suspend (String) -> Unit,
) {
    val scope = rememberCoroutineScope()

    var isSignUpMode by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var serverExpanded by remember { mutableStateOf(false) }
    var serverInput by remember(baseUrl) { mutableStateOf(baseUrl) }
    var isSubmitting by remember { mutableStateOf(false) }
    var isUpdatingAdult by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var statusMessage by remember { mutableStateOf<String?>(null) }
    var isSuccessStatus by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = "Perfil",
            style = MaterialTheme.typography.headlineMedium,
            color = Ink,
        )

        if (isCheckingSession && currentUser == null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Surface)
                    .border(1.dp, Line, RoundedCornerShape(12.dp))
                    .padding(18.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(20.dp),
                    strokeWidth = 2.dp,
                    color = Primary,
                )
                Text(text = "Comprobando sesión…", color = Muted)
            }
        }

        if (currentUser == null) {
            // Sign-in / Sign-up form
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(Surface)
                    .border(1.dp, Line, RoundedCornerShape(16.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(SurfaceRaised)
                        .border(1.dp, Line, RoundedCornerShape(10.dp))
                        .padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    listOf(false to "Iniciar sesión", true to "Crear cuenta").forEach { (signUp, label) ->
                        val active = isSignUpMode == signUp
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (active) Primary else SurfaceRaised)
                                .clickable {
                                    isSignUpMode = signUp
                                    errorMessage = null
                                    statusMessage = null
                                    isSuccessStatus = false
                                }
                                .padding(vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelLarge.copy(
                                    fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
                                ),
                                color = if (active) Ink else Muted,
                            )
                        }
                    }
                }

                Text(
                    text = if (isSignUpMode) "Crea tu cuenta en Kornhwa" else "Inicia sesión en Kornhwa",
                    style = MaterialTheme.typography.titleLarge,
                    color = Ink,
                )
                Text(
                    text = if (isSignUpMode) {
                        "Guarda tu biblioteca, historial y progreso de lectura en todos tus dispositivos."
                    } else {
                        "Accede a tu biblioteca, historial y preferencias de contenido."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                )

                if (isSignUpMode) {
                    OutlinedTextField(
                        value = name,
                        onValueChange = {
                            name = it
                            errorMessage = null
                        },
                        label = { Text("Nombre") },
                        singleLine = true,
                        shape = RoundedCornerShape(10.dp),
                        colors = profileFieldColors(),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                OutlinedTextField(
                    value = email,
                    onValueChange = {
                        email = it
                        errorMessage = null
                    },
                    label = { Text("Correo electrónico") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    shape = RoundedCornerShape(10.dp),
                    colors = profileFieldColors(),
                    modifier = Modifier.fillMaxWidth(),
                )

                OutlinedTextField(
                    value = password,
                    onValueChange = {
                        password = it
                        errorMessage = null
                    },
                    label = { Text(if (isSignUpMode) "Contraseña (mín. 8 caracteres)" else "Contraseña") },
                    singleLine = true,
                    visualTransformation = if (showPassword) {
                        VisualTransformation.None
                    } else {
                        PasswordVisualTransformation()
                    },
                    trailingIcon = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(
                                imageVector = if (showPassword) {
                                    Icons.Outlined.VisibilityOff
                                } else {
                                    Icons.Outlined.Visibility
                                },
                                contentDescription = if (showPassword) "Ocultar contraseña" else "Mostrar contraseña",
                                tint = Muted,
                            )
                        }
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    shape = RoundedCornerShape(10.dp),
                    colors = profileFieldColors(),
                    modifier = Modifier.fillMaxWidth(),
                )

                // Collapsible Server section
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(SurfaceRaised)
                        .border(1.dp, Line, RoundedCornerShape(10.dp)),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { serverExpanded = !serverExpanded }
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Dns,
                                contentDescription = null,
                                tint = Accent,
                                modifier = Modifier.size(18.dp),
                            )
                            Text(
                                text = "Servidor",
                                style = MaterialTheme.typography.titleSmall,
                                color = Ink,
                            )
                        }
                        Icon(
                            imageVector = if (serverExpanded) {
                                Icons.Outlined.ExpandLess
                            } else {
                                Icons.Outlined.ExpandMore
                            },
                            contentDescription = null,
                            tint = Muted,
                        )
                    }
                    AnimatedVisibility(visible = serverExpanded) {
                        Column(
                            modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            OutlinedTextField(
                                value = serverInput,
                                onValueChange = { serverInput = it },
                                label = { Text("URL del servidor") },
                                placeholder = { Text("https://kornhwa.didg.cl") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                                shape = RoundedCornerShape(10.dp),
                                colors = profileFieldColors(),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Text(
                                text = "Usa tu IP local (http://...) para pruebas en red LAN.",
                                style = MaterialTheme.typography.labelMedium,
                                color = Muted,
                            )
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        onBaseUrlChanged(serverInput)
                                        statusMessage = "Servidor actualizado."
                                        errorMessage = null
                                    }
                                },
                                shape = RoundedCornerShape(10.dp),
                            ) {
                                Text(text = "Aplicar servidor", color = Accent)
                            }
                        }
                    }
                }

                if (errorMessage != null) {
                    Text(
                        text = errorMessage.orEmpty(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = Danger,
                    )
                }
                if (statusMessage != null) {
                    Text(
                        text = statusMessage.orEmpty(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = if (isSuccessStatus) Success else Accent,
                    )
                }

                Button(
                    onClick = {
                        if (isSignUpMode) {
                            if (name.isBlank() || email.isBlank() || password.length < 8) {
                                errorMessage = "Completa nombre, correo y una contraseña de al menos 8 caracteres."
                                return@Button
                            }
                            scope.launch {
                                isSubmitting = true
                                errorMessage = null
                                statusMessage = null
                                isSuccessStatus = false
                                runCatching {
                                    if (serverInput.trim() != baseUrl) {
                                        onBaseUrlChanged(serverInput)
                                    }
                                    val result = apiClient.signUp(name, email, password)
                                    if (!result.token.isNullOrBlank()) {
                                        apiClient.api().me()
                                    } else {
                                        null
                                    }
                                }.onSuccess { me ->
                                    password = ""
                                    if (me != null) {
                                        onSignedIn(me)
                                    } else {
                                        statusMessage = "Cuenta creada. Revisa tu correo electrónico para verificarla antes de iniciar sesión."
                                        isSuccessStatus = true
                                        isSignUpMode = false
                                    }
                                }.onFailure { err ->
                                    errorMessage = err.localizedMessage ?: "No se pudo crear la cuenta."
                                }
                                isSubmitting = false
                            }
                        } else {
                            if (email.isBlank() || password.isBlank()) {
                                errorMessage = "Completa tu correo y contraseña."
                                return@Button
                            }
                            scope.launch {
                                isSubmitting = true
                                errorMessage = null
                                statusMessage = null
                                isSuccessStatus = false
                                runCatching {
                                    if (serverInput.trim() != baseUrl) {
                                        onBaseUrlChanged(serverInput)
                                    }
                                    apiClient.signIn(email, password)
                                    apiClient.api().me()
                                }.onSuccess { me ->
                                    password = ""
                                    onSignedIn(me)
                                }.onFailure { err ->
                                    errorMessage = err.localizedMessage ?: "No se pudo iniciar sesión."
                                }
                                isSubmitting = false
                            }
                        }
                    },
                    enabled = !isSubmitting,
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Primary, contentColor = Ink),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp),
                ) {
                    if (isSubmitting) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = Ink,
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                    }
                    Text(
                        text = when {
                            isSubmitting && isSignUpMode -> "Creando cuenta…"
                            isSubmitting -> "Ingresando…"
                            isSignUpMode -> "Crear cuenta"
                            else -> "Iniciar sesión"
                        },
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        } else {
            // Signed-in profile
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(Surface)
                    .border(1.dp, Line, RoundedCornerShape(16.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(52.dp)
                            .clip(CircleShape)
                            .background(Primary.copy(alpha = 0.22f))
                            .border(1.dp, Primary.copy(alpha = 0.45f), CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Person,
                            contentDescription = null,
                            tint = Accent,
                            modifier = Modifier.size(26.dp),
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = currentUser.name?.takeIf { it.isNotBlank() } ?: "Usuario de Kornhwa",
                            style = MaterialTheme.typography.titleLarge,
                            color = Ink,
                        )
                        Text(
                            text = currentUser.email,
                            style = MaterialTheme.typography.bodyMedium,
                            color = Muted,
                        )
                    }
                }

                if (currentUser.roles.isNotEmpty()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        currentUser.roles.forEach { role ->
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(SurfaceRaised)
                                    .border(1.dp, Line, RoundedCornerShape(8.dp))
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                            ) {
                                Text(
                                    text = role,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Accent,
                                )
                            }
                        }
                    }
                }
            }

            // Preferences
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(Surface)
                    .border(1.dp, Line, RoundedCornerShape(16.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    text = "Preferencias",
                    style = MaterialTheme.typography.titleMedium,
                    color = Ink,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                        Text(
                            text = "Mostrar contenido para adultos (+18)",
                            style = MaterialTheme.typography.titleSmall,
                            color = Ink,
                        )
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = "Actívalo para incluir obras marcadas como +18 en el catálogo y las novedades.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = Muted,
                        )
                    }
                    Switch(
                        checked = currentUser.showAdultContent,
                        enabled = !isUpdatingAdult,
                        onCheckedChange = { enabled ->
                            scope.launch {
                                isUpdatingAdult = true
                                errorMessage = null
                                runCatching {
                                    apiClient.api().updateMe(
                                        body = UpdateMeRequest(showAdultContent = enabled),
                                        header = "account",
                                    )
                                }.onSuccess { updated ->
                                    onUserUpdated(updated)
                                    statusMessage = if (updated.showAdultContent) {
                                        "Contenido +18 habilitado."
                                    } else {
                                        "Contenido +18 oculto."
                                    }
                                }.onFailure { err ->
                                    errorMessage = err.localizedMessage
                                        ?: "No se pudo actualizar la preferencia."
                                }
                                isUpdatingAdult = false
                            }
                        },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Ink,
                            checkedTrackColor = Primary,
                            uncheckedThumbColor = Muted,
                            uncheckedTrackColor = SurfaceRaised,
                        ),
                    )
                }

                Text(
                    text = "Servidor actual: $baseUrl",
                    style = MaterialTheme.typography.labelMedium,
                    color = Muted,
                )

                if (errorMessage != null) {
                    Text(
                        text = errorMessage.orEmpty(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = Danger,
                    )
                }
                if (statusMessage != null) {
                    Text(
                        text = statusMessage.orEmpty(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = Accent,
                    )
                }
            }

            OutlinedButton(
                onClick = {
                    scope.launch {
                        apiClient.signOut()
                        onSignedOut()
                    }
                },
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp),
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.Logout,
                    contentDescription = null,
                    tint = Danger,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(text = "Cerrar sesión", color = Danger)
            }
        }
    }
}

@Composable
private fun profileFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedContainerColor = SurfaceRaised,
    unfocusedContainerColor = SurfaceRaised,
    focusedBorderColor = Primary,
    unfocusedBorderColor = Line,
    focusedTextColor = Ink,
    unfocusedTextColor = Ink,
    cursorColor = Accent,
    focusedLabelColor = Accent,
    unfocusedLabelColor = Muted,
)
