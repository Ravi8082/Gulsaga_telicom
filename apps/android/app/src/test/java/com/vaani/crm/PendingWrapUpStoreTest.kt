// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm

import com.vaani.crm.data.PendingWrapUp
import com.vaani.crm.data.PendingWrapUpStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class PendingWrapUpStoreTest {

    @Rule
    @JvmField
    val folder = TemporaryFolder()

    private fun store(): PendingWrapUpStore =
        PendingWrapUpStore(File(folder.root, "pending_wrap_ups.json"))

    private fun wrapUp(id: String, outcome: String = "connected"): PendingWrapUp = PendingWrapUp(
        clientCallId = id,
        leadId = "b3f1f2a4-0000-4000-8000-000000000001",
        startedAt = "2026-10-31T05:00:00Z",
        endedAt = "2026-10-31T05:02:00Z",
        durationSeconds = 120,
        outcome = outcome,
        notes = "Asked for a callback",
    )

    @Test
    fun `stores and reads wrap-ups from disk`() {
        val store = store()
        store.add(wrapUp("android-1"))
        store.add(wrapUp("android-2", outcome = "no_answer"))

        val items = store.all()
        assertEquals(2, items.size)
        assertEquals("android-1", items[0].clientCallId)
        assertEquals("no_answer", items[1].outcome)
        assertEquals(2, store.count())
    }

    @Test
    fun `adding the same clientCallId replaces the queued item`() {
        val store = store()
        store.add(wrapUp("android-1", outcome = "no_answer"))
        store.add(wrapUp("android-1", outcome = "connected"))

        assertEquals(1, store.count())
        assertEquals("connected", store.all().single().outcome)
    }

    @Test
    fun `removing an item keeps the rest`() {
        val store = store()
        store.add(wrapUp("android-1"))
        store.add(wrapUp("android-2"))
        store.remove("android-1")

        val remaining = store.all()
        assertEquals(1, remaining.size)
        assertEquals("android-2", remaining.single().clientCallId)
    }

    @Test
    fun `survives a corrupt queue file instead of crashing`() {
        val file = File(folder.root, "pending_wrap_ups.json")
        file.writeText("{not json")
        val store = PendingWrapUpStore(file)

        assertTrue(store.all().isEmpty())
        store.add(wrapUp("android-3"))
        assertEquals(1, store.count())
    }

    @Test
    fun `a wrap-up converts into the request the API expects`() {
        val request = wrapUp("android-4").toRequest()
        assertEquals("android-4", request.clientCallId)
        assertEquals("connected", request.outcome)
        assertEquals(120, request.durationSeconds)
        assertEquals("android_manual", request.source)
        assertEquals("outbound", request.direction)
    }
}
