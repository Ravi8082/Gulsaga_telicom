// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import com.vaani.crm.data.LeadActivityRow
import com.vaani.crm.data.LeadDetail
import com.vaani.crm.data.formatDuration
import com.vaani.crm.data.formatFull
import com.vaani.crm.data.formatTime
import com.vaani.crm.data.isoFromMillis
import com.vaani.crm.data.parseIsoMillis
import com.vaani.crm.data.zoneOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.ZoneId

class LeadDetailViewModel(
    private val container: AppContainer,
    private val leadId: String,
) : ViewModel() {

    private val _state = MutableStateFlow<Loadable<LeadDetail>>(Loadable.Loading)
    val state: StateFlow<Loadable<LeadDetail>> = _state.asStateFlow()

    private val _activeCall = MutableStateFlow(currentCall())
    val activeCall: StateFlow<ActiveCallStore.ActiveCall?> = _activeCall.asStateFlow()

    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    val wrapUp = WrapUpController(container)

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _refreshing.value = true
            try {
                _state.value = Loadable.Ready(container.api.lead(leadId))
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _state.value = Loadable.Failed(error.describe())
            } finally {
                _refreshing.value = false
                _activeCall.value = currentCall()
            }
        }
    }

    fun refreshActiveCall() {
        _activeCall.value = currentCall()
    }

    fun onDialStarted(detail: LeadDetail) {
        container.activeCalls.start(
            leadId = detail.id,
            leadName = detail.name,
            phone = detail.phoneE164,
            startedAtMillis = System.currentTimeMillis(),
        )
        _activeCall.value = currentCall()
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

    fun openManualWrapUp(detail: LeadDetail) {
        wrapUp.open(
            WrapUpTarget(
                leadId = detail.id,
                leadName = detail.name,
                startedAtMillis = System.currentTimeMillis(),
                initialDurationSeconds = 0,
            ),
        )
    }

    fun submitWrapUp(draft: WrapUpDraft) {
        viewModelScope.launch {
            wrapUp.submit(draft)
            _activeCall.value = currentCall()
            if (wrapUp.state.value.error == null) refresh()
        }
    }

    fun attachRecording(uri: android.net.Uri) {
        viewModelScope.launch { wrapUp.attach(uri) }
    }

    fun dismissWrapUp() = wrapUp.dismiss()

    fun dismissActiveCall() {
        container.activeCalls.clear()
        _activeCall.value = null
    }

    private fun currentCall(): ActiveCallStore.ActiveCall? =
        container.activeCalls.current()?.takeIf { it.leadId == leadId }
}

@Composable
fun LeadDetailScreen(container: AppContainer, leadId: String, onBack: () -> Unit) {
    val vm: LeadDetailViewModel = viewModel(
        factory = viewModelFactory { initializer { LeadDetailViewModel(container, leadId) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val activeCall by vm.activeCall.collectAsStateWithLifecycle()
    val refreshing by vm.refreshing.collectAsStateWithLifecycle()
    val wrapUp by vm.wrapUp.state.collectAsStateWithLifecycle()
    val zone = remember { zoneOf(container.session.me()?.user?.timezone) }

    var pendingCall by remember { mutableStateOf<LeadDetail?>(null) }
    val caller = rememberPhoneCaller {
        pendingCall?.let(vm::onDialStarted)
        pendingCall = null
    }

    LaunchedEffect(leadId) { vm.refreshActiveCall() }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { vm.refreshActiveCall() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(Icons.Outlined.ArrowBack, contentDescription = "Back")
            }
            Column(Modifier.weight(1f)) {
                Text("LEAD", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                Text(
                    when (val current = state) {
                        is Loadable.Ready -> current.value.name
                        else -> "Lead"
                    },
                    style = MaterialTheme.typography.titleLarge,
                )
            }
            if (refreshing) CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
        }

        if (activeCall != null) {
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
                    Spacer(Modifier.height(4.dp))
                    Text(
                        "Dialled at ${formatTime(isoFromMillis(activeCall!!.startedAtMillis), zone)} · " +
                            "${formatDuration(activeCall!!.durationSeconds().toLong())} ago",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                    )
                    Spacer(Modifier.height(8.dp))
                    Row {
                        TextButton(onClick = vm::openWrapUpForActiveCall) { Text("Wrap up this call") }
                        TextButton(onClick = vm::dismissActiveCall) { Text("Dismiss") }
                    }
                }
            }
        }

        when (val current = state) {
            Loadable.Loading -> LoadingBlock("Loading lead…")
            is Loadable.Failed -> ErrorBlock(current.message) { vm.refresh() }
            is Loadable.Ready -> LeadContent(
                lead = current.value,
                zone = zone,
                onCall = {
                    pendingCall = current.value
                    caller(current.value.phoneE164)
                },
                onLogCall = { vm.openManualWrapUp(current.value) },
            )
        }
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
}

@Composable
private fun LeadContent(
    lead: LeadDetail,
    zone: ZoneId,
    onCall: () -> Unit,
    onLogCall: () -> Unit,
) {
    VaaniCard {
        Text(lead.name, style = MaterialTheme.typography.headlineSmall)
        if (!lead.company.isNullOrBlank()) {
            Spacer(Modifier.height(2.dp))
            Text(
                lead.company,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.height(4.dp))
        Text(lead.phoneE164, style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            StatusChip(lead.stageName.ifBlank { "Open" }, ChipTone.Neutral)
            PriorityChip(lead.priority)
            if (lead.status != "open") {
                StatusChip(lead.status, if (lead.status == "won") ChipTone.Accent else ChipTone.Danger)
            }
        }
        Spacer(Modifier.height(14.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            CallButton(onClick = onCall)
            Spacer(Modifier.width(6.dp))
            OutlinedButton(
                onClick = onLogCall,
                shape = RoundedCornerShape(50),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Text("Log a call", fontSize = 13.sp)
            }
        }
    }

    VaaniCard {
        SectionHeading("Details")
        Spacer(Modifier.height(10.dp))
        if (!lead.email.isNullOrBlank()) InfoRow("Email", lead.email)
        if (!lead.city.isNullOrBlank()) InfoRow("City", lead.city)
        if (lead.valuePaise != null) InfoRow("Deal value", formatRupees(lead.valuePaise))
        if (!lead.createdByName.isNullOrBlank()) InfoRow("Added by", lead.createdByName)
        if (lead.nextFollowUpAt != null) {
            val overdue = (parseIsoMillis(lead.nextFollowUpAt) ?: 0L) < System.currentTimeMillis()
            InfoRow(
                label = "Next follow-up",
                value = formatFull(lead.nextFollowUpAt, zone),
                emphasise = overdue,
            )
        }
        if (!lead.lastOutcome.isNullOrBlank()) InfoRow("Last outcome", outcomeLabel(lead.lastOutcome))
        if (!lead.notes.isNullOrBlank()) {
            Spacer(Modifier.height(8.dp))
            Text("NOTES", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(4.dp))
            Text(lead.notes, style = MaterialTheme.typography.bodyMedium)
        }
    }

    SectionHeading("Activity", "Calls, notes and follow-ups in order.")
    if (lead.activities.isEmpty()) {
        EmptyBlock("No activity yet", "Wrap up a call or set a follow-up to start the history.")
    } else {
        lead.activities.forEach { activity ->
            ActivityCard(activity, zone)
        }
    }
}

@Composable
private fun InfoRow(label: String, value: String, emphasise: Boolean = false) {
    Row(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        Text(
            label,
            modifier = Modifier.width(112.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            value,
            style = MaterialTheme.typography.bodyMedium,
            color = if (emphasise) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
        )
    }
}

@Composable
private fun ActivityCard(activity: LeadActivityRow, zone: ZoneId) {
    VaaniCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    activity.kind.replaceFirstChar { it.uppercase() },
                    style = MaterialTheme.typography.titleMedium,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    activity.summary,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.width(8.dp))
            Text(
                formatTime(activity.occurredAt, zone),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (activity.outcome != null || activity.nextFollowUpAt != null) {
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (activity.outcome != null) {
                    StatusChip(outcomeLabel(activity.outcome), ChipTone.Accent)
                }
                if (activity.nextFollowUpAt != null) {
                    StatusChip("Next ${formatTime(activity.nextFollowUpAt, zone)}", ChipTone.Warm)
                }
            }
        }
    }
}
