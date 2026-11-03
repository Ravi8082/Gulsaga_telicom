// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class TaskBucketsTest {

    private val zone = ZoneId.of("Asia/Kolkata")
    private val now = Instant.parse("2026-11-03T06:00:00Z") // 11:30 IST on 3 November

    private fun task(id: String, dueAt: String) = TaskRow(id = id, title = id, dueAt = dueAt)

    @Test
    fun `splits open work by the due day in the workspace zone`() {
        val tasks = listOf(
            task("upcoming", "2026-11-05T04:30:00Z"),
            task("late", "2026-11-01T04:30:00Z"),
            task("today", "2026-11-03T12:30:00Z"),
        )
        val groups = groupTasks(tasks, zone, now)
        assertEquals(listOf("late"), groups.overdue.map { it.id })
        assertEquals(listOf("today"), groups.today.map { it.id })
        assertEquals(listOf("upcoming"), groups.upcoming.map { it.id })
    }

    @Test
    fun `a task due later tonight is still today`() {
        assertEquals(
            TaskBucket.TODAY,
            taskBucket("2026-11-03T18:29:00Z", zone, now), // 23:59 IST
        )
        assertEquals(
            TaskBucket.UPCOMING,
            taskBucket("2026-11-03T18:31:00Z", zone, now), // 00:01 IST next day
        )
    }

    @Test
    fun `counts whole days late and never negative`() {
        assertEquals(2, daysLate("2026-11-01T04:30:00Z", zone, now))
        assertEquals(1, daysLate("2026-11-02T18:29:00Z", zone, now)) // 23:59 IST the day before
        assertEquals(0, daysLate("2026-11-03T04:30:00Z", zone, now))
        assertEquals(0, daysLate("2026-11-09T04:30:00Z", zone, now))
    }

    @Test
    fun `junk timestamps stay upcoming instead of disappearing`() {
        assertEquals(TaskBucket.UPCOMING, taskBucket("not-a-date", zone, now))
        assertEquals(0, daysLate(null, zone, now))
        val groups = groupTasks(listOf(task("junk", "")), zone, now)
        assertEquals(listOf("junk"), groups.upcoming.map { it.id })
    }
}
