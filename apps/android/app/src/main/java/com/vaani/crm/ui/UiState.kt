// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

import com.vaani.crm.data.ApiException
import java.io.IOException

sealed interface Loadable<out T> {
    data object Loading : Loadable<Nothing>
    data class Ready<T>(val value: T) : Loadable<T>
    data class Failed(val message: String) : Loadable<Nothing>
}

fun Throwable.describe(): String = when (this) {
    is ApiException -> message ?: "The server could not complete that request."
    is IOException -> "No connection. Check your network and try again."
    else -> "Something went wrong. Try again."
}
