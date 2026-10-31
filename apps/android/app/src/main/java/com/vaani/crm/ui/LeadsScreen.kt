// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.vaani.crm.data.AppContainer
import com.vaani.crm.data.LeadRow
import com.vaani.crm.data.formatTime
import com.vaani.crm.data.parseIsoMillis
import com.vaani.crm.data.zoneOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.ZoneId

class LeadsViewModel(private val container: AppContainer) : ViewModel() {

    val canSeeAll: Boolean = container.session.has("leads.view.all")
    private val myUserId: String? = container.session.me()?.user?.id

    private val _state = MutableStateFlow<Loadable<List<LeadRow>>>(Loadable.Loading)
    val state: StateFlow<Loadable<List<LeadRow>>> = _state.asStateFlow()

    private val _total = MutableStateFlow(0)
    val total: StateFlow<Int> = _total.asStateFlow()

    private val _query = MutableStateFlow("")
    val query: StateFlow<String> = _query.asStateFlow()

    private val _showAll = MutableStateFlow(false)
    val showAll: StateFlow<Boolean> = _showAll.asStateFlow()

    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    private var searchJob: Job? = null

    init {
        load()
    }

    fun setQuery(value: String) {
        _query.value = value.take(80)
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            delay(300)
            load()
        }
    }

    fun setShowAll(value: Boolean) {
        if (value && !canSeeAll) return
        if (_showAll.value == value) return
        _showAll.value = value
        load()
    }

    fun refresh() = load()

    private fun load() {
        viewModelScope.launch {
            _refreshing.value = true
            try {
                val page = container.api.leads(
                    ownerUserId = if (_showAll.value) null else myUserId,
                    query = _query.value.trim(),
                    status = "open",
                    pageSize = 100,
                )
                _state.value = Loadable.Ready(page.items)
                _total.value = page.total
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
fun LeadsScreen(container: AppContainer, onOpenLead: (String) -> Unit) {
    val vm: LeadsViewModel =
        viewModel(factory = viewModelFactory { initializer { LeadsViewModel(container) } })
    val state by vm.state.collectAsStateWithLifecycle()
    val total by vm.total.collectAsStateWithLifecycle()
    val query by vm.query.collectAsStateWithLifecycle()
    val showAll by vm.showAll.collectAsStateWithLifecycle()
    val refreshing by vm.refreshing.collectAsStateWithLifecycle()
    val zone = remember { zoneOf(container.session.me()?.user?.timezone) }

    var pendingCall by remember { mutableStateOf<LeadRow?>(null) }
    val caller = rememberPhoneCaller {
        val lead = pendingCall
        if (lead != null) container.activeCalls.start(
            leadId = lead.id,
            leadName = lead.name,
            phone = lead.phoneE164,
            startedAtMillis = System.currentTimeMillis(),
        )
        pendingCall = null
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        ScreenHeading(
            title = "Leads",
            subtitle = when (val current = state) {
                is Loadable.Ready -> "${current.value.size} open lead${if (current.value.size == 1) "" else "s"}" +
                    if (total > current.value.size) " of $total" else ""
                else -> "Open leads you can call"
            },
            trailing = {
                if (refreshing) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                } else {
                    TextButton(onClick = vm::refresh) { Text("Refresh") }
                }
            },
        )

        OutlinedTextField(
            value = query,
            onValueChange = vm::setQuery,
            placeholder = { Text("Search name or phone") },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            trailingIcon = {
                if (query.isNotEmpty()) {
                    IconButton(onClick = { vm.setQuery("") }) {
                        Icon(Icons.Outlined.Close, contentDescription = "Clear search")
                    }
                }
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            modifier = Modifier.fillMaxWidth(),
        )

        if (vm.canSeeAll) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = !showAll,
                    onClick = { vm.setShowAll(false) },
                    label = { Text("My leads") },
                )
                FilterChip(
                    selected = showAll,
                    onClick = { vm.setShowAll(true) },
                    label = { Text("All open") },
                )
            }
        }

        when (val current = state) {
            Loadable.Loading -> LoadingBlock("Loading leads…")
            is Loadable.Failed -> ErrorBlock(current.message) { vm.refresh() }
            is Loadable.Ready -> {
                if (current.value.isEmpty()) {
                    EmptyBlock(
                        title = "No leads found",
                        body = if (query.isBlank()) {
                            "Leads assigned to you will appear here. Ask your manager for work."
                        } else {
                            "Try a different name or phone number."
                        },
                    )
                } else {
                    current.value.forEach { lead ->
                        LeadCard(
                            lead = lead,
                            zone = zone,
                            onOpen = { onOpenLead(lead.id) },
                            onCall = {
                                pendingCall = lead
                                caller(lead.phoneE164)
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun LeadCard(lead: LeadRow, zone: ZoneId, onOpen: () -> Unit, onCall: () -> Unit) {
    VaaniCard(Modifier.clickable(onClick = onOpen)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    lead.name,
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    lead.phoneE164,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.width(8.dp))
            PriorityChip(lead.priority)
        }
        Spacer(Modifier.height(10.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            StatusChip(lead.stageName.ifBlank { "Open" }, ChipTone.Neutral)
            if (lead.ownerName != null) {
                Text(
                    lead.ownerName,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        val followUp = lead.nextFollowUpAt
        if (followUp != null) {
            val millis = parseIsoMillis(followUp)
            val overdue = millis != null && millis < System.currentTimeMillis()
            Spacer(Modifier.height(6.dp))
            Text(
                "Follow-up ${formatTime(followUp, zone)}",
                style = MaterialTheme.typography.bodySmall,
                color = if (overdue) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            CallButton(onClick = onCall)
            Spacer(Modifier.width(6.dp))
            OutlinedButton(
                onClick = onOpen,
                shape = RoundedCornerShape(50),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Text("Open", fontSize = 13.sp)
            }
        }
    }
}
