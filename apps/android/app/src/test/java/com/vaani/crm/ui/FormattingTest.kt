// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class FormattingTest {

    @Test
    fun `rupees use indian lakh grouping`() {
        assertEquals("₹1,25,45,000", formatRupees(1_254_500_000))
        assertEquals("₹72,00,000", formatRupees(720_000_000))
        assertEquals("₹50,000", formatRupees(5_000_000))
        assertEquals("₹1", formatRupees(100))
    }

    @Test
    fun `call counts read naturally`() {
        assertEquals("0 calls", callsLabel(0))
        assertEquals("1 call", callsLabel(1))
        assertEquals("12 calls", callsLabel(12))
    }
}
