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
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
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
import com.vaani.crm.data.OperationsDashboard
import com.vaani.crm.data.OperationsFunnelRow
import com.vaani.crm.data.OperationsSourceRow
import com.vaani.crm.data.TeamMemberMetrics
import com.vaani.crm.data.formatDuration
import com.vaani.crm.data.zoneOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId

class OperationsViewModel(private val container: AppContainer) : ViewModel() {

    private val zone: ZoneId = zoneOf(container.session.me()?.user?.timezone)

    private val _rangeDays = MutableStateFlow(30)
    val rangeDays: StateFlow<Int> = _rangeDays.asStateFlow()

    private val _state = MutableStateFlow<Loadable<OperationsDashboard>>(Loadable.Loading)
    val state: StateFlow<Loadable<OperationsDashboard>> = _state.asStateFlow()

    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    init {
        load()
    }

    fun setRange(days: Int) {
        if (days == _rangeDays.value) return
        _rangeDays.value = days
        load()
    }

    fun refresh() = load()

    private fun load() {
        viewModelScope.launch {
            _refreshing.value = true
            try {
                val to = LocalDate.now(zone)
                val from = to.minusDays((_rangeDays.value - 1).toLong())
                _state.value = Loadable.Ready(container.api.operations(from.toString(), to.toString()))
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
fun OperationsScreen(container: AppContainer) {
    val vm: OperationsViewModel =
        viewModel(factory = viewModelFactory { initializer { OperationsViewModel(container) } })
    val state by vm.state.collectAsStateWithLifecycle()
    val rangeDays by vm.rangeDays.collectAsStateWithLifecycle()
    val refreshing by vm.refreshing.collectAsStateWithLifecycle()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        ScreenHeading(
            title = "Operations",
            subtitle = "Whole-organization performance",
            trailing = {
                if (refreshing) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                } else {
                    TextButton(onClick = vm::refresh) { Text("Refresh") }
                }
            },
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(7 to "7 days", 30 to "30 days", 90 to "90 days").forEach { (days, label) ->
                FilterChip(
                    selected = rangeDays == days,
                    onClick = { vm.setRange(days) },
                    label = { Text(label) },
                )
            }
        }

        when (val current = state) {
            Loadable.Loading -> LoadingBlock("Crunching the numbers…")
            is Loadable.Failed -> ErrorBlock(current.message) { vm.refresh() }
            is Loadable.Ready -> OperationsContent(current.value)
        }
    }
}

@Composable
private fun OperationsContent(data: OperationsDashboard) {
    val kpis = data.kpis
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        MetricCard(
            label = "Calls",
            value = kpis.calls.toString(),
            hint = "${kpis.connected} connected",
            modifier = Modifier.weight(1f),
        )
        MetricCard(
            label = "Connect rate",
            value = "${Math.round(kpis.connectRate * 100)}%",
            hint = "Avg ${formatDuration(kpis.avgTalkSeconds)} talk",
            modifier = Modifier.weight(1f),
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        MetricCard(
            label = "Leads created",
            value = kpis.leadsCreated.toString(),
            hint = "In this period",
            modifier = Modifier.weight(1f),
        )
        MetricCard(
            label = "Won",
            value = kpis.wonLeads.toString(),
            hint = "${Math.round(kpis.conversionRate * 100)}% conversion",
            modifier = Modifier.weight(1f),
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        MetricCard(
            label = "Talk time",
            value = formatDuration(kpis.talkTimeSeconds),
            hint = "Across all agents",
            modifier = Modifier.weight(1f),
        )
        MetricCard(
            label = "Overdue",
            value = kpis.overdueFollowUps.toString(),
            hint = "Follow-ups past due",
            modifier = Modifier.weight(1f),
        )
    }

    VaaniCard {
        SectionHeading("Pipeline", "Open leads by stage right now.")
        Spacer(Modifier.height(12.dp))
        if (data.funnel.isEmpty()) {
            Text(
                "No stages to show.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        } else {
            val max = data.funnel.maxOf { it.count.toFloat() }.coerceAtLeast(1f)
            data.funnel.forEachIndexed { index, row ->
                if (index > 0) Spacer(Modifier.height(12.dp))
                FunnelBar(row, max)
            }
        }
    }

    VaaniCard {
        SectionHeading("Sources", "Where leads came from and what closed.")
        Spacer(Modifier.height(10.dp))
        if (data.sources.isEmpty()) {
            Text(
                "No leads in this period.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        } else {
            data.sources.forEachIndexed { index, row ->
                if (index > 0) Spacer(Modifier.height(10.dp))
                SourceRow(row)
            }
        }
    }

    SectionHeading("Agents", "Calls and connects in this period.")
    if (data.agents.isEmpty()) {
        EmptyBlock("No agent activity", "Calls wrapped up by the team will appear here.")
    } else {
        VaaniCard {
            data.agents.forEachIndexed { index, agent ->
                if (index > 0) DividerLine()
                AgentRow(agent)
            }
        }
    }
}

@Composable
private fun FunnelBar(row: OperationsFunnelRow, maxCount: Float) {
    Column {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                row.stageName,
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            Text(
                row.count.toString(),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.height(4.dp))
        LinearProgressIndicator(
            progress = { (row.count.toFloat() / maxCount).coerceIn(0f, 1f) },
            modifier = Modifier.fillMaxWidth().height(6.dp),
        )
        if (row.valuePaise > 0) {
            Spacer(Modifier.height(2.dp))
            Text(
                formatRupees(row.valuePaise),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun SourceRow(row: OperationsSourceRow) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                sourceLabel(row.source),
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                "${row.leads} leads · ${row.won} won",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.width(8.dp))
        StatusChip("${Math.round(row.conversionRate * 100)}%", ChipTone.Neutral)
    }
}

@Composable
private fun AgentRow(agent: TeamMemberMetrics) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                agent.name,
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                roleLabel(agent.roleKey),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(callsLabel(agent.calls), style = MaterialTheme.typography.bodyMedium)
            Text(
                "${agent.connected} connected · ${formatDuration(agent.talkTimeSeconds)}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
