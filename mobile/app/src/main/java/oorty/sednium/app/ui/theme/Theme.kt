package oorty.sednium.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat

private val SedniumLightColors = lightColorScheme(
    primary = SedniumColors.Orange,
    onPrimary = SedniumColors.Milk,
    background = SedniumColors.Milk,
    onBackground = SedniumColors.Orange,
    surface = SedniumColors.Milk,
    onSurface = SedniumColors.Orange,
    surfaceVariant = OrangeAlpha.a05,
    onSurfaceVariant = SedniumColors.Orange,
    outline = OrangeAlpha.a30,
    outlineVariant = OrangeAlpha.a20,
    error = SedniumColors.Red600,
    onError = SedniumColors.White,
    errorContainer = SedniumColors.Red100,
    onErrorContainer = SedniumColors.Red800
)

private val SedniumDarkColors = darkColorScheme(
    primary = SedniumColors.DarkOrange,
    onPrimary = SedniumColors.Milk,
    background = SedniumColors.DarkBackground,
    onBackground = SedniumColors.Gray100,
    surface = SedniumColors.DarkSurface,
    onSurface = SedniumColors.Gray100,
    surfaceVariant = SedniumColors.DarkSurfaceAlt,
    onSurfaceVariant = SedniumColors.Gray300,
    outline = Color(0xFF27272A),
    outlineVariant = Color(0xFF1F1F23),
    error = SedniumColors.Red500,
    onError = SedniumColors.White,
    errorContainer = SedniumColors.Red900,
    onErrorContainer = SedniumColors.Red100
)

/** Exposes a simple boolean so deep components can branch like the TSX did with `isDark`. */
val LocalSedniumIsDark = staticCompositionLocalOf { false }

@Composable
fun SedniumTheme(
    darkTheme: Boolean = false,
    fontOption: oorty.sednium.app.model.AppFontOption = oorty.sednium.app.model.AppFontOption.URBANIST,
    useSerif: Boolean? = null,
    content: @Composable () -> Unit
) {
    val effectiveFont = if (useSerif == true && fontOption == oorty.sednium.app.model.AppFontOption.URBANIST) {
        oorty.sednium.app.model.AppFontOption.CRIMSON_PRO
    } else {
        fontOption
    }
    val colors = if (darkTheme) SedniumDarkColors else SedniumLightColors
    val typography = getSedniumTypography(fontOption = effectiveFont)

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? android.app.Activity)?.window ?: return@SideEffect
            val statusBarColor = if (darkTheme) android.graphics.Color.parseColor("#0F0F10") else android.graphics.Color.parseColor("#FDFBF7")
            window.statusBarColor = statusBarColor
            window.navigationBarColor = statusBarColor
            val insetsController = WindowCompat.getInsetsController(window, view)
            insetsController.isAppearanceLightStatusBars = !darkTheme
            insetsController.isAppearanceLightNavigationBars = !darkTheme
        }
    }

    androidx.compose.runtime.CompositionLocalProvider(LocalSedniumIsDark provides darkTheme) {
        MaterialTheme(
            colorScheme = colors,
            typography = typography,
            shapes = SedniumShapes,
            content = content
        )
    }
}

