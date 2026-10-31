// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.vaani.crm.data.AppContainer
import com.vaani.crm.data.TeamDashboard
import com.vaani.crm.data.TeamMemberMetrics
import com.vaani.crm.data.formatDuration
import com.vaani.crm.data.formatHeaderDate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class TeamViewModel(private val container: AppContainer) : ViewModel() {

    private val _state = MutableStateFlow<Loadable<TeamDashboard>>(Loadable.Loading)
    val state: StateFlow<Loadable<TeamDashboard>> = _state.asStateFlow()

    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _refreshing.value = true
            try {
                _state.value = Loadable.Ready(container.api.team())
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _state.value = Loadable.Failed(error.describe())
            } finally {
                _refreshing.value = false
            }
        }
    }
}

@Composable
fun TeamScreen(container: AppContainer) {
    val vm: TeamViewModel = viewModel(factory = viewModelFactory { initializer { TeamViewModel(container) } })
    val state by vm.state.collectAsStateWithLifecycle()
    val refreshing by vm.refreshing.collectAsStateWithLifecycle()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        ScreenHeading(
            title = "Team",
            subtitle = when (val current = state) {
                is Loadable.Ready -> {
                    val date = formatHeaderDate(current.value.date)
                    if (date.isBlank()) "Today's numbers" else "${date} · today's numbers"
                }
                else -> "Your team's calling activity"
            },
            trailing = {
                if (refreshing) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                } else {
                    TextButton(onClick = vm::refresh) { Text("Refresh") }
                }
            },
        )

        when (val current = state) {
            Loadable.Loading -> LoadingBlock("Loading the team…")
            is Loadable.Failed -> ErrorBlock(current.message) { vm.refresh() }
            is Loadable.Ready -> TeamContent(current.value)
        }
    }
}

@Composable
private fun TeamContent(data: TeamDashboard) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        MetricCard(
            label = "Calls",
            value = data.totals.calls.toString(),
            hint = "${formatDuration(data.totals.talkTimeSeconds)} talk time",
            modifier = Modifier.weight(1f),
        )
        MetricCard(
            label = "Connect rate",
            value = "${Math.round(data.totals.connectRate * 100)}%",
            hint = "${data.totals.connected} connected",
            modifier = Modifier.weight(1f),
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        MetricCard(
            label = "Overdue",
            value = data.totals.overdueFollowUps.toString(),
            hint = "Follow-ups past due",
            modifier = Modifier.weight(1f),
        )
        MetricCard(
            label = "Unassigned",
            value = data.distribution.unassignedOpen.toString(),
            hint = "Open leads with no owner",
            modifier = Modifier.weight(1f),
        )
    }

    VaaniCard {
        SectionHeading("Lead load", "How evenly the open book is shared.")
        Spacer(Modifier.height(10.dp))
        Text(
            "Lightest agent ${data.distribution.lightestOpen} · Heaviest ${data.distribution.heaviestOpen} · " +
                "Spread ${data.distribution.spread}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }

    SectionHeading("Members", "Calls and follow-ups for today.")
    if (data.members.isEmpty()) {
        EmptyBlock("No members yet", "Invite your calling team from the web app to see their numbers.")
    } else {
        data.members.forEach { member -> MemberCard(member) }
    }
}

@Composable
private fun MemberCard(member: TeamMemberMetrics) {
    VaaniCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    member.name,
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    roleLabel(member.roleKey),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.width(8.dp))
            Text(
                callsLabel(member.calls),
                style = MaterialTheme.typography.titleMedium,
            )
        }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            StatusChip("${member.openLeads} open", ChipTone.Neutral)
            StatusChip(
                "${member.overdueFollowUps} overdue",
                if (member.overdueFollowUps > 0) ChipTone.Danger else ChipTone.Neutral,
            )
            StatusChip(
                if (member.connected > 0) {
                    "${member.connected} connected · ${Math.round(member.connectRate * 100)}%"
                } else {
                    "No connects"
                },
                if (member.connected > 0) ChipTone.Accent else ChipTone.Neutral,
            )
        }
        Spacer(Modifier.height(8.dp))
        Text(
            "${member.dueTodayFollowUps} due today · ${formatDuration(member.talkTimeSeconds)} talk time",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
