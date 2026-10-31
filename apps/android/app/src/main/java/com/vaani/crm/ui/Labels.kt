// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

val OUTCOMES = listOf(
    "connected",
    "interested",
    "callback",
    "not_interested",
    "no_answer",
    "not_reachable",
    "wrong_number",
)

val OUTCOME_LABELS = mapOf(
    "connected" to "Connected",
    "interested" to "Interested",
    "callback" to "Callback promised",
    "not_interested" to "Not interested",
    "no_answer" to "No answer",
    "not_reachable" to "Not reachable",
    "wrong_number" to "Wrong number",
)

val PRIORITY_LABELS = mapOf(
    "low" to "Low",
    "normal" to "Normal",
    "high" to "High",
)

val BUCKET_LABELS = mapOf(
    "overdue" to "Overdue",
    "due_today" to "Due today",
    "upcoming" to "Upcoming",
)

val ROLE_LABELS = mapOf(
    "owner" to "Owner",
    "admin" to "Admin",
    "manager" to "Manager",
    "team_lead" to "Team Lead",
    "agent" to "Sales Agent",
    "qa_reviewer" to "QA Reviewer",
)

val SOURCE_LABELS = mapOf(
    "website_form" to "Website form",
    "csv_import" to "CSV import",
    "meta_lead_ads" to "Meta lead ads",
    "google_lead_forms" to "Google lead forms",
    "indiamart" to "IndiaMART",
    "justdial" to "JustDial",
    "manual" to "Added by hand",
    "api" to "API / webhook",
)

fun outcomeLabel(key: String?): String = key?.let { OUTCOME_LABELS[it] } ?: "—"

fun roleLabel(key: String?): String = key?.let { ROLE_LABELS[it] } ?: "Member"

fun sourceLabel(key: String?): String = key?.let { SOURCE_LABELS[it] } ?: "—"

fun callsLabel(count: Int): String = if (count == 1) "1 call" else "$count calls"

// DecimalFormat only supports one grouping size, so lakh/crore grouping is applied by hand:
// the last three digits stay together and everything above is grouped in pairs.
fun formatRupees(paise: Long): String {
    val rupees = paise / 100
    val digits = rupees.toString().removePrefix("-")
    val tail = digits.takeLast(3)
    val head = digits.dropLast(3)
    val groupedHead = head.reversed().chunked(2).joinToString(",").reversed()
    val sign = if (rupees < 0) "-" else ""
    return "₹" + sign + if (groupedHead.isEmpty()) tail else "$groupedHead,$tail"
}
