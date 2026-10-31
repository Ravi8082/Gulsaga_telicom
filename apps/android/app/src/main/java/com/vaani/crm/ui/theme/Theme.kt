// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

val Paper = Color(0xFFF7F2E8)
val Raised = Color(0xFFFFFBF3)
val Ink = Color(0xFF181714)
val Muted = Color(0xFF585248)
val Line = Color(0xFFD8CEBC)
val Accent = Color(0xFF0F6B52)
val AccentStrong = Color(0xFF0A5540)
val AccentInk = Color(0xFFFAF6EC)
val Warm = Color(0xFFC58820)
val WarmSoft = Color(0xFFF4E3C4)
val Danger = Color(0xFFA33B2A)

private val LightColors = lightColorScheme(
    primary = Accent,
    onPrimary = AccentInk,
    primaryContainer = WarmSoft,
    onPrimaryContainer = Ink,
    secondary = Warm,
    onSecondary = Ink,
    background = Paper,
    onBackground = Ink,
    surface = Raised,
    onSurface = Ink,
    surfaceVariant = Raised,
    onSurfaceVariant = Muted,
    outline = Line,
    outlineVariant = Line,
    error = Danger,
    onError = Color.White,
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF49B892),
    onPrimary = Color(0xFF082017),
    primaryContainer = Color(0xFF20362E),
    onPrimaryContainer = Color(0xFFF4EEE2),
    secondary = Color(0xFFE5B25A),
    onSecondary = Color(0xFF201808),
    background = Color(0xFF121210),
    onBackground = Color(0xFFF4EEE2),
    surface = Color(0xFF1B1A17),
    onSurface = Color(0xFFF4EEE2),
    surfaceVariant = Color(0xFF1B1A17),
    onSurfaceVariant = Color(0xFFB2A99A),
    outline = Color(0xFF3A362E),
    error = Color(0xFFD67460),
)

private val VaaniTypography = Typography(
    displaySmall = TextStyle(
        fontFamily = FontFamily.Serif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 30.sp,
        lineHeight = 34.sp,
    ),
    headlineSmall = TextStyle(
        fontFamily = FontFamily.Serif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp,
        lineHeight = 28.sp,
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.Serif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 19.sp,
        lineHeight = 24.sp,
    ),
    titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 15.sp),
    bodyLarge = TextStyle(fontSize = 15.sp, lineHeight = 22.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 16.sp),
    labelSmall = TextStyle(
        fontWeight = FontWeight.SemiBold,
        fontSize = 10.sp,
        letterSpacing = 1.sp,
    ),
)

@Composable
fun VaaniTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors,
        typography = VaaniTypography,
        content = content,
    )
}
