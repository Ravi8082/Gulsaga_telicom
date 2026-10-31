// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.content.Context

/**
 * Remembers the lead an agent just dialled so the wrap-up form can appear when they
 * return to the app. Only the lead that was tapped is stored; nothing is captured
 * from the phone call itself.
 */
class ActiveCallStore(context: Context) {

    private val prefs = context.getSharedPreferences("vaani_active_call", Context.MODE_PRIVATE)

    fun start(leadId: String, leadName: String, phone: String, startedAtMillis: Long) {
        prefs.edit()
            .putString(KEY_LEAD_ID, leadId)
            .putString(KEY_LEAD_NAME, leadName)
            .putString(KEY_PHONE, phone)
            .putLong(KEY_STARTED_AT, startedAtMillis)
            .apply()
    }

    fun current(): ActiveCall? {
        val leadId = prefs.getString(KEY_LEAD_ID, null) ?: return null
        val leadName = prefs.getString(KEY_LEAD_NAME, null) ?: return null
        val phone = prefs.getString(KEY_PHONE, null) ?: return null
        val startedAt = prefs.getLong(KEY_STARTED_AT, 0L)
        if (startedAt <= 0L) return null
        return ActiveCall(leadId, leadName, phone, startedAt)
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    data class ActiveCall(
        val leadId: String,
        val leadName: String,
        val phone: String,
        val startedAtMillis: Long,
    ) {
        fun durationSeconds(now: Long = System.currentTimeMillis()): Int =
            ((now - startedAtMillis).coerceAtLeast(0L) / 1000L).coerceAtMost(86_400L).toInt()
    }

    private companion object {
        const val KEY_LEAD_ID = "lead_id"
        const val KEY_LEAD_NAME = "lead_name"
        const val KEY_PHONE = "phone"
        const val KEY_STARTED_AT = "started_at"
    }
}
