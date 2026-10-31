// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiPayloadTest {

    private val input = CreateCallRequest(
        leadId = "lead-1",
        clientCallId = "android-test",
        startedAt = "2026-10-30T10:00:00.000Z",
        durationSeconds = 42,
        outcome = "connected",
    )

    private fun body(block: (CreateCallRequest) -> CreateCallRequest = { it }) =
        Json.parseToJsonElement(createCallBody(block(input))).jsonObject

    @Test
    fun `null follow-up is sent so the server can clear it`() {
        val payload = body()
        assertEquals(JsonNull, payload["nextFollowUpAt"])
    }

    @Test
    fun `follow-up date is sent when set`() {
        val payload = body { it.copy(nextFollowUpAt = "2026-11-02T05:30:00.000Z") }
        assertEquals("2026-11-02T05:30:00.000Z", payload["nextFollowUpAt"]?.jsonPrimitive?.content)
    }

    @Test
    fun `blank disposition and notes are omitted`() {
        val payload = body()
        assertFalse(payload.containsKey("disposition"))
        assertFalse(payload.containsKey("notes"))
        assertFalse(payload.containsKey("endedAt"))
    }

    @Test
    fun `disposition and notes are sent when present`() {
        val payload = body { it.copy(disposition = "call_back_later", notes = "Asked for brochure") }
        assertTrue(payload.containsKey("disposition"))
        assertEquals("call_back_later", payload["disposition"]?.jsonPrimitive?.content)
        assertEquals("Asked for brochure", payload["notes"]?.jsonPrimitive?.content)
    }

    private fun edit(block: (UpdateCallRequest) -> UpdateCallRequest = { it }) =
        Json.parseToJsonElement(
            updateCallBody(
                block(UpdateCallRequest(outcome = "connected", disposition = "", notes = "")),
            ),
        ).jsonObject

    @Test
    fun `edit sends every field so a cleared note reaches the server`() {
        val payload = edit()
        assertEquals(4, payload.size)
        assertEquals("", payload["notes"]?.jsonPrimitive?.content)
        assertEquals("", payload["disposition"]?.jsonPrimitive?.content)
    }

    @Test
    fun `edit sends a null follow-up to clear the reminder`() {
        assertEquals(JsonNull, edit()["nextFollowUpAt"])
    }

    @Test
    fun `edit keeps a follow-up that is still set`() {
        val payload = edit { it.copy(nextFollowUpAt = "2026-11-04T09:00:00.000Z") }
        assertEquals("2026-11-04T09:00:00.000Z", payload["nextFollowUpAt"]?.jsonPrimitive?.content)
    }

    @Test
    fun `logged call rows decode from the list endpoint`() {
        val parser = Json {
            ignoreUnknownKeys = true
            encodeDefaults = true
            explicitNulls = false
        }
        val list = parser.decodeFromString(
            CallList.serializer(),
            """
            {"items":[{"id":"call-1","leadId":"lead-1","leadName":"Asha Rao",
            "leadPhoneE164":"+919876500102","agentUserId":"agent-1","agentName":"Ravi",
            "direction":"outbound","source":"device_call_log",
            "startedAt":"2026-10-30T10:00:00.000Z","endedAt":null,"durationSeconds":42,
            "outcome":"connected","disposition":null,"notes":null,"recordingStatus":"none",
            "nextFollowUpAt":null,"createdAt":"2026-10-30T10:01:00.000Z",
            "updatedAt":"2026-10-30T10:01:00.000Z"}],"total":1,"page":1,"pageSize":50}
            """.trimIndent(),
        )
        assertEquals(1, list.total)
        val call = list.items.single()
        assertEquals("Asha Rao", call.leadName)
        assertEquals(42, call.durationSeconds)
        assertNull(call.recording)
    }
}
