// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
data class SyncSnapshot(
    val lastSyncAtMillis: Long = 0L,
    val received: Int = 0,
    val matched: Int = 0,
    val discarded: Int = 0,
    val duplicates: Int = 0,
    val invalid: Int = 0,
    val failed: Int = 0,
    /** Wrap-ups the server rejected for good; they are dropped, never retried. */
    val discardedWrapUps: Int = 0,
    val pendingWrapUps: Int = 0,
    val error: String? = null,
)

class SyncStatusStore(context: Context) {

    private val prefs = context.getSharedPreferences("vaani_sync_status", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }

    fun save(snapshot: SyncSnapshot) {
        prefs.edit().putString(KEY_SNAPSHOT, json.encodeToString(SyncSnapshot.serializer(), snapshot)).apply()
    }

    fun read(): SyncSnapshot? {
        val raw = prefs.getString(KEY_SNAPSHOT, null) ?: return null
        return runCatching { json.decodeFromString(SyncSnapshot.serializer(), raw) }.getOrNull()
    }

    private companion object {
        const val KEY_SNAPSHOT = "snapshot"
    }
}
