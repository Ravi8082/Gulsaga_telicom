// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.vaani.crm.BuildConfig
import com.vaani.crm.data.AppContainer
import com.vaani.crm.data.Notifications
import com.vaani.crm.data.formatAgo
import com.vaani.crm.data.formatDay
import com.vaani.crm.data.isoFromMillis
import kotlinx.coroutines.launch

@Composable
fun AccountScreen(container: AppContainer) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val me = container.session.me() ?: return
    val organization = me.activeOrganization

    var revision by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { revision++ }

    val stored = remember(revision) { container.sessionStore.read() }
    val snapshot = remember(revision) { container.syncStatus.read() }
    val pendingWrapUps = remember(revision) { container.pendingWrapUps.count() }
    val notificationsAllowed = remember(revision) { Notifications.canPost(context) }
    val callLogGranted = remember(revision) { container.callLogScanner.hasPermission() }
    val firebaseConfigured = remember { container.push.isFirebaseConfigured(context) }
    val pushToken = remember(revision) { container.sessionStore.pushToken() }

    var signingOut by remember { mutableStateOf(false) }
    var notificationsRequested by remember { mutableStateOf(false) }
    var callLogRequested by remember { mutableStateOf(false) }

    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) {
        notificationsRequested = true
        revision++
    }
    val callLogLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) {
        callLogRequested = true
        revision++
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        ScreenHeading("Account", organization?.name)

        VaaniCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.14f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        me.user.avatarInitials.ifBlank { initialsOf(me.user.fullName) },
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 18.sp,
                    )
                }
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(me.user.fullName, style = MaterialTheme.typography.titleLarge)
                    Text(
                        me.user.email,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        StatusChip(roleLabel(organization?.roleKey), ChipTone.Accent)
                        if (organization != null) StatusChip(organization.name, ChipTone.Neutral)
                    }
                }
            }
        }

        VaaniCard {
            SectionHeading("Session", "Stored encrypted on this phone.")
            Spacer(Modifier.height(8.dp))
            val expires = stored?.refreshExpiresAtMillis ?: 0L
            Text(
                if (expires > 0L) {
                    "You stay signed in until ${formatDay(isoFromMillis(expires))}. Access tokens " +
                        "renew automatically while you work."
                } else {
                    "Access tokens renew automatically. Signing out ends this session on the device."
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        VaaniCard {
            SectionHeading("Call-log sync", "Last sync ${formatAgo(snapshot?.lastSyncAtMillis ?: 0L)}")
            Spacer(Modifier.height(8.dp))
            if (snapshot != null) {
                Text(
                    "Received ${snapshot.received} · Recorded ${snapshot.matched} · " +
                        "Discarded ${snapshot.discarded} · Duplicates ${snapshot.duplicates} · " +
                        "Skipped ${snapshot.invalid}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (snapshot.error != null) {
                    Text(
                        snapshot.error,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
            if (pendingWrapUps > 0) {
                Text(
                    "$pendingWrapUps wrap-up${if (pendingWrapUps == 1) "" else "s"} waiting to send.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    if (callLogGranted) "Call-log access is allowed." else "Call-log access is off.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (!callLogGranted) {
                Spacer(Modifier.height(8.dp))
                OutlinedButton(
                    onClick = {
                        if (callLogRequested) {
                            context.startActivity(appSettingsIntent(context))
                        } else {
                            callLogLauncher.launch(Manifest.permission.READ_CALL_LOG)
                        }
                    },
                ) {
                    Text(if (callLogRequested) "Open app settings" else "Allow call-log access")
                }
            }
        }

        VaaniCard {
            SectionHeading("Notifications", "Follow-up reminders and assignments.")
            Spacer(Modifier.height(8.dp))
            Text(
                if (notificationsAllowed) {
                    "Notifications are on. A daily reminder arrives when follow-ups are due."
                } else {
                    "Notifications are off. Turn them on to get a daily follow-up reminder."
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (!notificationsAllowed) {
                Spacer(Modifier.height(8.dp))
                OutlinedButton(
                    onClick = {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !notificationsRequested) {
                            notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        } else {
                            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                            context.startActivity(intent)
                        }
                    },
                ) {
                    Text(
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !notificationsRequested) {
                            "Allow notifications"
                        } else {
                            "Open notification settings"
                        },
                    )
                }
            }
        }

        VaaniCard {
            SectionHeading("Push", "Assignment alerts from the server.")
            Spacer(Modifier.height(8.dp))
            Text(
                when {
                    !firebaseConfigured ->
                        "Push delivery is not configured in this build (no Firebase project). " +
                            "Local follow-up reminders still work."
                    pushToken != null -> "This device is registered to receive push alerts."
                    else -> "Push is not registered on this device yet. It will retry on the next launch."
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        VaaniCard {
            SectionHeading("Data and privacy")
            Spacer(Modifier.height(8.dp))
            Text(
                "• Only calls that match a lead you can see are stored.\n" +
                    "• Calls to other numbers are discarded on the server and never logged.\n" +
                    "• Vaani never records calls. You may attach a recording you are entitled to keep.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        Button(
            onClick = {
                signingOut = true
                scope.launch {
                    container.session.logout()
                    signingOut = false
                }
            },
            enabled = !signingOut,
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) {
            Text(if (signingOut) "Signing out…" else "Sign out")
        }

        Text(
            "Vaani CRM ${BuildConfig.VERSION_NAME} · ${container.deviceLabel()}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

private fun appSettingsIntent(context: Context): Intent =
    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        data = Uri.parse("package:${context.packageName}")
    }

private fun initialsOf(name: String): String = name
    .trim()
    .split(Regex("\\s+"))
    .filter { it.isNotBlank() }
    .take(2)
    .map { it.first().uppercaseChar() }
    .joinToString("")
