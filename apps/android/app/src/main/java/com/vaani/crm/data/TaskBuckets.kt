// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

enum class TaskBucket { OVERDUE, TODAY, UPCOMING }

data class TaskGroups(
    val overdue: List<TaskRow>,
    val today: List<TaskRow>,
    val upcoming: List<TaskRow>,
) {
    val openCount: Int get() = overdue.size + today.size + upcoming.size
}

fun taskBucket(dueAt: String?, zone: ZoneId, now: Instant = Instant.now()): TaskBucket {
    val millis = parseIsoMillis(dueAt) ?: return TaskBucket.UPCOMING
    val dueDate = Instant.ofEpochMilli(millis).atZone(zone).toLocalDate()
    val today: LocalDate = now.atZone(zone).toLocalDate()
    return when {
        dueDate.isBefore(today) -> TaskBucket.OVERDUE
        dueDate.isAfter(today) -> TaskBucket.UPCOMING
        else -> TaskBucket.TODAY
    }
}

/** Whole days between the due day and today; zero unless the task is late. */
fun daysLate(dueAt: String?, zone: ZoneId, now: Instant = Instant.now()): Int {
    val millis = parseIsoMillis(dueAt) ?: return 0
    val dueDate = Instant.ofEpochMilli(millis).atZone(zone).toLocalDate()
    val today: LocalDate = now.atZone(zone).toLocalDate()
    if (!dueDate.isBefore(today)) return 0
    return ChronoUnit.DAYS.between(dueDate, today).toInt()
}

/** Splits open tasks into overdue / today / upcoming, each ordered by due time. */
fun groupTasks(tasks: List<TaskRow>, zone: ZoneId, now: Instant = Instant.now()): TaskGroups {
    val sorted = tasks.sortedBy { parseIsoMillis(it.dueAt) ?: Long.MAX_VALUE }
    val overdue = mutableListOf<TaskRow>()
    val today = mutableListOf<TaskRow>()
    val upcoming = mutableListOf<TaskRow>()
    for (task in sorted) {
        when (taskBucket(task.dueAt, zone, now)) {
            TaskBucket.OVERDUE -> overdue += task
            TaskBucket.TODAY -> today += task
            TaskBucket.UPCOMING -> upcoming += task
        }
    }
    return TaskGroups(overdue = overdue, today = today, upcoming = upcoming)
}
