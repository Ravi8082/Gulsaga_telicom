// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.content.Context
import android.os.Build
import com.vaani.crm.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import java.io.File

class AppContainer(context: Context) {

    private val appContext = context.applicationContext

    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val sessionStore = SessionStore(appContext)
    val api = ApiClient(BuildConfig.API_BASE_URL).also { it.accessToken = sessionStore.read()?.accessToken }
    val session = SessionManager(sessionStore, api)
    val syncStatus = SyncStatusStore(appContext)
    val pendingWrapUps = PendingWrapUpStore(File(appContext.filesDir, "pending_wrap_ups.json"))
    val wrapUpSender = WrapUpSender(api, pendingWrapUps)
    val activeCalls = ActiveCallStore(appContext)
    val callLogScanner = CallLogScanner(appContext)
    val callLogSyncer = CallLogSyncer(callLogScanner, api, sessionStore)
    val recordings = RecordingUploader(appContext, api)
    val push = PushRegistrar(api, sessionStore, deviceLabel())

    fun deviceLabel(): String = listOf(Build.MANUFACTURER, Build.MODEL)
        .filter { it.isNotBlank() }
        .joinToString(" ")
        .take(120)
}
