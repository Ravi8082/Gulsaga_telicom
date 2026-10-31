// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

@Serializable
data class PendingWrapUp(
    val clientCallId: String,
    val leadId: String,
    val startedAt: String,
    val endedAt: String? = null,
    val durationSeconds: Int = 0,
    val outcome: String,
    val disposition: String? = null,
    val notes: String? = null,
    val nextFollowUpAt: String? = null,
) {
    fun toRequest(): CreateCallRequest = CreateCallRequest(
        leadId = leadId,
        clientCallId = clientCallId,
        startedAt = startedAt,
        endedAt = endedAt,
        durationSeconds = durationSeconds,
        outcome = outcome,
        disposition = disposition,
        notes = notes,
        nextFollowUpAt = nextFollowUpAt,
    )

    companion object {
        fun newId(): String = "android-${UUID.randomUUID()}"
    }
}

/**
 * Wrap-ups completed without a connection are written to a small JSON file and
 * retried by WorkManager. The stable clientCallId makes a retry safe: the server
 * ignores a second insert with the same id for the same agent.
 */
class PendingWrapUpStore(private val file: File) {

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }
    private val lock = Any()

    fun all(): List<PendingWrapUp> = synchronized(lock) { readFile() }

    fun add(item: PendingWrapUp) = synchronized(lock) {
        val current = readFile().filterNot { it.clientCallId == item.clientCallId }
        writeFile(current + item)
    }

    fun remove(clientCallId: String) = synchronized(lock) {
        writeFile(readFile().filterNot { it.clientCallId == clientCallId })
    }

    fun count(): Int = all().size

    private fun readFile(): List<PendingWrapUp> {
        if (!file.exists()) return emptyList()
        return runCatching {
            json.decodeFromString(PendingWrapUpList.serializer(), file.readText()).items
        }.getOrElse { emptyList() }
    }

    private fun writeFile(items: List<PendingWrapUp>) {
        val temp = File(file.parentFile, "${file.name}.tmp")
        temp.writeText(json.encodeToString(PendingWrapUpList.serializer(), PendingWrapUpList(items)))
        if (!temp.renameTo(file)) {
            file.writeText(temp.readText())
            temp.delete()
        }
    }
}

@Serializable
private data class PendingWrapUpList(val items: List<PendingWrapUp> = emptyList())
