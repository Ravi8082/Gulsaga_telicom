// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm

import com.vaani.crm.data.formatAgo
import com.vaani.crm.data.formatDuration
import com.vaani.crm.data.formatHeaderDate
import com.vaani.crm.data.formatPercent
import com.vaani.crm.data.formatTime
import com.vaani.crm.data.parseIsoMillis
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.ZoneId

class TimeTest {

    @Test
    fun `parses instant timestamps`() {
        assertEquals(1_700_000_000_000L, parseIsoMillis("2023-11-14T22:13:20Z"))
    }

    @Test
    fun `parses local timestamps as Indian time`() {
        val millis = parseIsoMillis("2023-11-15T03:43:20")
        assertNotNull(millis)
        assertEquals(1_700_000_000_000L, millis)
    }

    @Test
    fun `returns null for junk timestamps`() {
        assertNull(parseIsoMillis(null))
        assertNull(parseIsoMillis(""))
        assertNull(parseIsoMillis("yesterday"))
    }

    @Test
    fun `formats time in the given zone`() {
        val value = formatTime("2023-11-14T22:13:20Z", ZoneId.of("Asia/Kolkata"))
        assertEquals(true, value.startsWith("3:43"))
        assertEquals("—", formatTime(null))
    }

    @Test
    fun `formats durations without misleading zeros`() {
        assertEquals("0s", formatDuration(0))
        assertEquals("45s", formatDuration(45))
        assertEquals("12m 5s", formatDuration(725))
        assertEquals("2h 3m", formatDuration(7_380))
    }

    @Test
    fun `summarises the sync age`() {
        val now = 1_700_000_000_000L
        assertEquals("Never synced", formatAgo(0L, now))
        assertEquals("Just now", formatAgo(now - 10_000L, now))
        assertEquals("5 min ago", formatAgo(now - 5 * 60_000L, now))
        assertEquals("3 h ago", formatAgo(now - 3 * 3_600_000L, now))
        assertEquals("2 d ago", formatAgo(now - 2 * 86_400_000L, now))
    }

    @Test
    fun `formats the dashboard date`() {
        assertEquals("Saturday, 31 October", formatHeaderDate("2026-10-31"))
        assertEquals("", formatHeaderDate("not-a-date"))
        assertEquals("", formatHeaderDate(null))
    }

    @Test
    fun `formats connect rates`() {
        assertEquals("0%", formatPercent(0.0))
        assertEquals("57%", formatPercent(0.567))
        assertEquals("100%", formatPercent(1.0))
    }
}
