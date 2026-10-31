// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import java.io.IOException

data class CallSyncOutcome(
    val ran: Boolean,
    val received: Int = 0,
    val matched: Int = 0,
    val discarded: Int = 0,
    val duplicates: Int = 0,
    val failed: Int = 0,
    val error: String? = null,
)

class CallLogSyncer(
    private val scanner: CallLogScanner,
    private val api: ApiClient,
    private val sessionStore: SessionStore,
) {
    suspend fun sync(): CallSyncOutcome {
        if (!scanner.hasPermission()) {
            return CallSyncOutcome(ran = false, error = "Call-log permission is not granted.")
        }
        val since = CallLogScanner.windowStart(sessionStore.lastCallLogSyncMillis())
        val calls = scanner.recentCalls(since)
        val entries = CallLogMapping.toEntries(calls)
        if (entries.isEmpty()) {
            sessionStore.saveLastCallLogSyncMillis(newestCallMillis(calls) ?: System.currentTimeMillis())
            return CallSyncOutcome(ran = true)
        }

        var received = 0
        var matched = 0
        var discarded = 0
        var duplicates = 0
        var failed = 0
        try {
            for (batch in CallLogMapping.batches(entries)) {
                val result = api.syncCallLog(batch)
                received += result.received
                matched += result.matched
                discarded += result.discarded
                duplicates += result.duplicates
                failed += result.failed
            }
        } catch (error: IOException) {
            return CallSyncOutcome(
                ran = true,
                received = received,
                matched = matched,
                discarded = discarded,
                duplicates = duplicates,
                failed = failed,
                error = error.message ?: "No connection.",
            )
        } catch (error: ApiException) {
            return CallSyncOutcome(
                ran = true,
                received = received,
                matched = matched,
                discarded = discarded,
                duplicates = duplicates,
                failed = failed,
                error = error.message,
            )
        }

        sessionStore.saveLastCallLogSyncMillis(newestCallMillis(calls) ?: System.currentTimeMillis())
        return CallSyncOutcome(
            ran = true,
            received = received,
            matched = matched,
            discarded = discarded,
            duplicates = duplicates,
            failed = failed,
        )
    }

    private fun newestCallMillis(calls: List<DeviceCall>): Long? =
        calls.maxOfOrNull { it.dateMillis }
}
