// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

/** One row read from the device call log. Numbers never leave the phone except to the API. */
data class DeviceCall(
    val id: Long,
    val number: String?,
    val type: Int,
    val dateMillis: Long,
    val durationSeconds: Int,
)

object CallLogMapping {

    const val TYPE_INCOMING = 1
    const val TYPE_OUTGOING = 2
    const val TYPE_MISSED = 3
    const val TYPE_VOICEMAIL = 4
    const val TYPE_REJECTED = 5
    const val TYPE_BLOCKED = 6
    const val TYPE_ANSWERED_EXTERNALLY = 7

    private val inboundTypes = setOf(TYPE_INCOMING, TYPE_MISSED, TYPE_VOICEMAIL, TYPE_REJECTED, TYPE_BLOCKED)

    /** Returns +91XXXXXXXXXX for a valid Indian mobile number, otherwise null. */
    fun normalizeIndianMobile(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val digits = raw.filter { it.isDigit() }
        val local = when {
            digits.length == 10 -> digits
            digits.length == 11 && digits.startsWith("0") -> digits.drop(1)
            digits.length == 12 && digits.startsWith("91") -> digits.drop(2)
            else -> return null
        }
        if (local.first() !in '6'..'9') return null
        return "+91$local"
    }

    fun direction(type: Int): String = if (type in inboundTypes) "inbound" else "outbound"

    fun outcome(durationSeconds: Int): String =
        if (durationSeconds > 0) "connected" else "no_answer"

    fun clientCallId(call: DeviceCall): String = "android-${call.id}-${call.dateMillis}"

    /**
     * Converts device rows into sync entries. Rows without a usable Indian mobile number
     * are dropped on the phone and never sent; the server repeats the same privacy check
     * and discards numbers that do not belong to this agent's leads.
     */
    fun toEntries(calls: List<DeviceCall>): List<CallLogEntryRequest> = calls.mapNotNull { call ->
        val phone = normalizeIndianMobile(call.number) ?: return@mapNotNull null
        CallLogEntryRequest(
            clientCallId = clientCallId(call),
            phone = phone,
            direction = direction(call.type),
            startedAt = isoFromMillis(call.dateMillis),
            durationSeconds = call.durationSeconds.coerceIn(0, 86_400),
            outcome = outcome(call.durationSeconds),
        )
    }

    fun batches(entries: List<CallLogEntryRequest>, size: Int = 200): List<List<CallLogEntryRequest>> =
        if (entries.isEmpty()) emptyList() else entries.chunked(size)
}
