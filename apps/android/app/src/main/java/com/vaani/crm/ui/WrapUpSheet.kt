// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.vaani.crm.data.CallDetail
import com.vaani.crm.data.formatTime
import com.vaani.crm.data.parseIsoMillis
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

data class WrapUpDraft(
    val outcome: String,
    val disposition: String?,
    val notes: String?,
    val durationSeconds: Int,
    val nextFollowUpAt: String?,
)

/** An edit of a wrap-up that is already on the server. Blank strings clear the field. */
data class CallEditDraft(
    val outcome: String,
    val disposition: String?,
    val notes: String?,
    val nextFollowUpAt: String? = null,
)

sealed interface RecordingUiState {
    data object Idle : RecordingUiState
    data object Uploading : RecordingUiState
    data class Uploaded(val sizeBytes: Long) : RecordingUiState
    data class Failed(val message: String) : RecordingUiState
}

@Composable
fun WrapUpSheet(
    leadName: String,
    initialDurationSeconds: Int,
    zone: ZoneId,
    canAttachRecording: Boolean,
    busy: Boolean,
    error: String?,
    savedCall: CallDetail?,
    queued: Boolean,
    recordingState: RecordingUiState,
    onDismiss: () -> Unit,
    onSubmit: (WrapUpDraft) -> Unit,
    onAttachRecording: (android.net.Uri) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 8.dp),
        ) {
            Text("Wrap up this call", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(4.dp))
            Text(leadName, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(16.dp))

            when {
                savedCall != null -> SavedContent(savedCall, canAttachRecording, recordingState, onAttachRecording, onDismiss)
                queued -> QueuedContent(onDismiss)
                else -> WrapUpForm(
                    initialDurationSeconds = initialDurationSeconds,
                    zone = zone,
                    busy = busy,
                    error = error,
                    onSubmit = onSubmit,
                )
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}

@Composable
private fun WrapUpForm(
    initialDurationSeconds: Int,
    zone: ZoneId,
    busy: Boolean,
    error: String?,
    onSubmit: (WrapUpDraft) -> Unit,
) {
    var outcome by remember { mutableStateOf<String?>(null) }
    var disposition by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var minutes by remember {
        mutableStateOf(if (initialDurationSeconds > 0) (initialDurationSeconds / 60).toString() else "")
    }
    var followUpEnabled by remember { mutableStateOf(false) }
    var followUpDate by remember { mutableStateOf(LocalDate.now(zone).plusDays(1)) }
    var followUpTime by remember { mutableStateOf(LocalTime.of(10, 0)) }
    val context = LocalContext.current
    val dateFormatter = remember { DateTimeFormatter.ofPattern("d MMM yyyy") }
    val timeFormatter = remember { DateTimeFormatter.ofPattern("h:mm a") }

    Text("OUTCOME", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    Spacer(Modifier.height(6.dp))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        OUTCOMES.forEach { key ->
            FilterChip(
                selected = outcome == key,
                onClick = { outcome = key },
                label = { Text(OUTCOME_LABELS[key] ?: key) },
            )
        }
    }
    Spacer(Modifier.height(12.dp))
    OutlinedTextField(
        value = disposition,
        onValueChange = { disposition = it.take(80) },
        label = { Text("Disposition (optional)") },
        placeholder = { Text("e.g. Site visit, Brochure sent") },
        modifier = Modifier.fillMaxWidth(),
        singleLine = true,
    )
    Spacer(Modifier.height(10.dp))
    OutlinedTextField(
        value = notes,
        onValueChange = { notes = it.take(2000) },
        label = { Text("Notes") },
        modifier = Modifier.fillMaxWidth().height(110.dp),
    )
    Spacer(Modifier.height(10.dp))
    OutlinedTextField(
        value = minutes,
        onValueChange = { value -> minutes = value.filter { it.isDigit() }.take(4) },
        label = { Text("Duration in minutes") },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = Modifier.fillMaxWidth(),
        singleLine = true,
    )
    Spacer(Modifier.height(12.dp))
    Row(verticalAlignment = Alignment.CenterVertically) {
        Switch(checked = followUpEnabled, onCheckedChange = { followUpEnabled = it })
        Spacer(Modifier.width(10.dp))
        Column {
            Text("Set the next follow-up", style = MaterialTheme.typography.bodyMedium)
            Text(
                "Keeps the lead in your My Day queue.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
    if (followUpEnabled) {
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(
                onClick = {
                    DatePickerDialog(
                        context,
                        { _, year, month, day -> followUpDate = LocalDate.of(year, month + 1, day) },
                        followUpDate.year,
                        followUpDate.monthValue - 1,
                        followUpDate.dayOfMonth,
                    ).show()
                },
            ) { Text(followUpDate.format(dateFormatter)) }
            OutlinedButton(
                onClick = {
                    TimePickerDialog(
                        context,
                        { _, hour, minute -> followUpTime = LocalTime.of(hour, minute) },
                        followUpTime.hour,
                        followUpTime.minute,
                        false,
                    ).show()
                },
            ) { Text(followUpTime.format(timeFormatter)) }
        }
    }
    if (error != null) {
        Spacer(Modifier.height(12.dp))
        Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
    }
    Spacer(Modifier.height(16.dp))
    Button(
        onClick = {
            val chosen = outcome ?: return@Button
            val nextFollowUp = if (followUpEnabled) {
                followUpDate.atTime(followUpTime).atZone(zone).toInstant().toString()
            } else {
                null
            }
            val seconds = (minutes.toIntOrNull() ?: 0) * 60
            onSubmit(
                WrapUpDraft(
                    outcome = chosen,
                    disposition = disposition.trim().ifBlank { null },
                    notes = notes.trim().ifBlank { null },
                    durationSeconds = seconds.coerceIn(0, 86_400),
                    nextFollowUpAt = nextFollowUp,
                ),
            )
        },
        enabled = outcome != null && !busy,
        modifier = Modifier.fillMaxWidth(),
    ) {
        if (busy) {
            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
            Spacer(Modifier.width(8.dp))
        }
        Text(if (busy) "Saving…" else "Save wrap-up")
    }
}

@Composable
private fun SavedContent(
    call: CallDetail,
    canAttachRecording: Boolean,
    recordingState: RecordingUiState,
    onAttachRecording: (android.net.Uri) -> Unit,
    onDismiss: () -> Unit,
) {
    var consent by remember { mutableStateOf(false) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && consent) onAttachRecording(uri)
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            Icons.Outlined.CheckCircle,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(22.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text("Call saved", style = MaterialTheme.typography.titleMedium)
    }
    Spacer(Modifier.height(6.dp))
    Text(
        "Outcome: ${outcomeLabel(call.outcome)}",
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    if (canAttachRecording) {
        Spacer(Modifier.height(18.dp))
        Text(
            "ATTACH A RECORDING (OPTIONAL)",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            "Vaani never records calls. You can attach an audio file you are allowed to keep, " +
                "for example one supplied by your carrier. It is stored with this call.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = consent, onCheckedChange = { consent = it })
            Text(
                "I have consent to store this recording.",
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.weight(1f),
            )
        }
        OutlinedButton(
            onClick = { picker.launch(arrayOf("audio/*")) },
            enabled = consent && recordingState !is RecordingUiState.Uploading,
        ) { Text("Choose audio file") }
        when (recordingState) {
            RecordingUiState.Uploading -> Text(
                "Uploading…",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            is RecordingUiState.Uploaded -> Text(
                "Recording attached (${recordingState.sizeBytes / 1024} KB).",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.primary,
            )
            is RecordingUiState.Failed -> Text(
                recordingState.message,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
            RecordingUiState.Idle -> Unit
        }
    }
    Spacer(Modifier.height(16.dp))
    Button(onClick = onDismiss, modifier = Modifier.fillMaxWidth()) { Text("Done") }
}

@Composable
private fun QueuedContent(onDismiss: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            Icons.Outlined.CloudOff,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(22.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text("Saved on this phone", style = MaterialTheme.typography.titleMedium)
    }
    Spacer(Modifier.height(6.dp))
    Text(
        "You are offline. The wrap-up is queued and will be sent automatically when the " +
            "connection returns. The call log sync will also pick up the duration.",
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(16.dp))
    Button(onClick = onDismiss, modifier = Modifier.fillMaxWidth()) { Text("Done") }
}

/**
 * Edits a wrap-up that is already stored. Duration is deliberately absent: the device call
 * log owns it, and `PATCH /calls/:id` will not accept a new one.
 */
@Composable
fun CallEditSheet(
    call: CallDetail,
    zone: ZoneId,
    busy: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onSave: (CallEditDraft) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 8.dp),
        ) {
            Text("Edit wrap-up", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(4.dp))
            Text(
                "${call.leadName} · ${formatTime(call.startedAt, zone)}",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(16.dp))

            var outcome by remember { mutableStateOf(call.outcome) }
            var disposition by remember { mutableStateOf(call.disposition ?: "") }
            var notes by remember { mutableStateOf(call.notes ?: "") }
            val bookedAt = parseIsoMillis(call.nextFollowUpAt)
            var followUpEnabled by remember { mutableStateOf(bookedAt != null) }
            var followUpDate by remember {
                mutableStateOf(
                    bookedAt?.let { Instant.ofEpochMilli(it).atZone(zone).toLocalDate() }
                        ?: LocalDate.now(zone).plusDays(1),
                )
            }
            var followUpTime by remember {
                mutableStateOf(
                    bookedAt?.let { Instant.ofEpochMilli(it).atZone(zone).toLocalTime() }
                        ?: LocalTime.of(10, 0),
                )
            }
            val context = LocalContext.current
            val dateFormatter = remember { DateTimeFormatter.ofPattern("d MMM yyyy") }
            val timeFormatter = remember { DateTimeFormatter.ofPattern("h:mm a") }

            Text("OUTCOME", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(6.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                OUTCOMES.forEach { key ->
                    FilterChip(
                        selected = outcome == key,
                        onClick = { outcome = key },
                        label = { Text(OUTCOME_LABELS[key] ?: key) },
                    )
                }
            }
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = disposition,
                onValueChange = { disposition = it.take(80) },
                label = { Text("Disposition (optional)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = notes,
                onValueChange = { notes = it.take(2000) },
                label = { Text("Notes") },
                modifier = Modifier.fillMaxWidth().height(110.dp),
            )
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Switch(checked = followUpEnabled, onCheckedChange = { followUpEnabled = it })
                Spacer(Modifier.width(10.dp))
                Column {
                    Text("Next follow-up", style = MaterialTheme.typography.bodyMedium)
                    Text(
                        if (followUpEnabled) "Switch off to clear the reminder." else "No follow-up booked.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (followUpEnabled) {
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            DatePickerDialog(
                                context,
                                { _, year, month, day -> followUpDate = LocalDate.of(year, month + 1, day) },
                                followUpDate.year,
                                followUpDate.monthValue - 1,
                                followUpDate.dayOfMonth,
                            ).show()
                        },
                    ) { Text(followUpDate.format(dateFormatter)) }
                    OutlinedButton(
                        onClick = {
                            TimePickerDialog(
                                context,
                                { _, hour, minute -> followUpTime = LocalTime.of(hour, minute) },
                                followUpTime.hour,
                                followUpTime.minute,
                                false,
                            ).show()
                        },
                    ) { Text(followUpTime.format(timeFormatter)) }
                }
            }
            if (error != null) {
                Spacer(Modifier.height(12.dp))
                Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
            Spacer(Modifier.height(16.dp))
            Button(
                onClick = {
                    onSave(
                        CallEditDraft(
                            outcome = outcome,
                            disposition = disposition.trim(),
                            notes = notes.trim(),
                            nextFollowUpAt = if (followUpEnabled) {
                                followUpDate.atTime(followUpTime).atZone(zone).toInstant().toString()
                            } else {
                                null
                            },
                        ),
                    )
                },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (busy) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                }
                Text(if (busy) "Saving…" else "Save changes")
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}
