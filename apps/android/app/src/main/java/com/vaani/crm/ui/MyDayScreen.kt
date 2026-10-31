// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.vaani.crm.data.ActiveCallStore
import com.vaani.crm.data.AppContainer
import com.vaani.crm.data.CallDetail
import com.vaani.crm.data.MyDayDashboard
import com.vaani.crm.data.MyDayQueueItem
import com.vaani.crm.data.SyncSnapshot
import com.vaani.crm.data.UpdateCallRequest
import com.vaani.crm.data.formatAgo
import com.vaani.crm.data.formatDay
import com.vaani.crm.data.formatDuration
import com.vaani.crm.data.formatHeaderDate
import com.vaani.crm.data.formatTime
import com.vaani.crm.data.isoFromMillis
import com.vaani.crm.data.isoNow
import com.vaani.crm.data.zoneOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId

class MyDayViewModel(private val container: AppContainer) : ViewModel() {

    private val _dashboard = MutableStateFlow<Loadable<MyDayDashboard>>(Loadable.Loading)
    val dashboard: StateFlow<Loadable<MyDayDashboard>> = _dashboard.asStateFlow()

    private val _activeCall = MutableStateFlow(container.activeCalls.current())
    val activeCall: StateFlow<ActiveCallStore.ActiveCall?> = _activeCall.asStateFlow()

    private val _sync = MutableStateFlow(container.syncStatus.read())
    val sync: StateFlow<SyncSnapshot?> = _sync.asStateFlow()

    private val _pendingWrapUps = MutableStateFlow(container.pendingWrapUps.count())
    val pendingWrapUps: StateFlow<Int> = _pendingWrapUps.asStateFlow()

    private val _syncing = MutableStateFlow(false)
    val syncing: StateFlow<Boolean> = _syncing.asStateFlow()

    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    private val _calls = MutableStateFlow<List<CallDetail>>(emptyList())
    val calls: StateFlow<List<CallDetail>> = _calls.asStateFlow()

    private val _editingCall = MutableStateFlow<CallDetail?>(null)
    val editingCall: StateFlow<CallDetail?> = _editingCall.asStateFlow()

    private val _editBusy = MutableStateFlow(false)
    val editBusy: StateFlow<Boolean> = _editBusy.asStateFlow()

    private val _editError = MutableStateFlow<String?>(null)
    val editError: StateFlow<String?> = _editError.asStateFlow()

    val wrapUp = WrapUpController(container)

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _refreshing.value = true
            try {
                val data = container.api.myDay()
                _dashboard.value = Loadable.Ready(data)
                loadLoggedCalls(data)
                // After a successful load the network is known to work, so retry anything queued offline.
                if (container.pendingWrapUps.count() > 0) {
                    val flush = container.wrapUpSender.flush()
                    if (flush.sent > 0) _dashboard.value = Loadable.Ready(container.api.myDay())
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _dashboard.value = Loadable.Failed(error.describe())
            } finally {
                _refreshing.value = false
                _sync.value = container.syncStatus.read()
                _pendingWrapUps.value = container.pendingWrapUps.count()
                _activeCall.value = container.activeCalls.current()
            }
        }
    }

    /** A failed call list must not break the queue, so this one swallows its own errors. */
    private suspend fun loadLoggedCalls(data: MyDayDashboard) {
        val zone = zoneOf(data.timezone)
        val startOfToday = LocalDate.now(zone).atStartOfDay(zone).toInstant().toString()
        try {
            _calls.value = container.api.calls(from = startOfToday, to = isoNow()).items
        } catch (error: CancellationException) {
            throw error
        } catch (_: Throwable) {
            _calls.value = emptyList()
        }
    }

    fun openCallEdit(call: CallDetail) {
        _editError.value = null
        _editingCall.value = call
    }

    fun dismissCallEdit() {
        _editingCall.value = null
        _editError.value = null
    }

    fun saveCallEdit(draft: CallEditDraft) {
        val call = _editingCall.value ?: return
        if (_editBusy.value) return
        viewModelScope.launch {
            _editBusy.value = true
            try {
                val saved = container.api.updateCall(
                    callId = call.id,
                    input = UpdateCallRequest(
                        outcome = draft.outcome,
                        disposition = draft.disposition ?: "",
                        notes = draft.notes ?: "",
                        nextFollowUpAt = draft.nextFollowUpAt,
                    ),
                )
                _calls.value = _calls.value.map { if (it.id == saved.id) saved else it }
                _editingCall.value = null
                _dashboard.value = Loadable.Ready(container.api.myDay())
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _editError.value = error.describe()
            } finally {
                _editBusy.value = false
            }
        }
    }

    fun refreshActiveCall() {
        _activeCall.value = container.activeCalls.current()
    }

    fun onDialStarted(item: MyDayQueueItem) {
        container.activeCalls.start(
            leadId = item.leadId,
            leadName = item.name,
            phone = item.phoneE164,
            startedAtMillis = System.currentTimeMillis(),
        )
        _activeCall.value = container.activeCalls.current()
    }

    fun dismissActiveCall() {
        container.activeCalls.clear()
        _activeCall.value = null
    }

    fun openWrapUpForActiveCall() {
        val active = _activeCall.value ?: return
        wrapUp.open(
            WrapUpTarget(
                leadId = active.leadId,
                leadName = active.leadName,
                startedAtMillis = active.startedAtMillis,
                initialDurationSeconds = active.durationSeconds(),
            ),
        )
    }

    fun openManualWrapUp(leadId: String, leadName: String) {
        wrapUp.open(
            WrapUpTarget(
                leadId = leadId,
                leadName = leadName,
                startedAtMillis = System.currentTimeMillis(),
                initialDurationSeconds = 0,
            ),
        )
    }

    fun dismissWrapUp() = wrapUp.dismiss()

    fun submitWrapUp(draft: WrapUpDraft) {
        viewModelScope.launch {
            wrapUp.submit(draft)
            _activeCall.value = container.activeCalls.current()
            _pendingWrapUps.value = container.pendingWrapUps.count()
            if (wrapUp.state.value.error == null) refresh()
        }
    }

    fun attachRecording(uri: android.net.Uri) {
        viewModelScope.launch { wrapUp.attach(uri) }
    }

    fun hasCallLogPermission(): Boolean = container.callLogScanner.hasPermission()

    fun syncNow() {
        if (_syncing.value) return
        viewModelScope.launch {
            _syncing.value = true
            try {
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
            } finally {
                _syncing.value = false
                _sync.value = container.syncStatus.read()
                _pendingWrapUps.value = container.pendingWrapUps.count()
                _activeCall.value = container.activeCalls.current()
            }
            refresh()
        }
    }
}

@Composable
fun MyDayScreen(container: AppContainer, onOpenLead: (String) -> Unit) {
    val vm: MyDayViewModel =
        viewModel(factory = viewModelFactory { initializer { MyDayViewModel(container) } })
    val dashboard by vm.dashboard.collectAsStateWithLifecycle()
    val activeCall by vm.activeCall.collectAsStateWithLifecycle()
    val sync by vm.sync.collectAsStateWithLifecycle()
    val pendingWrapUps by vm.pendingWrapUps.collectAsStateWithLifecycle()
    val syncing by vm.syncing.collectAsStateWithLifecycle()
    val refreshing by vm.refreshing.collectAsStateWithLifecycle()
    val wrapUp by vm.wrapUp.state.collectAsStateWithLifecycle()
    val calls by vm.calls.collectAsStateWithLifecycle()
    val editingCall by vm.editingCall.collectAsStateWithLifecycle()
    val editBusy by vm.editBusy.collectAsStateWithLifecycle()
    val editError by vm.editError.collectAsStateWithLifecycle()

    val me = container.session.me()
    val zone = remember(me?.user?.timezone) { zoneOf(me?.user?.timezone) }
    var canReadCallLog by remember { mutableStateOf(vm.hasCallLogPermission()) }
    var pendingCall by remember { mutableStateOf<MyDayQueueItem?>(null) }

    val callLogLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        canReadCallLog = granted
        if (granted) vm.syncNow()
    }
    val caller = rememberPhoneCaller {
        pendingCall?.let(vm::onDialStarted)
        pendingCall = null
    }

    LaunchedEffect(Unit) { vm.refreshActiveCall() }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        vm.refreshActiveCall()
        canReadCallLog = vm.hasCallLogPermission()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ScreenHeading(
            title = "My Day",
            subtitle = when (val state = dashboard) {
                is Loadable.Ready -> "${formatHeaderDate(state.value.date)} · ${state.value.queue.size} in your queue"
                else -> "Your calls for today"
            },
            trailing = {
                if (refreshing) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                } else {
                    TextButton(onClick = vm::refresh) { Text("Refresh") }
                }
            },
        )

        if (activeCall != null) {
            ActiveCallCard(
                active = activeCall!!,
                zone = zone,
                onWrapUp = vm::openWrapUpForActiveCall,
                onDismiss = vm::dismissActiveCall,
            )
        }

        when (val state = dashboard) {
            Loadable.Loading -> LoadingBlock("Loading your queue…")
            is Loadable.Failed -> ErrorBlock(state.message) { vm.refresh() }
            is Loadable.Ready -> {
                val data = state.value
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    MetricCard(
                        label = "Due today",
                        value = data.followUps.dueToday.toString(),
                        hint = "Follow-ups in the queue",
                        modifier = Modifier.weight(1f),
                    )
                    MetricCard(
                        label = "Overdue",
                        value = data.followUps.overdue.toString(),
                        hint = "Call these first",
                        modifier = Modifier.weight(1f),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    MetricCard(
                        label = "Calls today",
                        value = data.today.calls.toString(),
                        hint = "${formatDuration(data.today.talkTimeSeconds)} talk time",
                        modifier = Modifier.weight(1f),
                    )
                    MetricCard(
                        label = "Connect rate",
                        value = "${Math.round(data.today.connectRate * 100)}%",
                        hint = "${data.today.connected} connected",
                        modifier = Modifier.weight(1f),
                    )
                }

                SectionHeading(
                    title = "Today's queue",
                    subtitle = if (data.queue.isEmpty()) null else "Overdue first, then due today.",
                )
                if (data.queue.isEmpty()) {
                    EmptyBlock(
                        title = "Nothing due right now",
                        body = "When a follow-up is booked or a lead is assigned, it will appear here.",
                    )
                } else {
                    data.queue.forEach { item ->
                        QueueCard(
                            item = item,
                            zone = zone,
                            onOpen = { onOpenLead(item.leadId) },
                            onCall = {
                                pendingCall = item
                                caller(item.phoneE164)
                            },
                            onWrapUp = { vm.openManualWrapUp(item.leadId, item.name) },
                        )
                    }
                }
            }
        }

        LoggedCallsCard(calls = calls, zone = zone, onEdit = vm::openCallEdit)

        SyncCard(
            snapshot = sync,
            pendingWrapUps = pendingWrapUps,
            syncing = syncing,
            canReadCallLog = canReadCallLog,
            onGrantAccess = { callLogLauncher.launch(Manifest.permission.READ_CALL_LOG) },
            onSync = vm::syncNow,
        )

        Text(
            "Vaani stores only calls that match a lead assigned or visible to you. Calls to other " +
                "numbers are discarded on the server and never logged.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }

    val target = wrapUp.target
    if (target != null) {
        WrapUpSheet(
            leadName = target.leadName,
            initialDurationSeconds = target.initialDurationSeconds,
            zone = zone,
            canAttachRecording = container.session.has("recordings.upload"),
            busy = wrapUp.busy,
            error = wrapUp.error,
            savedCall = wrapUp.savedCall,
            queued = wrapUp.queued,
            recordingState = wrapUp.recording,
            onDismiss = vm::dismissWrapUp,
            onSubmit = vm::submitWrapUp,
            onAttachRecording = vm::attachRecording,
        )
    }

    val editing = editingCall
    if (editing != null) {
        CallEditSheet(
            call = editing,
            zone = zone,
            busy = editBusy,
            error = editError,
            onDismiss = vm::dismissCallEdit,
            onSave = vm::saveCallEdit,
        )
    }
}

@Composable
private fun ActiveCallCard(
    active: ActiveCallStore.ActiveCall,
    zone: ZoneId,
    onWrapUp: () -> Unit,
    onDismiss: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.primaryContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp)) {
            Text(
                "CALL IN PROGRESS",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onPrimaryContainer,
            )
            Spacer(Modifier.height(6.dp))
            Text(active.leadName, style = MaterialTheme.typography.titleLarge)
            Spacer(Modifier.height(2.dp))
            Text(
                "Dialled at ${formatTime(isoFromMillis(active.startedAtMillis), zone)} · " +
                    "${formatDuration(active.durationSeconds().toLong())} ago",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onPrimaryContainer,
            )
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onWrapUp) { Text("Wrap up") }
                Spacer(Modifier.width(4.dp))
                TextButton(onClick = onDismiss) { Text("Dismiss") }
            }
        }
    }
}

@Composable
private fun QueueCard(
    item: MyDayQueueItem,
    zone: ZoneId,
    onOpen: () -> Unit,
    onCall: () -> Unit,
    onWrapUp: () -> Unit,
) {
    VaaniCard(Modifier.clickable(onClick = onOpen)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    item.name,
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    item.phoneE164,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.width(8.dp))
            PriorityChip(item.priority)
        }
        Spacer(Modifier.height(10.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BucketChip(item.bucket, item.daysOverdue)
            Text(
                "${item.stageName} · ${formatTime(item.nextFollowUpAt, zone)}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (item.lastOutcome != null) {
            Spacer(Modifier.height(6.dp))
            Text(
                "Last call: ${outcomeLabel(item.lastOutcome)}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            CallButton(onClick = onCall)
            Spacer(Modifier.width(6.dp))
            OutlinedButton(
                onClick = onWrapUp,
                shape = RoundedCornerShape(50),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Text("Log outcome", fontSize = 13.sp)
            }
        }
    }
}

@Composable
private fun SyncCard(
    snapshot: SyncSnapshot?,
    pendingWrapUps: Int,
    syncing: Boolean,
    canReadCallLog: Boolean,
    onGrantAccess: () -> Unit,
    onSync: () -> Unit,
) {
    VaaniCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                SectionHeading(
                    title = "Call-log sync",
                    subtitle = "Last sync ${formatAgo(snapshot?.lastSyncAtMillis ?: 0L)}",
                )
            }
            if (syncing) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
            } else {
                TextButton(onClick = onSync) { Text("Sync now") }
            }
        }
        if (snapshot != null) {
            Spacer(Modifier.height(8.dp))
            Text(
                "Received ${snapshot.received} · Recorded ${snapshot.matched} · " +
                    "Discarded ${snapshot.discarded} · Duplicates ${snapshot.duplicates} · " +
                    "Skipped ${snapshot.invalid}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (snapshot.invalid > 0) {
                Text(
                    "Skipped calls started in the future or more than 90 days ago, " +
                        "so they were not stored.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (snapshot.failed > 0) {
                Text(
                    "${snapshot.failed} could not be stored and will not be sent again.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
            if (snapshot.discardedWrapUps > 0) {
                Text(
                    "${snapshot.discardedWrapUps} wrap-up${if (snapshot.discardedWrapUps == 1) "" else "s"} " +
                        "were rejected and dropped. Write the note into the lead instead.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
            if (snapshot.error != null) {
                Text(
                    snapshot.error,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
        }
        if (pendingWrapUps > 0) {
            Spacer(Modifier.height(6.dp))
            Text(
                "$pendingWrapUps wrap-up${if (pendingWrapUps == 1) "" else "s"} waiting to send.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (!canReadCallLog) {
            Spacer(Modifier.height(10.dp))
            Text(
                "Allow call-log access so calls made through your SIM are matched to leads. " +
                    "Without it, use “Log outcome” after each call.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedButton(onClick = onGrantAccess) { Text("Allow call-log access") }
        }
    }
}

/** Calls logged today through the app or the device call log, newest first. */
@Composable
private fun LoggedCallsCard(
    calls: List<CallDetail>,
    zone: ZoneId,
    onEdit: (CallDetail) -> Unit,
) {
    if (calls.isEmpty()) return
    VaaniCard {
        SectionHeading(
            title = "Recent logged calls",
            subtitle = "Tap a call to correct its outcome, notes or next follow-up.",
        )
        Spacer(Modifier.height(8.dp))
        calls.forEach { call ->
            LoggedCallRow(call = call, zone = zone, onEdit = { onEdit(call) })
        }
    }
}

@Composable
private fun LoggedCallRow(
    call: CallDetail,
    zone: ZoneId,
    onEdit: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceVariant,
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
    ) {
        Row(
            modifier = Modifier.clickable(onClick = onEdit).padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    call.leadName,
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    "${outcomeLabel(call.outcome)} · ${formatDay(call.startedAt, zone)} " +
                        "· ${formatDuration(call.durationSeconds.toLong())}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (!call.notes.isNullOrBlank()) {
                    Text(
                        call.notes.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.width(8.dp))
            Text("Edit", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
        }
    }
}
