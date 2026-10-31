// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Constraints
import androidx.work.workDataOf
import com.vaani.crm.VaaniApplication
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.Duration
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

class CallLogSyncWorker(
    appContext: Context,
    params: androidx.work.WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as? VaaniApplication ?: return Result.success()
        val container = app.container
        if (container.session.me() == null) return Result.success()

        val flush = container.wrapUpSender.flush()
        val outcome = container.callLogSyncer.sync()
        val previous = container.syncStatus.read()
        container.syncStatus.save(
            SyncSnapshot(
                lastSyncAtMillis = if (outcome.error == null) {
                    System.currentTimeMillis()
                } else {
                    previous?.lastSyncAtMillis ?: 0L
                },
                received = outcome.received,
                matched = outcome.matched,
                discarded = outcome.discarded,
                duplicates = outcome.duplicates,
                invalid = outcome.invalid,
                failed = outcome.failed,
                discardedWrapUps = flush.discarded,
                pendingWrapUps = container.pendingWrapUps.count(),
                error = outcome.error,
            ),
        )
        return if (outcome.error != null && outcome.error != "Call-log permission is not granted." &&
            runAttemptCount < 2
        ) {
            Result.retry()
        } else {
            Result.success()
        }
    }
}

class ReminderWorker(
    appContext: Context,
    params: androidx.work.WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as? VaaniApplication ?: return Result.success()
        val container = app.container
        if (container.session.me() == null) return Result.success()
        val dashboard = withContext(Dispatchers.IO) {
            runCatching { container.api.myDay() }.getOrNull()
        } ?: return Result.success()

        val dueToday = dashboard.followUps.dueToday
        val overdue = dashboard.followUps.overdue
        if (dueToday + overdue > 0 && container.sessionStore.lastReminderDate() != dashboard.date) {
            Notifications.notifyFollowUps(app, dueToday, overdue)
            container.sessionStore.saveLastReminderDate(dashboard.date)
        }
        return Result.success()
    }
}

object SyncScheduler {

    private const val CALL_LOG_WORK = "vaani_call_log_sync"
    private const val REMINDER_WORK = "vaani_follow_up_reminder"

    fun schedulePeriodic(context: Context) {
        val workManager = WorkManager.getInstance(context)
        workManager.enqueueUniquePeriodicWork(
            CALL_LOG_WORK,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<CallLogSyncWorker>(6, TimeUnit.HOURS)
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build(),
                )
                .build(),
        )

        val zone = ZonedDateTime.now().zone
        val now = ZonedDateTime.now(zone)
        var nextNine = now.withHour(9).withMinute(0).withSecond(0).withNano(0)
        if (!nextNine.isAfter(now)) nextNine = nextNine.plusDays(1)
        workManager.enqueueUniquePeriodicWork(
            REMINDER_WORK,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<ReminderWorker>(24, TimeUnit.HOURS)
                .setInitialDelay(Duration.between(now, nextNine))
                .build(),
        )
    }

    fun syncNow(context: Context) {
        WorkManager.getInstance(context).enqueueUniqueWork(
            "${CALL_LOG_WORK}_now",
            ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<CallLogSyncWorker>()
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build(),
                )
                .setInputData(workDataOf("manual" to true))
                .build(),
        )
    }
}
