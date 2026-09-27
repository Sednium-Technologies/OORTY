package oorty.sednium.app.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import oorty.sednium.app.R
import oorty.sednium.app.model.AppFontOption

/**
 * Urbanist is the default, primary brand font for Oorty across both PC and Mobile,
 * providing clean geometric modern sans-serif typography.
 *
 * Crimson Pro and Super Warming remain available as alternative font options.
 */
val UrbanistFont: FontFamily = try {
    FontFamily(
        Font(R.font.urbanist_regular, FontWeight.Normal),
        Font(R.font.urbanist_medium, FontWeight.Medium),
        Font(R.font.urbanist_semibold, FontWeight.SemiBold),
        Font(R.font.urbanist_bold, FontWeight.Bold),
        Font(R.font.urbanist_italic, FontWeight.Normal, FontStyle.Italic)
    )
} catch (e: Exception) {
    FontFamily.SansSerif
}

val CrimsonProFont: FontFamily = try {
    FontFamily(
        Font(R.font.crimson_pro, FontWeight.Normal),
        Font(R.font.crimson_pro, FontWeight.Medium),
        Font(R.font.crimson_pro, FontWeight.Bold)
    )
} catch (e: Exception) {
    FontFamily.Serif
}

val SuperWarmingFont: FontFamily = try {
    FontFamily(Font(R.font.super_warming, FontWeight.Normal))
} catch (e: Exception) {
    FontFamily.Serif
}

val SourceSerif4: FontFamily = CrimsonProFont

fun resolveFontFamily(fontOption: AppFontOption): FontFamily = when (fontOption) {
    AppFontOption.URBANIST -> UrbanistFont
    AppFontOption.CRIMSON_PRO -> CrimsonProFont
    AppFontOption.SUPER_WARMING -> SuperWarmingFont
    AppFontOption.SYSTEM -> FontFamily.Default
}

fun getSedniumTypography(fontOption: AppFontOption = AppFontOption.URBANIST): Typography {
    val font = resolveFontFamily(fontOption)
    return Typography(
        titleLarge = TextStyle(
            fontFamily = font,
            fontWeight = FontWeight.Bold,
            fontSize = 20.sp,
            letterSpacing = (-0.2).sp
        ),
        titleMedium = TextStyle(
            fontFamily = font,
            fontWeight = FontWeight.Bold,
            fontSize = 14.sp,
            letterSpacing = (-0.1).sp
        ),
        titleSmall = TextStyle(
            fontFamily = font,
            fontWeight = FontWeight.SemiBold,
            fontSize = 12.sp,
            letterSpacing = 0.sp
        ),
        labelLarge = TextStyle(
            fontFamily = font,
            fontWeight = FontWeight.SemiBold,
            fontSize = 14.sp,
            letterSpacing = 0.1.sp
        ),
        labelMedium = TextStyle(
            fontFamily = font,
            fontWeight = FontWeight.Medium,
            fontSize = 12.sp,
            letterSpacing = 0.5.sp
        ),
        labelSmall = TextStyle(
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.Medium,
            fontSize = 10.sp,
            letterSpacing = 0.6.sp
        ),
        bodyLarge = TextStyle(
            fontFamily = font,
            fontWeight = FontWeight.Normal,
            fontSize = 16.sp,
            lineHeight = 22.sp
        ),
        bodyMedium = TextStyle(
            fontFamily = font,
            fontWeight = FontWeight.Normal,
            fontSize = 15.sp,
            lineHeight = 22.sp
        ),
        bodySmall = TextStyle(
            fontFamily = font,
            fontWeight = FontWeight.Normal,
            fontSize = 12.sp,
            lineHeight = 16.sp
        )
    )
}

/**
 * Backward compatibility overload for existing calls passing a boolean useSerif.
 */
fun getSedniumTypography(useSerif: Boolean): Typography {
    return getSedniumTypography(if (useSerif) AppFontOption.CRIMSON_PRO else AppFontOption.URBANIST)
}

val SedniumTypography = getSedniumTypography(AppFontOption.URBANIST)
