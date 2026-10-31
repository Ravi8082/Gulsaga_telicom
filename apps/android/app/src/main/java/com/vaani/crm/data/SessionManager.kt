// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException

sealed interface SessionState {
    data object Loading : SessionState
    data object SignedOut : SessionState
    data class SignedIn(val me: MeResponse) : SessionState
}

/**
 * Owns the bearer session. The refresh token expires after the configured number of
 * days; once it is gone the agent signs in again. Access tokens are renewed silently.
 */
class SessionManager(
    private val store: SessionStore,
    private val api: ApiClient,
) {
    private val _state = MutableStateFlow<SessionState>(SessionState.Loading)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    private val refreshMutex = Mutex()

    init {
        api.refreshHandler = { refreshTokens() }
    }

    suspend fun restore() {
        val stored = store.read()
        if (stored == null || !stored.refreshIsCurrent()) {
            clearLocal()
            return
        }
        api.accessToken = stored.accessToken
        _state.value = SessionState.SignedIn(stored.me)
        if (stored.accessExpiresAtMillis < System.currentTimeMillis() + 60_000) {
            refreshTokens()
        }
    }

    suspend fun login(email: String, password: String) {
        val session = api.login(email, password)
        apply(session)
    }

    suspend fun logout() {
        val stored = store.read()
        // A shared handset must not keep delivering this agent's follow-up reminders to the
        // next person who signs in, so the token row goes with the session. Offline, both
        // calls fail and the local session is still cleared.
        store.pushToken()?.let { token ->
            runCatching { api.removePushToken(token) }
        }
        stored?.refreshToken?.let { refreshToken ->
            runCatching { api.logout(refreshToken) }
        }
        clearLocal()
    }

    /** Called by ApiClient on a 401. Returns false when the session cannot be renewed. */
    suspend fun refreshTokens(): Boolean = refreshMutex.withLock {
        val stored = store.read()
        if (stored == null || !stored.refreshIsCurrent()) {
            clearLocal()
            return@withLock false
        }
        try {
            val session = api.refreshToken(stored.refreshToken)
            apply(session)
            true
        } catch (error: ApiException) {
            if (error.status in 400..499 && error.status != 429) clearLocal()
            false
        } catch (_: IOException) {
            // Offline: keep the cached session so the app opens; requests fail with a network error.
            false
        }
    }

    fun me(): MeResponse? = (state.value as? SessionState.SignedIn)?.me

    fun permissions(): Set<String> = me()?.permissions?.toSet() ?: emptySet()

    fun has(permission: String): Boolean = permissions().contains(permission)

    private fun apply(session: MobileAuthResponse) {
        store.save(session)
        api.accessToken = session.accessToken
        _state.value = SessionState.SignedIn(session.me)
    }

    private fun clearLocal() {
        store.clear()
        api.accessToken = null
        _state.value = SessionState.SignedOut
    }
}
