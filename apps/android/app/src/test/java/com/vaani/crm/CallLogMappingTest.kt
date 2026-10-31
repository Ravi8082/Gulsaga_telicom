// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm

import com.vaani.crm.data.CallLogMapping
import com.vaani.crm.data.DeviceCall
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CallLogMappingTest {

    @Test
    fun `normalises the common Indian mobile formats`() {
        assertEquals("+919876543210", CallLogMapping.normalizeIndianMobile("9876543210"))
        assertEquals("+919876543210", CallLogMapping.normalizeIndianMobile("+91 98765 43210"))
        assertEquals("+919876543210", CallLogMapping.normalizeIndianMobile("09876543210"))
        assertEquals("+919876543210", CallLogMapping.normalizeIndianMobile("91-9876543210"))
        assertEquals("+916123456789", CallLogMapping.normalizeIndianMobile("6123456789"))
    }

    @Test
    fun `rejects numbers that are not Indian mobiles`() {
        assertNull(CallLogMapping.normalizeIndianMobile(null))
        assertNull(CallLogMapping.normalizeIndianMobile(""))
        assertNull(CallLogMapping.normalizeIndianMobile("01145678900"))
        assertNull(CallLogMapping.normalizeIndianMobile("5876543210"))
        assertNull(CallLogMapping.normalizeIndianMobile("+14155550123"))
        assertNull(CallLogMapping.normalizeIndianMobile("unknown"))
    }

    @Test
    fun `maps device call types to directions`() {
        assertEquals("inbound", CallLogMapping.direction(CallLogMapping.TYPE_INCOMING))
        assertEquals("inbound", CallLogMapping.direction(CallLogMapping.TYPE_MISSED))
        assertEquals("inbound", CallLogMapping.direction(CallLogMapping.TYPE_REJECTED))
        assertEquals("inbound", CallLogMapping.direction(CallLogMapping.TYPE_BLOCKED))
        assertEquals("outbound", CallLogMapping.direction(CallLogMapping.TYPE_OUTGOING))
        assertEquals("outbound", CallLogMapping.direction(CallLogMapping.TYPE_ANSWERED_EXTERNALLY))
    }

    @Test
    fun `an unanswered call is never reported as connected`() {
        assertEquals("no_answer", CallLogMapping.outcome(0))
        assertEquals("connected", CallLogMapping.outcome(1))
        assertEquals("connected", CallLogMapping.outcome(900))
    }

    @Test
    fun `drops rows without a usable mobile number`() {
        val rows = listOf(
            DeviceCall(1, "9876543210", CallLogMapping.TYPE_OUTGOING, 1_700_000_000_000, 60),
            DeviceCall(2, "01145678900", CallLogMapping.TYPE_OUTGOING, 1_700_000_000_000, 30),
            DeviceCall(3, null, CallLogMapping.TYPE_INCOMING, 1_700_000_000_000, 0),
        )
        val entries = CallLogMapping.toEntries(rows)
        assertEquals(1, entries.size)
        assertEquals("android-1-1700000000000", entries[0].clientCallId)
        assertEquals("+919876543210", entries[0].phone)
        assertEquals("outbound", entries[0].direction)
        assertEquals("connected", entries[0].outcome)
    }

    @Test
    fun `clamps absurd durations instead of rejecting the row`() {
        val rows = listOf(
            DeviceCall(9, "9876543210", CallLogMapping.TYPE_OUTGOING, 1_700_000_000_000, 999_999),
        )
        assertEquals(86_400, CallLogMapping.toEntries(rows).single().durationSeconds)
    }

    @Test
    fun `batches honour the server limit of 200 entries`() {
        val entries = (1..401).map { index ->
            DeviceCall(index.toLong(), "9876543210", CallLogMapping.TYPE_OUTGOING, 1_700_000_000_000, 1)
        }.let(CallLogMapping::toEntries)

        val batches = CallLogMapping.batches(entries)
        assertEquals(3, batches.size)
        assertEquals(200, batches[0].size)
        assertEquals(200, batches[1].size)
        assertEquals(1, batches[2].size)
        assertTrue(CallLogMapping.batches(emptyList()).isEmpty())
    }
}
