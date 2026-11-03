// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class ApiException(
    message: String,
    val code: String,
    val status: Int,
    val details: Map<String, List<String>>? = null,
) : Exception(message)

@Serializable
private data class MobileRefreshBody(val refreshToken: String)

@Serializable
private data class MobileLogoutBody(val refreshToken: String)

@Serializable
private data class LoginBody(val email: String, val password: String)

/** Nulls must reach the server for nextFollowUpAt: null clears a stale follow-up. */
internal fun createCallBody(input: CreateCallRequest): String = buildJsonObject {
    put("leadId", input.leadId)
    put("direction", input.direction)
    put("source", input.source)
    put("clientCallId", input.clientCallId)
    put("startedAt", input.startedAt)
    input.endedAt?.let { put("endedAt", it) }
    put("durationSeconds", input.durationSeconds)
    put("outcome", input.outcome)
    input.disposition?.let { put("disposition", it) }
    input.notes?.let { put("notes", it) }
    put("nextFollowUpAt", input.nextFollowUpAt?.let(::JsonPrimitive) ?: JsonNull)
}.toString()

/** The edit sheet always sends every field, so a cleared note or follow-up reaches the server as blank. */
internal fun updateCallBody(input: UpdateCallRequest): String = buildJsonObject {
    put("outcome", input.outcome)
    put("disposition", input.disposition)
    put("notes", input.notes)
    put("nextFollowUpAt", input.nextFollowUpAt?.let(::JsonPrimitive) ?: JsonNull)
}.toString()

class ApiClient(
    private val baseUrl: String,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(45, TimeUnit.SECONDS)
        .build(),
) {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    @Volatile
    var accessToken: String? = null

    /** Wired to SessionManager; returns true when a fresh access token was obtained. */
    @Volatile
    var refreshHandler: (suspend () -> Boolean)? = null

    private val refreshMutex = Mutex()

    suspend fun login(email: String, password: String): MobileAuthResponse =
        request(
            method = "POST",
            path = "/auth/mobile/login",
            body = json.encodeToString(LoginBody.serializer(), LoginBody(email.trim(), password)),
            bearer = false,
            decode = { json.decodeFromString(MobileAuthResponse.serializer(), it) },
        )

    suspend fun refreshToken(refreshToken: String): MobileAuthResponse =
        request(
            method = "POST",
            path = "/auth/mobile/refresh",
            body = json.encodeToString(MobileRefreshBody.serializer(), MobileRefreshBody(refreshToken)),
            bearer = false,
            decode = { json.decodeFromString(MobileAuthResponse.serializer(), it) },
        )

    suspend fun logout(refreshToken: String?) {
        requestNoContent(
            method = "POST",
            path = "/auth/mobile/logout",
            body = refreshToken?.let { json.encodeToString(MobileLogoutBody.serializer(), MobileLogoutBody(it)) }
                ?: "{}",
            bearer = true,
        )
    }

    suspend fun myDay(): MyDayDashboard = request(
        method = "GET",
        path = "/dashboards/my-day",
        decode = { json.decodeFromString(MyDayDashboard.serializer(), it) },
    )

    suspend fun leads(
        ownerUserId: String?,
        query: String = "",
        status: String = "open",
        page: Int = 1,
        pageSize: Int = 100,
    ): LeadPage {
        val params = buildList {
            add("page" to page.toString())
            add("pageSize" to pageSize.toString())
            add("sort" to "follow_up")
            if (status.isNotBlank()) add("status" to status)
            ownerUserId?.let { add("ownerUserId" to it) }
            if (query.isNotBlank()) add("q" to query)
        }
        return request(
            method = "GET",
            path = "/leads?${encode(params)}",
            decode = { json.decodeFromString(LeadPage.serializer(), it) },
        )
    }

    suspend fun lead(leadId: String): LeadDetail = request(
        method = "GET",
        path = "/leads/$leadId",
        decode = { json.decodeFromString(LeadDetail.serializer(), it) },
    )

    suspend fun createCall(input: CreateCallRequest): CallDetail = request(
        method = "POST",
        path = "/calls",
        body = createCallBody(input),
        decode = { json.decodeFromString(CallDetail.serializer(), it) },
    )

    /** Calls logged to this agent's own leads, newest first, inside a local day. */
    suspend fun calls(from: String, to: String, pageSize: Int = 50): CallList = request(
        method = "GET",
        path = "/calls?" + encode(
            listOf(
                "from" to from,
                "to" to to,
                "sort" to "recent",
                "page" to "1",
                "pageSize" to pageSize.toString(),
            ),
        ),
        decode = { json.decodeFromString(CallList.serializer(), it) },
    )

    suspend fun updateCall(callId: String, input: UpdateCallRequest): CallDetail = request(
        method = "PATCH",
        path = "/calls/$callId",
        body = updateCallBody(input),
        decode = { json.decodeFromString(CallDetail.serializer(), it) },
    )

    suspend fun syncCallLog(entries: List<CallLogEntryRequest>): CallLogSyncResult = request(
        method = "POST",
        path = "/calls/sync",
        body = json.encodeToString(CallLogSyncRequest.serializer(), CallLogSyncRequest(entries)),
        decode = { json.decodeFromString(CallLogSyncResult.serializer(), it) },
    )

    suspend fun uploadRecording(callId: String, mimeType: String, bytes: ByteArray): CallRecordingInfo =
        request(
            method = "PUT",
            path = "/calls/$callId/recording",
            bodyBytes = bytes,
            mediaType = mimeType,
            extraHeaders = mapOf("x-recording-consent" to "confirmed"),
            decode = { json.decodeFromString(CallRecordingInfo.serializer(), it) },
        )

    suspend fun registerPushToken(token: String, deviceLabel: String): Unit = requestNoContent(
        method = "POST",
        path = "/devices/push-token",
        body = json.encodeToString(
            RegisterPushTokenRequest.serializer(),
            RegisterPushTokenRequest(token = token, deviceLabel = deviceLabel),
        ),
        bearer = true,
    )

    suspend fun removePushToken(token: String): Unit = requestNoContent(
        method = "POST",
        path = "/devices/push-token/remove",
        body = json.encodeToString(RemovePushTokenRequest.serializer(), RemovePushTokenRequest(token)),
        bearer = true,
    )

    suspend fun team(): TeamDashboard = request(
        method = "GET",
        path = "/dashboards/team",
        decode = { json.decodeFromString(TeamDashboard.serializer(), it) },
    )

    suspend fun operations(from: String, to: String): OperationsDashboard = request(
        method = "GET",
        path = "/dashboards/operations?from=$from&to=$to",
        decode = { json.decodeFromString(OperationsDashboard.serializer(), it) },
    )

    /** Open tasks by default; the API returns assignments and ones this agent created. */
    suspend fun tasks(status: String = "open", limit: Int = 100): List<TaskRow> = request(
        method = "GET",
        path = "/tasks?" + encode(
            listOf(
                "status" to status,
                "limit" to limit.toString(),
            ),
        ),
        decode = { json.decodeFromString<List<TaskRow>>(it) },
    )

    suspend fun setTaskStatus(taskId: String, status: String): TaskRow = request(
        method = "PATCH",
        path = "/tasks/$taskId",
        body = buildJsonObject { put("status", status) }.toString(),
        decode = { json.decodeFromString(TaskRow.serializer(), it) },
    )

    suspend fun createTask(title: String, dueAt: String): TaskRow = request(
        method = "POST",
        path = "/tasks",
        body = buildJsonObject {
            put("title", title)
            put("dueAt", dueAt)
            put("priority", "normal")
        }.toString(),
        decode = { json.decodeFromString(TaskRow.serializer(), it) },
    )

    private suspend fun <T> request(
        method: String,
        path: String,
        body: String? = null,
        bodyBytes: ByteArray? = null,
        mediaType: String = "application/json; charset=utf-8",
        extraHeaders: Map<String, String> = emptyMap(),
        bearer: Boolean = true,
        decode: (String) -> T,
    ): T {
        val token = if (bearer) accessToken else null
        var result = execute(method, path, body, bodyBytes, mediaType, extraHeaders, token)
        if (result.first == 401 && bearer && accessToken != null) {
            val refreshed = refreshMutex.withLock { refreshHandler?.invoke() ?: false }
            if (refreshed) {
                val retryToken = accessToken
                result = execute(method, path, body, bodyBytes, mediaType, extraHeaders, retryToken)
            }
        }
        val code = result.first
        val payload = result.second
        if (code in 200..299) {
            if (payload.isNullOrBlank()) {
                throw ApiException("The server returned an empty response.", "EMPTY", code)
            }
            return decode(payload)
        }
        throw toApiException(code, payload)
    }

    private suspend fun requestNoContent(
        method: String,
        path: String,
        body: String? = null,
        bearer: Boolean = true,
    ) {
        val token = if (bearer) accessToken else null
        var result = execute(method, path, body, null, "application/json; charset=utf-8", emptyMap(), token)
        if (result.first == 401 && bearer && accessToken != null) {
            val refreshed = refreshMutex.withLock { refreshHandler?.invoke() ?: false }
            if (refreshed) {
                result = execute(method, path, body, null, "application/json; charset=utf-8", emptyMap(), accessToken)
            }
        }
        if (result.first !in 200..299) throw toApiException(result.first, result.second)
    }

    private suspend fun execute(
        method: String,
        path: String,
        body: String?,
        bodyBytes: ByteArray?,
        mediaType: String,
        extraHeaders: Map<String, String>,
        token: String?,
    ): Pair<Int, String?> = withContext(Dispatchers.IO) {
        val requestBody = when {
            bodyBytes != null -> bodyBytes.toRequestBody(mediaType.toMediaType())
            body != null -> body.toRequestBody(jsonMedia)
            method == "POST" || method == "PUT" || method == "PATCH" -> ByteArray(0).toRequestBody(jsonMedia)
            else -> null
        }
        val builder = Request.Builder()
            .url("${baseUrl.trimEnd('/')}$path")
            .method(method, requestBody)
            .header("Accept", "application/json")
        if (token != null) builder.header("Authorization", "Bearer $token")
        extraHeaders.forEach { (key, value) -> builder.header(key, value) }

        try {
            client.newCall(builder.build()).execute().use { response ->
                response.code to response.body?.string()
            }
        } catch (error: IOException) {
            throw error
        }
    }

    private fun toApiException(code: Int, payload: String?): ApiException {
        val envelope = payload?.let {
            runCatching { json.decodeFromString(ApiErrorEnvelope.serializer(), it) }.getOrNull()
        }
        val message = envelope?.error?.message?.takeIf { it.isNotBlank() } ?: when {
            code == 401 -> "Your session has ended. Sign in again."
            code == 403 -> "You do not have access to that area."
            code == 429 -> "Too many attempts. Try again in a moment."
            code >= 500 -> "The server had a problem. Try again."
            else -> "Something went wrong. Try again."
        }
        return ApiException(message, envelope?.error?.code ?: "INTERNAL", code, envelope?.error?.details)
    }

    private fun encode(params: List<Pair<String, String>>): String =
        params.joinToString("&") { (key, value) ->
            "${URLEncoder.encode(key, "UTF-8")}=${URLEncoder.encode(value, "UTF-8")}"
        }
}
