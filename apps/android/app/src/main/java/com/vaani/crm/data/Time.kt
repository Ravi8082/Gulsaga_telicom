// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import java.util.Locale

private val FALLBACK_ZONE: ZoneId = ZoneId.of("Asia/Kolkata")
private val dayFormatter = DateTimeFormatter.ofPattern("d MMM", Locale("en", "IN"))
private val timeFormatter = DateTimeFormatter.ofPattern("h:mm a", Locale("en", "IN"))
private val fullFormatter = DateTimeFormatter.ofPattern("d MMM yyyy, h:mm a", Locale("en", "IN"))
private val headerFormatter = DateTimeFormatter.ofPattern("EEEE, d MMMM", Locale("en", "IN"))

fun parseIsoMillis(value: String?): Long? {
    if (value.isNullOrBlank()) return null
    return try {
        Instant.parse(value).toEpochMilli()
    } catch (_: DateTimeParseException) {
        try {
            LocalDateTime.parse(value).atZone(FALLBACK_ZONE).toInstant().toEpochMilli()
        } catch (_: DateTimeParseException) {
            null
        }
    }
}

fun isoNow(): String = Instant.now().toString()

fun isoFromMillis(millis: Long): String = Instant.ofEpochMilli(millis).toString()

fun formatTime(value: String?, zone: ZoneId = FALLBACK_ZONE): String {
    val millis = parseIsoMillis(value) ?: return "—"
    return Instant.ofEpochMilli(millis).atZone(zone).format(timeFormatter)
}

fun formatDay(value: String?, zone: ZoneId = FALLBACK_ZONE): String {
    val millis = parseIsoMillis(value) ?: return "—"
    return Instant.ofEpochMilli(millis).atZone(zone).format(dayFormatter)
}

fun formatFull(value: String?, zone: ZoneId = FALLBACK_ZONE): String {
    val millis = parseIsoMillis(value) ?: return "—"
    return Instant.ofEpochMilli(millis).atZone(zone).format(fullFormatter)
}

fun formatDuration(seconds: Long): String {
    if (seconds <= 0) return "0s"
    val minutes = seconds / 60
    val remainder = seconds % 60
    return when {
        minutes >= 60 -> "${minutes / 60}h ${minutes % 60}m"
        minutes > 0 -> "${minutes}m ${remainder}s"
        else -> "${remainder}s"
    }
}

fun formatPercent(rate: Double): String = "${Math.round(rate * 100)}%"

/** Turns a dashboard `date` field into "Saturday, 31 October". */
fun formatHeaderDate(date: String?): String =
    runCatching { LocalDate.parse(date).format(headerFormatter) }.getOrElse { "" }

/** Short relative age for the last call-log sync. */
fun formatAgo(millis: Long, now: Long = System.currentTimeMillis()): String {
    if (millis <= 0L) return "Never synced"
    val minutes = ((now - millis).coerceAtLeast(0L)) / 60_000L
    return when {
        minutes < 1 -> "Just now"
        minutes < 60 -> "$minutes min ago"
        minutes < 1_440 -> "${minutes / 60} h ago"
        else -> "${minutes / 1_440} d ago"
    }
}

fun zoneOf(timezone: String?): ZoneId = runCatching { ZoneId.of(timezone ?: "") }.getOrDefault(FALLBACK_ZONE)

fun todayIn(zone: ZoneId): LocalDate = LocalDate.now(zone)

fun hoursSince(millis: Long, now: Long = System.currentTimeMillis()): Long =
    ChronoUnit.HOURS.between(Instant.ofEpochMilli(millis), Instant.ofEpochMilli(now))
