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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.vaani.crm.data.AppContainer
import com.vaani.crm.data.TaskRow
import com.vaani.crm.data.daysLate
import com.vaani.crm.data.formatDay
import com.vaani.crm.data.formatTime
import com.vaani.crm.data.groupTasks
import com.vaani.crm.data.zoneOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

class TasksViewModel(private val container: AppContainer) : ViewModel() {

    private val zone: ZoneId = zoneOf(container.session.me()?.user?.timezone)

    private val _state = MutableStateFlow<Loadable<List<TaskRow>>>(Loadable.Loading)
    val state: StateFlow<Loadable<List<TaskRow>>> = _state.asStateFlow()

    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    private val _busyId = MutableStateFlow<String?>(null)
    val busyId: StateFlow<String?> = _busyId.asStateFlow()

    private val _composing = MutableStateFlow(false)
    val composing: StateFlow<Boolean> = _composing.asStateFlow()

    private val _saving = MutableStateFlow(false)
    val saving: StateFlow<Boolean> = _saving.asStateFlow()

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()

    init {
        load()
    }

    fun timeZone(): ZoneId = zone

    fun refresh() = load()

    fun startComposing() {
        _error.value = null
        _composing.value = true
    }

    fun cancelComposing() {
        _composing.value = false
        _error.value = null
    }

    fun complete(task: TaskRow) {
        if (_busyId.value != null) return
        viewModelScope.launch {
            _busyId.value = task.id
            _error.value = null
            try {
                container.api.setTaskStatus(task.id, "done")
                load()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _error.value = error.describe()
            } finally {
                _busyId.value = null
            }
        }
    }

    fun create(title: String, dueToday: Boolean) {
        val clean = title.trim()
        if (clean.isEmpty()) {
            _error.value = "Write the task first."
            return
        }
        if (_saving.value) return
        viewModelScope.launch {
            _saving.value = true
            _error.value = null
            try {
                val day = LocalDate.now(zone).let { if (dueToday) it else it.plusDays(1) }
                val time = if (dueToday) LocalTime.of(18, 0) else LocalTime.of(10, 0)
                val dueAt = day.atTime(time).atZone(zone).toInstant().toString()
                container.api.createTask(clean, dueAt)
                _composing.value = false
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _error.value = error.describe()
            } finally {
                _saving.value = false
                if (_composing.value.not()) load()
            }
        }
    }

    private fun load() {
        viewModelScope.launch {
            _refreshing.value = true
            try {
                _state.value = Loadable.Ready(container.api.tasks(status = "open", limit = 200))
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
fun TasksScreen(container: AppContainer, onOpenLead: (String) -> Unit) {
    val vm: TasksViewModel =
        viewModel(factory = viewModelFactory { initializer { TasksViewModel(container) } })
    val state by vm.state.collectAsStateWithLifecycle()
    val busyId by vm.busyId.collectAsStateWithLifecycle()
    val composing by vm.composing.collectAsStateWithLifecycle()
    val saving by vm.saving.collectAsStateWithLifecycle()
    val error by vm.error.collectAsStateWithLifecycle()
    val zone = remember { vm.timeZone() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        ScreenHeading(
            title = "Tasks",
            subtitle = "Open work assigned to you, earliest first. Completing it here updates the web app too.",
        )

        if (composing) {
            ComposeTaskCard(saving = saving, onCancel = vm::cancelComposing, onCreate = vm::create)
        } else {
            OutlinedButton(onClick = vm::startComposing, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Add a task")
            }
        }

        if (error != null) {
            Text(
                error.orEmpty(),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }

        when (val current = state) {
            is Loadable.Loading -> LoadingBlock("Loading your tasks…")
            is Loadable.Failed -> VaaniCard {
                Text(current.message, style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(10.dp))
                OutlinedButton(onClick = vm::refresh) { Text("Try again") }
            }
            is Loadable.Ready -> {
                val groups = groupTasks(current.value, zone)
                if (groups.openCount == 0) {
                    VaaniCard {
                        Text("Nothing open", style = MaterialTheme.typography.titleMedium)
                        Spacer(Modifier.height(4.dp))
                        Text(
                            "Tasks created here, on a lead or in the web app appear in this list.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                } else {
                    TaskSection(
                        "Overdue",
                        groups.overdue,
                        zone,
                        busyId,
                        onComplete = vm::complete,
                        onOpenLead = onOpenLead,
                        accent = MaterialTheme.colorScheme.error,
                    )
                    TaskSection(
                        "Today",
                        groups.today,
                        zone,
                        busyId,
                        onComplete = vm::complete,
                        onOpenLead = onOpenLead,
                    )
                    TaskSection(
                        "Upcoming",
                        groups.upcoming,
                        zone,
                        busyId,
                        onComplete = vm::complete,
                        onOpenLead = onOpenLead,
                    )
                }
            }
        }
    }
}

@Composable
private fun ComposeTaskCard(
    saving: Boolean,
    onCancel: () -> Unit,
    onCreate: (String, Boolean) -> Unit,
) {
    var title by remember { mutableStateOf("") }
    var dueToday by remember { mutableStateOf(true) }

    VaaniCard {
        Text("New task", style = MaterialTheme.typography.titleMedium)
        Spacer(Modifier.height(10.dp))
        OutlinedTextField(
            value = title,
            onValueChange = { title = it.take(200) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("What needs doing?") },
            singleLine = true,
        )
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = dueToday,
                onClick = { dueToday = true },
                label = { Text("Today, 6 pm") },
            )
            FilterChip(
                selected = !dueToday,
                onClick = { dueToday = false },
                label = { Text("Tomorrow, 10 am") },
            )
        }
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { onCreate(title, dueToday) }, enabled = !saving) {
                if (saving) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                    )
                    Spacer(Modifier.width(8.dp))
                }
                Text("Add task")
            }
            TextButton(onClick = onCancel, enabled = !saving) { Text("Cancel") }
        }
    }
}

@Composable
private fun TaskSection(
    title: String,
    tasks: List<TaskRow>,
    zone: ZoneId,
    busyId: String?,
    onComplete: (TaskRow) -> Unit,
    onOpenLead: (String) -> Unit,
    accent: androidx.compose.ui.graphics.Color? = null,
) {
    if (tasks.isEmpty()) return
    Text(
        "$title · ${tasks.size}",
        style = MaterialTheme.typography.titleSmall,
        color = accent ?: MaterialTheme.colorScheme.onSurfaceVariant,
    )
    tasks.forEach { task ->
        TaskCard(
            task = task,
            zone = zone,
            busy = busyId == task.id,
            onComplete = { onComplete(task) },
            onOpenLead = { task.leadId?.let(onOpenLead) },
            accent = accent,
        )
    }
}

@Composable
private fun TaskCard(
    task: TaskRow,
    zone: ZoneId,
    busy: Boolean,
    onComplete: () -> Unit,
    onOpenLead: () -> Unit,
    accent: androidx.compose.ui.graphics.Color?,
) {
    val lateDays = daysLate(task.dueAt, zone)
    val dueLabel = when {
        lateDays > 0 -> if (lateDays == 1) "1 day overdue" else "$lateDays days overdue"
        else -> "${formatDay(task.dueAt, zone)} · ${formatTime(task.dueAt, zone)}"
    }

    VaaniCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    task.title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!task.leadName.isNullOrBlank()) {
                    Spacer(Modifier.height(2.dp))
                    Text(
                        task.leadName,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Spacer(Modifier.width(8.dp))
            PriorityChip(task.priority)
        }
        Spacer(Modifier.height(8.dp))
        Text(
            dueLabel,
            style = MaterialTheme.typography.bodySmall,
            color = accent ?: MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (!task.leadName.isNullOrBlank()) {
                OutlinedButton(onClick = onOpenLead) { Text("Open lead") }
            }
            Spacer(Modifier.weight(1f))
            TextButton(onClick = onComplete, enabled = !busy) {
                if (busy) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                } else {
                    Icon(
                        Icons.Outlined.CheckCircle,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(6.dp))
                }
                Text("Mark done")
            }
        }
    }
}
