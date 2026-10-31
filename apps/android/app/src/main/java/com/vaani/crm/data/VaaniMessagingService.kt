// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.vaani.crm.VaaniApplication
import kotlinx.coroutines.launch

class VaaniMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        val app = applicationContext as? VaaniApplication ?: return
        app.container.sessionStore.savePushToken(token)
        app.container.appScope.launch {
            runCatching { app.container.api.registerPushToken(token, app.container.deviceLabel()) }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val title = message.notification?.title ?: message.data["title"] ?: "Vaani CRM"
        val body = message.notification?.body
            ?: message.data["body"]
            ?: "You have a new update. Open the app to see it."
        Notifications.notifyAssignment(this, title, body)
    }
}
