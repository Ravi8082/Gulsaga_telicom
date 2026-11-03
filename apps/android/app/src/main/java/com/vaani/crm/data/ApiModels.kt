// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.data

import kotlinx.serialization.Serializable

@Serializable
data class SessionUser(
    val id: String,
    val email: String,
    val fullName: String,
    val emailVerified: Boolean = false,
    val locale: String = "en",
    val timezone: String = "Asia/Kolkata",
    val avatarInitials: String = "",
)

@Serializable
data class OrganizationSummary(
    val id: String,
    val name: String,
    val slug: String,
    val roleKey: String,
    val businessType: String = "",
    val teamSize: String = "",
    val onboardingCompletedSteps: List<String> = emptyList(),
    val onboardingSkippedSteps: List<String> = emptyList(),
    val setupComplete: Boolean = false,
)

@Serializable
data class MeResponse(
    val user: SessionUser,
    val organizations: List<OrganizationSummary> = emptyList(),
    val activeOrganization: OrganizationSummary? = null,
    val permissions: List<String> = emptyList(),
    val onboardingStep: String? = null,
)

@Serializable
data class MobileAuthResponse(
    val accessToken: String,
    val refreshToken: String,
    val expiresIn: Long,
    val refreshExpiresAt: String,
    val me: MeResponse,
)

@Serializable
data class ApiErrorEnvelope(val error: ApiErrorBody = ApiErrorBody())

@Serializable
data class ApiErrorBody(
    val code: String = "INTERNAL",
    val message: String = "Something went wrong.",
    val details: Map<String, List<String>>? = null,
)

@Serializable
data class FollowUpCounts(
    val dueToday: Int = 0,
    val overdue: Int = 0,
    val upcoming: Int = 0,
)

@Serializable
data class CallTotals(
    val calls: Int = 0,
    val connected: Int = 0,
    val connectRate: Double = 0.0,
    val talkTimeSeconds: Long = 0,
)

@Serializable
data class MyDayQueueItem(
    val leadId: String,
    val name: String,
    val phoneE164: String,
    val stageName: String,
    val priority: String,
    val nextFollowUpAt: String,
    val bucket: String,
    val daysOverdue: Int = 0,
    val lastOutcome: String? = null,
)

@Serializable
data class MyDayDashboard(
    val date: String,
    val timezone: String,
    val queue: List<MyDayQueueItem> = emptyList(),
    val followUps: FollowUpCounts = FollowUpCounts(),
    val today: CallTotals = CallTotals(),
    val lastCallSyncAt: String? = null,
)

@Serializable
data class LeadRow(
    val id: String,
    val name: String,
    val phone: String = "",
    val phoneE164: String,
    val email: String? = null,
    val company: String? = null,
    val city: String? = null,
    val source: String = "",
    val sourceDetail: String? = null,
    val stageId: String = "",
    val stageName: String = "",
    val stageCategory: String = "",
    val status: String = "open",
    val priority: String = "normal",
    val ownerUserId: String? = null,
    val ownerName: String? = null,
    val teamId: String? = null,
    val teamName: String? = null,
    val valuePaise: Long? = null,
    val nextFollowUpAt: String? = null,
    val lastActivityAt: String? = null,
    val lastOutcome: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class LeadActivityRow(
    val id: String,
    val kind: String,
    val outcome: String? = null,
    val summary: String,
    val actorUserId: String? = null,
    val actorName: String? = null,
    val nextFollowUpAt: String? = null,
    val occurredAt: String,
)

@Serializable
data class LeadDetail(
    val id: String,
    val name: String,
    val phone: String = "",
    val phoneE164: String,
    val email: String? = null,
    val company: String? = null,
    val city: String? = null,
    val stageName: String = "",
    val status: String = "open",
    val priority: String = "normal",
    val valuePaise: Long? = null,
    val nextFollowUpAt: String? = null,
    val lastOutcome: String? = null,
    val notes: String? = null,
    val createdByName: String? = null,
    val activities: List<LeadActivityRow> = emptyList(),
)

@Serializable
data class LeadPage(
    val items: List<LeadRow> = emptyList(),
    val total: Int = 0,
    val page: Int = 1,
    val pageSize: Int = 25,
)

@Serializable
data class CreateCallRequest(
    val leadId: String,
    val direction: String = "outbound",
    val source: String = "android_manual",
    val clientCallId: String,
    val startedAt: String,
    val endedAt: String? = null,
    val durationSeconds: Int = 0,
    val outcome: String,
    val disposition: String? = null,
    val notes: String? = null,
    val nextFollowUpAt: String? = null,
)

@Serializable
data class CallRecordingInfo(
    val id: String,
    val mimeType: String,
    val sizeBytes: Long,
    val consentConfirmedAt: String,
    val createdAt: String,
)

@Serializable
data class CallDetail(
    val id: String,
    val leadId: String,
    val leadName: String,
    val leadPhoneE164: String,
    val outcome: String,
    val disposition: String? = null,
    val notes: String? = null,
    val startedAt: String,
    val durationSeconds: Int = 0,
    val recordingStatus: String = "none",
    val nextFollowUpAt: String? = null,
    val recording: CallRecordingInfo? = null,
)

@Serializable
data class CallList(
    val items: List<CallDetail> = emptyList(),
    val total: Int = 0,
)

/** A partial edit of a logged wrap-up. Blank strings clear, absent fields are left alone. */
@Serializable
data class UpdateCallRequest(
    val outcome: String,
    val disposition: String,
    val notes: String,
    val nextFollowUpAt: String? = null,
)

@Serializable
data class CallLogEntryRequest(
    val clientCallId: String,
    val phone: String,
    val direction: String,
    val startedAt: String,
    val durationSeconds: Int,
    val outcome: String,
)

@Serializable
data class CallLogSyncRequest(val entries: List<CallLogEntryRequest>)

@Serializable
data class CallLogSyncItem(
    val index: Int,
    val status: String,
    val callId: String? = null,
    val leadId: String? = null,
)

@Serializable
data class CallLogSyncResult(
    val received: Int = 0,
    val matched: Int = 0,
    val discarded: Int = 0,
    val duplicates: Int = 0,
    val invalid: Int = 0,
    val failed: Int = 0,
    val items: List<CallLogSyncItem> = emptyList(),
)

@Serializable
data class TeamMemberMetrics(
    val userId: String,
    val name: String,
    val roleKey: String? = null,
    val openLeads: Int = 0,
    val overdueFollowUps: Int = 0,
    val dueTodayFollowUps: Int = 0,
    val calls: Int = 0,
    val connected: Int = 0,
    val connectRate: Double = 0.0,
    val talkTimeSeconds: Long = 0,
)

@Serializable
data class LeadDistribution(
    val unassignedOpen: Int = 0,
    val lightestOpen: Int = 0,
    val heaviestOpen: Int = 0,
    val spread: Int = 0,
)

@Serializable
data class TeamTotals(
    val calls: Int = 0,
    val connected: Int = 0,
    val connectRate: Double = 0.0,
    val talkTimeSeconds: Long = 0,
    val overdueFollowUps: Int = 0,
    val unassignedOpen: Int = 0,
)

@Serializable
data class TeamDashboard(
    val date: String,
    val timezone: String,
    val members: List<TeamMemberMetrics> = emptyList(),
    val totals: TeamTotals = TeamTotals(),
    val distribution: LeadDistribution = LeadDistribution(),
)

@Serializable
data class OperationsFunnelRow(
    val stageId: String,
    val stageName: String,
    val category: String = "",
    val count: Int = 0,
    val valuePaise: Long = 0,
)

@Serializable
data class OperationsSourceRow(
    val source: String,
    val leads: Int = 0,
    val won: Int = 0,
    val conversionRate: Double = 0.0,
)

@Serializable
data class OperationsKpis(
    val calls: Int = 0,
    val connected: Int = 0,
    val connectRate: Double = 0.0,
    val talkTimeSeconds: Long = 0,
    val leadsCreated: Int = 0,
    val wonLeads: Int = 0,
    val conversionRate: Double = 0.0,
    val avgTalkSeconds: Long = 0,
    val overdueFollowUps: Int = 0,
)

@Serializable
data class OperationsDashboard(
    val from: String,
    val to: String,
    val timezone: String,
    val kpis: OperationsKpis = OperationsKpis(),
    val funnel: List<OperationsFunnelRow> = emptyList(),
    val sources: List<OperationsSourceRow> = emptyList(),
    val agents: List<TeamMemberMetrics> = emptyList(),
)

@Serializable
data class RegisterPushTokenRequest(
    val token: String,
    val platform: String = "android",
    val deviceLabel: String? = null,
)

@Serializable
data class RemovePushTokenRequest(val token: String)

@Serializable
data class TaskRow(
    val id: String,
    val leadId: String? = null,
    val leadName: String? = null,
    val title: String,
    val notes: String? = null,
    val dueAt: String,
    val priority: String = "normal",
    val status: String = "open",
    val assignedUserId: String = "",
    val assignedUserName: String? = null,
    val createdByName: String? = null,
    val completedAt: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
)
