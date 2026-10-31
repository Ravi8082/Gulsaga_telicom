// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.CallLog
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class CallLogScanner(private val context: Context) {

    fun hasPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG) ==
            PackageManager.PERMISSION_GRANTED

    /**
     * Reads at most [limit] of the most recent calls since [sinceMillis]. The device log
     * is the only local copy; this class keeps nothing after the read.
     */
    suspend fun recentCalls(sinceMillis: Long, limit: Int = 400): List<DeviceCall> =
        withContext(Dispatchers.IO) {
            val projection = arrayOf(
                CallLog.Calls._ID,
                CallLog.Calls.NUMBER,
                CallLog.Calls.TYPE,
                CallLog.Calls.DATE,
                CallLog.Calls.DURATION,
            )
            val calls = mutableListOf<DeviceCall>()
            context.contentResolver.query(
                CallLog.Calls.CONTENT_URI,
                projection,
                "${CallLog.Calls.DATE} >= ?",
                arrayOf(sinceMillis.toString()),
                "${CallLog.Calls.DATE} DESC",
            )?.use { cursor ->
                val idIndex = cursor.getColumnIndexOrThrow(CallLog.Calls._ID)
                val numberIndex = cursor.getColumnIndexOrThrow(CallLog.Calls.NUMBER)
                val typeIndex = cursor.getColumnIndexOrThrow(CallLog.Calls.TYPE)
                val dateIndex = cursor.getColumnIndexOrThrow(CallLog.Calls.DATE)
                val durationIndex = cursor.getColumnIndexOrThrow(CallLog.Calls.DURATION)
                while (cursor.moveToNext() && calls.size < limit) {
                    calls.add(
                        DeviceCall(
                            id = cursor.getLong(idIndex),
                            number = cursor.getString(numberIndex),
                            type = cursor.getInt(typeIndex),
                            dateMillis = cursor.getLong(dateIndex),
                            durationSeconds = cursor.getInt(durationIndex),
                        ),
                    )
                }
            }
            calls
        }

    companion object {
        const val FIRST_SYNC_WINDOW_DAYS = 30L
        private const val DAY_MILLIS = 24L * 60L * 60L * 1000L

        fun windowStart(lastSyncMillis: Long, now: Long = System.currentTimeMillis()): Long =
            if (lastSyncMillis <= 0L) {
                now - FIRST_SYNC_WINDOW_DAYS * DAY_MILLIS
            } else {
                // Overlap by a day so a call made around the previous boundary is not lost.
                lastSyncMillis - DAY_MILLIS
            }
    }
}
