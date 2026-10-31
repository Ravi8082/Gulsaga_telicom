// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import java.io.IOException

sealed interface WrapUpResult {
    data class Saved(val call: CallDetail) : WrapUpResult
    data object Queued : WrapUpResult
}

data class FlushSummary(val sent: Int, val discarded: Int, val remaining: Int)

class WrapUpSender(
    private val api: ApiClient,
    private val store: PendingWrapUpStore,
) {
    suspend fun submit(input: PendingWrapUp): WrapUpResult {
        return try {
            WrapUpResult.Saved(api.createCall(input.toRequest()))
        } catch (_: IOException) {
            store.add(input)
            WrapUpResult.Queued
        } catch (error: ApiException) {
            if (error.status >= 500 || error.status == 429) {
                store.add(input)
                WrapUpResult.Queued
            } else {
                throw error
            }
        }
    }

    suspend fun flush(): FlushSummary {
        var sent = 0
        var discarded = 0
        for (item in store.all()) {
            try {
                api.createCall(item.toRequest())
                store.remove(item.clientCallId)
                sent += 1
            } catch (_: IOException) {
                break
            } catch (error: ApiException) {
                if (error.status >= 500 || error.status == 429) break
                // A rejected payload will never succeed; drop it instead of retrying forever.
                store.remove(item.clientCallId)
                discarded += 1
            }
        }
        return FlushSummary(sent = sent, discarded = discarded, remaining = store.count())
    }
}
