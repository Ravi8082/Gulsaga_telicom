// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm

import android.app.Application
import com.vaani.crm.data.AppContainer
import com.vaani.crm.data.Notifications
import com.vaani.crm.data.SyncScheduler

class VaaniApplication : Application() {

    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        Notifications.ensureChannels(this)
        SyncScheduler.schedulePeriodic(this)
    }
}
