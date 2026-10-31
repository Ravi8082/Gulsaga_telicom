// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

import android.net.Uri
import com.vaani.crm.data.ApiException
import com.vaani.crm.data.AppContainer
import com.vaani.crm.data.CallDetail
import com.vaani.crm.data.PendingWrapUp
import com.vaani.crm.data.RecordingException
import com.vaani.crm.data.WrapUpResult
import com.vaani.crm.data.isoFromMillis
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.io.IOException

data class WrapUpTarget(
    val leadId: String,
    val leadName: String,
    val startedAtMillis: Long,
    val initialDurationSeconds: Int,
)

data class WrapUpState(
    val target: WrapUpTarget? = null,
    val busy: Boolean = false,
    val error: String? = null,
    val savedCall: CallDetail? = null,
    val queued: Boolean = false,
    val recording: RecordingUiState = RecordingUiState.Idle,
)

/** Shared by My Day and lead detail so a call can only be wrapped up once from either screen. */
class WrapUpController(private val container: AppContainer) {

    private val _state = MutableStateFlow(WrapUpState())
    val state: StateFlow<WrapUpState> = _state.asStateFlow()

    fun open(target: WrapUpTarget) {
        _state.value = WrapUpState(target = target)
    }

    fun dismiss() {
        _state.value = WrapUpState()
    }

    suspend fun submit(draft: WrapUpDraft) {
        val target = _state.value.target ?: return
        _state.update { it.copy(busy = true, error = null) }
        val endedAtMillis = System.currentTimeMillis()
        val pending = PendingWrapUp(
            clientCallId = PendingWrapUp.newId(),
            leadId = target.leadId,
            startedAt = isoFromMillis(target.startedAtMillis),
            endedAt = isoFromMillis(endedAtMillis),
            durationSeconds = draft.durationSeconds,
            outcome = draft.outcome,
            disposition = draft.disposition,
            notes = draft.notes,
            nextFollowUpAt = draft.nextFollowUpAt,
        )
        try {
            when (val result = container.wrapUpSender.submit(pending)) {
                is WrapUpResult.Saved -> {
                    container.activeCalls.clear()
                    _state.update { it.copy(busy = false, savedCall = result.call) }
                }
                WrapUpResult.Queued -> {
                    container.activeCalls.clear()
                    _state.update { it.copy(busy = false, queued = true) }
                }
            }
        } catch (error: ApiException) {
            _state.update {
                it.copy(busy = false, error = error.message ?: "The server rejected this wrap-up.")
            }
        } catch (_: IOException) {
            _state.update {
                it.copy(busy = false, error = "No connection. Try again in a moment.")
            }
        }
    }

    suspend fun attach(uri: Uri) {
        val call = _state.value.savedCall ?: return
        _state.update { it.copy(recording = RecordingUiState.Uploading) }
        try {
            val size = container.recordings.upload(call.id, uri)
            _state.update { it.copy(recording = RecordingUiState.Uploaded(size)) }
        } catch (error: RecordingException) {
            _state.update { it.copy(recording = RecordingUiState.Failed(error.message ?: "Upload failed.")) }
        } catch (error: ApiException) {
            _state.update {
                it.copy(recording = RecordingUiState.Failed(error.message ?: "The recording was not accepted."))
            }
        } catch (_: IOException) {
            _state.update {
                it.copy(recording = RecordingUiState.Failed("No connection. Try attaching again."))
            }
        }
    }
}
