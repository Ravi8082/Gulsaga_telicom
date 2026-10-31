// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * FCM needs a google-services.json from the project that owns the sender credentials.
 * Without it Firebase never initialises; registration is skipped and the API keeps
 * working. This is why push delivery is listed as unverified in the phase report.
 */
class PushRegistrar(
    private val api: ApiClient,
    private val store: SessionStore,
    private val deviceLabel: String,
) {
    fun isFirebaseConfigured(context: Context): Boolean =
        runCatching { FirebaseApp.getApps(context).isNotEmpty() }.getOrDefault(false)

    suspend fun register(context: Context): Boolean {
        if (!isFirebaseConfigured(context)) return false
        val token = currentToken(context) ?: return false
        return runCatching {
            api.registerPushToken(token, deviceLabel)
            store.savePushToken(token)
            true
        }.getOrElse { false }
    }

    private suspend fun currentToken(context: Context): String? = suspendCancellableCoroutine { continuation ->
        runCatching {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                continuation.resume(if (task.isSuccessful) task.result else null)
            }
        }.onFailure { continuation.resume(null) }
    }
}
