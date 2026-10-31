// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

class RecordingException(message: String) : Exception(message)

/**
 * Uploads a recording the agent chose from local storage. The app never records calls
 * itself; Android does not let third-party apps capture cellular audio. Consent is
 * confirmed in the UI before this is called and is repeated in the request header.
 */
class RecordingUploader(
    private val context: Context,
    private val api: ApiClient,
) {
    suspend fun upload(callId: String, uri: Uri): Long = withContext(Dispatchers.IO) {
        val mimeType = (context.contentResolver.getType(uri) ?: "").lowercase()
        if (!mimeType.startsWith("audio/")) {
            throw RecordingException("Choose an audio file (MP3, M4A, WAV or similar).")
        }
        val stream = context.contentResolver.openInputStream(uri)
            ?: throw RecordingException("That file could not be opened.")
        val bytes = stream.use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(64 * 1024)
            var total = 0
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                if (total > MAX_BYTES) throw RecordingException("The recording must be 25 MB or smaller.")
                output.write(buffer, 0, read)
            }
            output.toByteArray()
        }
        if (bytes.isEmpty()) throw RecordingException("That file is empty.")
        api.uploadRecording(callId, mimeType, bytes)
        bytes.size.toLong()
    }

    private companion object {
        const val MAX_BYTES = 25 * 1024 * 1024
    }
}
