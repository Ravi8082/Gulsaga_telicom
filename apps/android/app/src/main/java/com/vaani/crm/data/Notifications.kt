// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.vaani.crm.MainActivity
import com.vaani.crm.R

object Notifications {

    const val CHANNEL_FOLLOW_UPS = "follow_ups"
    const val CHANNEL_ASSIGNMENTS = "assignments"
    private const val FOLLOW_UP_NOTIFICATION_ID = 1001
    private const val ASSIGNMENT_NOTIFICATION_ID = 1002

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_FOLLOW_UPS,
                "Follow-up reminders",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply { description = "A daily reminder when follow-ups are due or overdue." },
        )
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ASSIGNMENTS,
                "Lead assignments",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply { description = "Alerts when a lead is assigned to you." },
        )
    }

    fun canPost(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    fun notifyFollowUps(context: Context, dueToday: Int, overdue: Int) {
        if (!canPost(context)) return
        val parts = buildList {
            if (overdue > 0) add("$overdue overdue")
            if (dueToday > 0) add("$dueToday due today")
        }
        NotificationManagerCompat.from(context).notify(
            FOLLOW_UP_NOTIFICATION_ID,
            buildNotification(
                context = context,
                channelId = CHANNEL_FOLLOW_UPS,
                title = "Follow-ups waiting",
                body = parts.joinToString(" · ") + ". Open My Day to call.",
            ),
        )
    }

    fun notifyAssignment(context: Context, title: String, body: String) {
        if (!canPost(context)) return
        NotificationManagerCompat.from(context).notify(
            ASSIGNMENT_NOTIFICATION_ID,
            buildNotification(context, CHANNEL_ASSIGNMENTS, title, body),
        )
    }

    private fun buildNotification(
        context: Context,
        channelId: String,
        title: String,
        body: String,
    ) = NotificationCompat.Builder(context, channelId)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setAutoCancel(true)
        .setContentIntent(
            PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            ),
        )
        .build()
}
