// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.serialization.json.Json

/**
 * Tokens and the last-known profile live in an AES-256 encrypted preference file.
 * Nothing here is written to logs. The refresh token is the only long-lived secret.
 */
class SessionStore(context: Context) {

    private val json = Json { ignoreUnknownKeys = true }

    private val prefs = EncryptedSharedPreferences.create(
        context,
        "vaani_session",
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )

    fun save(session: MobileAuthResponse) {
        prefs.edit()
            .putString(KEY_ACCESS, session.accessToken)
            .putString(KEY_REFRESH, session.refreshToken)
            .putLong(KEY_ACCESS_EXPIRES, System.currentTimeMillis() + session.expiresIn * 1000)
            .putString(KEY_REFRESH_EXPIRES, session.refreshExpiresAt)
            .putString(KEY_ME, json.encodeToString(MeResponse.serializer(), session.me))
            .apply()
    }

    fun updateTokens(accessToken: String, refreshToken: String, expiresInSeconds: Long, refreshExpiresAt: String) {
        prefs.edit()
            .putString(KEY_ACCESS, accessToken)
            .putString(KEY_REFRESH, refreshToken)
            .putLong(KEY_ACCESS_EXPIRES, System.currentTimeMillis() + expiresInSeconds * 1000)
            .putString(KEY_REFRESH_EXPIRES, refreshExpiresAt)
            .apply()
    }

    fun updateMe(me: MeResponse) {
        prefs.edit().putString(KEY_ME, json.encodeToString(MeResponse.serializer(), me)).apply()
    }

    fun read(): StoredSession? {
        val access = prefs.getString(KEY_ACCESS, null) ?: return null
        val refresh = prefs.getString(KEY_REFRESH, null) ?: return null
        val refreshExpiresAt = prefs.getString(KEY_REFRESH_EXPIRES, null) ?: return null
        val meJson = prefs.getString(KEY_ME, null) ?: return null
        val me = runCatching { json.decodeFromString(MeResponse.serializer(), meJson) }.getOrNull()
            ?: return null
        return StoredSession(
            accessToken = access,
            refreshToken = refresh,
            accessExpiresAtMillis = prefs.getLong(KEY_ACCESS_EXPIRES, 0L),
            refreshExpiresAtMillis = parseIsoMillis(refreshExpiresAt) ?: 0L,
            me = me,
        )
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    fun pushToken(): String? = prefs.getString(KEY_PUSH_TOKEN, null)

    fun savePushToken(token: String) {
        prefs.edit().putString(KEY_PUSH_TOKEN, token).apply()
    }

    fun clearPushToken() {
        prefs.edit().remove(KEY_PUSH_TOKEN).apply()
    }

    fun lastCallLogSyncMillis(): Long = prefs.getLong(KEY_CALL_LOG_SYNC_AT, 0L)

    fun saveLastCallLogSyncMillis(value: Long) {
        prefs.edit().putLong(KEY_CALL_LOG_SYNC_AT, value).apply()
    }

    fun lastReminderDate(): String? = prefs.getString(KEY_REMINDER_DATE, null)

    fun saveLastReminderDate(value: String) {
        prefs.edit().putString(KEY_REMINDER_DATE, value).apply()
    }

    data class StoredSession(
        val accessToken: String,
        val refreshToken: String,
        val accessExpiresAtMillis: Long,
        val refreshExpiresAtMillis: Long,
        val me: MeResponse,
    ) {
        fun refreshIsCurrent(now: Long = System.currentTimeMillis()): Boolean =
            refreshExpiresAtMillis > now
    }

    private companion object {
        const val KEY_ACCESS = "access"
        const val KEY_REFRESH = "refresh"
        const val KEY_ACCESS_EXPIRES = "access_expires_ms"
        const val KEY_REFRESH_EXPIRES = "refresh_expires_at"
        const val KEY_ME = "me"
        const val KEY_PUSH_TOKEN = "push_token"
        const val KEY_CALL_LOG_SYNC_AT = "call_log_sync_at"
        const val KEY_REMINDER_DATE = "reminder_date"
    }
}
