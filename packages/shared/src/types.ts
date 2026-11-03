// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type {
  ActivityKind,
  ApiKeyScope,
  CallDirection,
  CallRecordingStatus,
  CallSentiment,
  CallSource,
  CampaignAssignmentMode,
  CampaignStatus,
  ErasureRequestStatus,
  FollowUpChannel,
  IncentiveMetric,
  LeadOutcome,
  LeadPriority,
  LeadSourceKey,
  LeadStatus,
  Locale,
  QaChecklistKey,
  StageCategory,
  TaskStatus,
  WebhookOutboxStatus,
} from './constants';
import type { Permission, SystemRole } from './permissions';
import type { WebhookEventType } from './schemas';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  locale: Locale;
  timezone: string;
  avatarInitials: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  roleKey: SystemRole;
  businessType: string;
  teamSize: string;
  onboardingCompletedSteps: string[];
  onboardingSkippedSteps: string[];
  setupComplete: boolean;
}

export interface MeResponse {
  user: SessionUser;
  organizations: OrganizationSummary[];
  activeOrganization: OrganizationSummary | null;
  permissions: Permission[];
  onboardingStep: string | null;
}

export interface AuthResponse extends MeResponse {
  csrfToken: string;
}

/** Token payload returned to the Android app. No cookies, no CSRF token. */
export interface MobileAuthResponse {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  refreshExpiresAt: string;
  me: MeResponse;
}

export interface MemberRow {
  memberId: string;
  userId: string;
  fullName: string;
  email: string;
  roleKey: SystemRole;
  teamName: string | null;
  status: 'active' | 'suspended' | 'invited';
  joinedAt: string | null;
}

export interface InvitationRow {
  id: string;
  email: string;
  roleKey: SystemRole;
  invitedByName: string;
  createdAt: string;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  inviteUrl?: string;
}

export interface AuditLogRow {
  id: string;
  action: string;
  actorName: string | null;
  actorEmail: string | null;
  entityType: string;
  entityId: string | null;
  summary: string;
  createdAt: string;
}

export interface OrganizationDetail {
  id: string;
  name: string;
  slug: string;
  businessType: string;
  teamSize: string;
  timezone: string;
  workingHours: { days: number[]; start: string; end: string } | null;
  onboarding: {
    completed: string[];
    skipped: string[];
    pipelineStages: string[];
    leadSource: string | null;
    notifications: {
      notifyTaskReminders: boolean;
      notifyCustomerReplies: boolean;
      notifyDailyDigest: boolean;
      quietHoursEnabled: boolean;
    } | null;
    emailProvider: string | null;
    setupComplete: boolean;
  };
  createdAt: string;
}

export interface PlanSummary {
  key: string;
  name: string;
  status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'none';
  trialEndsAt: string | null;
  seats: number;
  aiMinutesIncluded: number;
}

export interface RetentionPolicyRow {
  recordingDays: number;
  transcriptDays: number;
  messageDays: number;
  leadDays: number | null;
  updatedAt: string;
}

export interface RoleOption {
  id: string;
  key: string;
  name: string;
  isSystem: boolean;
  permissionCount: number;
}

export interface InvitationPreview {
  organizationName: string;
  organizationSlug: string;
  roleKey: SystemRole;
  roleName: string;
  email: string;
  inviterName: string;
  expiresAt: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ------------------------------------------------------------------- Phase 2
export interface PipelineStageRow {
  id: string;
  key: string;
  name: string;
  position: number;
  category: StageCategory;
}

export interface PipelineSummary {
  id: string;
  name: string;
  isDefault: boolean;
  stages: PipelineStageRow[];
}

export interface LeadRow {
  id: string;
  name: string;
  phone: string;
  phoneE164: string;
  email: string | null;
  company: string | null;
  city: string | null;
  source: LeadSourceKey;
  sourceDetail: string | null;
  stageId: string;
  stageName: string;
  stageCategory: StageCategory;
  status: LeadStatus;
  priority: LeadPriority;
  ownerUserId: string | null;
  ownerName: string | null;
  teamId: string | null;
  teamName: string | null;
  valuePaise: number | null;
  nextFollowUpAt: string | null;
  lastActivityAt: string | null;
  lastOutcome: LeadOutcome | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadActivityRow {
  id: string;
  kind: ActivityKind;
  outcome: LeadOutcome | null;
  summary: string;
  actorUserId: string | null;
  actorName: string | null;
  nextFollowUpAt: string | null;
  occurredAt: string;
}

export interface LeadDetail extends LeadRow {
  notes: string | null;
  createdByName: string | null;
  activities: LeadActivityRow[];
}

export interface TaskRow {
  id: string;
  leadId: string | null;
  leadName: string | null;
  title: string;
  notes: string | null;
  dueAt: string;
  priority: LeadPriority;
  status: TaskStatus;
  assignedUserId: string;
  assignedUserName: string | null;
  createdByName: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadBoardColumn {
  stage: PipelineStageRow;
  total: number;
  valuePaise: number;
  leads: LeadRow[];
}

export interface LeadBoard {
  stages: LeadBoardColumn[];
  unscheduled: number;
}

export interface LeadCounts {
  open: number;
  won: number;
  lost: number;
  dueToday: number;
  overdue: number;
  unassigned: number;
}

export interface ImportIssue {
  row: number;
  message: string;
}

export interface ImportPreviewResult {
  totalRows: number;
  importable: number;
  duplicatePhones: number;
  invalid: number;
  issues: ImportIssue[];
  importId: string | null;
  sample: Array<{ name: string; phone: string; city: string | null }>;
}

export interface ImportResult {
  importId: string;
  imported: number;
  skipped: number;
  failed: number;
  issues: ImportIssue[];
}

export interface WebhookEndpointRow {
  id: string;
  url: string;
  eventTypes: WebhookEventType[];
  isActive: boolean;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  failureCount: number;
  createdAt: string;
}

// ------------------------------------------------------------------- Phase 3
export interface CallRecordingInfo {
  id: string;
  mimeType: string;
  sizeBytes: number;
  consentConfirmedAt: string;
  createdAt: string;
}

export interface CallRow {
  id: string;
  leadId: string;
  leadName: string;
  leadPhoneE164: string;
  agentUserId: string;
  agentName: string;
  direction: CallDirection;
  source: CallSource;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  outcome: LeadOutcome;
  disposition: string | null;
  notes: string | null;
  recordingStatus: CallRecordingStatus;
  nextFollowUpAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CallDetail extends CallRow {
  recording: CallRecordingInfo | null;
}

export interface CallLogSyncItem {
  index: number;
  status: 'created' | 'duplicate' | 'discarded' | 'invalid' | 'failed';
  callId?: string;
  leadId?: string;
  /** Set for `invalid`: the entry was never eligible to be matched. */
  reason?: 'time_future' | 'time_too_old';
}

export interface CallLogSyncResult {
  received: number;
  /** Entries stored as new call records because the number is one of this caller's own leads. */
  matched: number;
  /** Personal numbers with no matching lead. Never stored, only counted. */
  discarded: number;
  /** Numbers already synced earlier, recognised by their device call id. */
  duplicates: number;
  /**
   * Entries that parsed but sat outside the sync window — a start time in the
   * future, or older than the allowed age. Counted so that
   * `matched + discarded + duplicates + invalid + failed = received` always holds;
   * the five buckets are disjoint.
   */
  invalid: number;
  failed: number;
  items: CallLogSyncItem[];
}

export interface CallTotals {
  calls: number;
  connected: number;
  /** 0–1, rounded to three decimals. */
  connectRate: number;
  talkTimeSeconds: number;
}

export interface MyDayQueueItem {
  leadId: string;
  name: string;
  phoneE164: string;
  stageName: string;
  priority: LeadPriority;
  nextFollowUpAt: string;
  bucket: 'overdue' | 'due_today' | 'upcoming';
  daysOverdue: number;
  lastOutcome: LeadOutcome | null;
}

export interface MyDayTaskItem {
  id: string;
  leadId: string | null;
  leadName: string | null;
  title: string;
  dueAt: string;
  priority: LeadPriority;
  bucket: 'overdue' | 'due_today' | 'upcoming';
  daysOverdue: number;
}

export interface MyDayDashboard {
  date: string;
  timezone: string;
  queue: MyDayQueueItem[];
  followUps: { dueToday: number; overdue: number; upcoming: number };
  /** Open tasks assigned to this agent; only the first 50 come back. */
  tasks: MyDayTaskItem[];
  taskCounts: { dueToday: number; overdue: number; upcoming: number };
  today: CallTotals;
  /** Latest device sync for this agent, or null if they have never synced. */
  lastCallSyncAt: string | null;
}

export interface TeamMemberMetrics {
  userId: string;
  name: string;
  roleKey: SystemRole | null;
  openLeads: number;
  overdueFollowUps: number;
  dueTodayFollowUps: number;
  calls: number;
  connected: number;
  connectRate: number;
  talkTimeSeconds: number;
}

export interface TeamDashboard {
  date: string;
  timezone: string;
  members: TeamMemberMetrics[];
  totals: CallTotals & { overdueFollowUps: number; unassignedOpen: number };
  distribution: {
    unassignedOpen: number;
    lightestOpen: number;
    heaviestOpen: number;
    /** heaviestOpen − lightestOpen; zero means an even split. */
    spread: number;
  };
}

export interface OperationsFunnelRow {
  stageId: string;
  stageName: string;
  category: StageCategory;
  count: number;
  valuePaise: number;
  /** Share of all non-archived leads currently in this stage, 0–1. */
  share: number;
}

export interface OperationsDailyPoint {
  /** YYYY-MM-DD in the workspace timezone. */
  date: string;
  leadsCreated: number;
  calls: number;
  connected: number;
  wonLeads: number;
}

export interface OperationsSourceRow {
  source: LeadSourceKey;
  leads: number;
  won: number;
  /** won ÷ leads for this source in the range, 0–1. */
  conversionRate: number;
}

export interface OperationsDashboard {
  from: string;
  to: string;
  timezone: string;
  kpis: CallTotals & {
    leadsCreated: number;
    wonLeads: number;
    conversionRate: number;
    avgTalkSeconds: number;
    overdueFollowUps: number;
  };
  funnel: OperationsFunnelRow[];
  sources: OperationsSourceRow[];
  /** One entry per day in the range, oldest first, zero-filled. */
  daily: OperationsDailyPoint[];
  agents: TeamMemberMetrics[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
    requestId?: string;
  };
}

// ------------------------------------------------------------------- Phase 4D
export interface FollowUpMessageRow {
  id: string;
  leadId: string;
  leadName: string;
  channel: FollowUpChannel;
  status: 'sent' | 'failed';
  recipient: string;
  subject: string | null;
  body: string;
  provider: string;
  errorCode: string | null;
  sentAt: string | null;
  createdAt: string;
  sentByName: string | null;
}

export interface CampaignAgentRow {
  userId: string;
  fullName: string;
}

export interface CampaignMetrics {
  assigned: number;
  /** Leads with at least one call placed after the campaign assigned them. */
  called: number;
  connected: number;
  /** assigned − called. */
  remaining: number;
}

export interface CampaignRow {
  id: string;
  name: string;
  status: CampaignStatus;
  assignmentMode: CampaignAssignmentMode;
  stageId: string | null;
  stageName: string | null;
  source: LeadSourceKey | null;
  priority: LeadPriority | null;
  maxLeads: number;
  agents: CampaignAgentRow[];
  metrics: CampaignMetrics;
  createdByName: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface CampaignLeadRow {
  leadId: string;
  name: string;
  phoneE164: string;
  stageName: string;
  assignedUserId: string | null;
  assignedUserName: string | null;
  assignedAt: string;
  lastCallOutcome: LeadOutcome | null;
  lastCallAt: string | null;
}

export interface CampaignDetail extends CampaignRow {
  leads: CampaignLeadRow[];
}

// ------------------------------------------------------------------- Phase 4B
export interface CallTranscriptRow {
  callId: string;
  provider: string;
  language: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface CallInsightRow {
  callId: string;
  provider: string;
  model: string;
  summary: string;
  suggestedDisposition: string | null;
  sentiment: CallSentiment;
  score: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface QaChecklistResult {
  key: QaChecklistKey;
  met: boolean;
}

export interface QaReviewRow {
  callId: string;
  reviewerUserId: string;
  reviewerName: string;
  score: number;
  checklist: QaChecklistResult[];
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CallIntelligence {
  callId: string;
  transcript: CallTranscriptRow | null;
  insight: CallInsightRow | null;
  qaReview: QaReviewRow | null;
  analysis: {
    /** False when the deployment has no provider configured; nothing can be generated. */
    configured: boolean;
    provider: string | null;
    /** True for the clearly-labelled demo provider, which never touches audio. */
    demo: boolean;
  };
}

// ------------------------------------------------------------------- Phase 5B
export interface ApiKeyRow {
  id: string;
  name: string;
  /** `vka_` plus the first characters of the secret — enough to tell two keys apart. */
  prefix: string;
  scopes: ApiKeyScope[];
  createdByName: string | null;
  lastUsedAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedApiKey {
  key: ApiKeyRow;
  /** Shown once at creation and never returned by any read endpoint. */
  token: string;
}

// ------------------------------------------------------------------- Phase 5C
export interface ErasureRequestRow {
  id: string;
  leadId: string;
  /** Cleared once the lead is erased; the request keeps the id, not the person. */
  leadName: string | null;
  reason: string;
  status: ErasureRequestStatus;
  requestedByName: string | null;
  decidedByName: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ErasureRemovalCounts {
  activities: number;
  calls: number;
  recordings: number;
  followUps: number;
  tasks: number;
  campaignLinks: number;
  formSubmissions: number;
}

export interface ErasureResult {
  request: ErasureRequestRow;
  removed: ErasureRemovalCounts;
}

export interface DataExportMeta {
  version: number;
  generatedAt: string;
  organizationId: string;
  /** Tables that hit the per-table ceiling and were cut. */
  truncated: string[];
}

export interface OrganizationDataExport {
  meta: DataExportMeta;
  organization: Record<string, unknown> | null;
  teams: Record<string, unknown>[];
  members: Record<string, unknown>[];
  pipelines: Record<string, unknown>[];
  stages: Record<string, unknown>[];
  leads: Record<string, unknown>[];
  activities: Record<string, unknown>[];
  imports: Record<string, unknown>[];
  tasks: Record<string, unknown>[];
  calls: Record<string, unknown>[];
  recordings: Record<string, unknown>[];
  transcripts: Record<string, unknown>[];
  insights: Record<string, unknown>[];
  qaReviews: Record<string, unknown>[];
  followUps: Record<string, unknown>[];
  campaigns: Record<string, unknown>[];
  campaignLeads: Record<string, unknown>[];
  auditLogs: Record<string, unknown>[];
  retention: Record<string, unknown> | null;
  apiKeys: Record<string, unknown>[];
  webhooks: Record<string, unknown>[];
  webhookDeliveries: Record<string, unknown>[];
  erasureRequests: Record<string, unknown>[];
  /** Form definitions are exported without their public token. */
  leadForms: Record<string, unknown>[];
  leadFormSubmissions: Record<string, unknown>[];
  /** Rule definitions and every frozen version behind them. */
  incentiveRules: Record<string, unknown>[];
  incentiveRuleVersions: Record<string, unknown>[];
}

// ------------------------------------------------------------------- Phase 5D
/** One outbound event still in flight. Delivered events are not listed: they are
 *  logged in `webhook_deliveries` and removed from the queue. */
export interface WebhookOutboxRow {
  id: string;
  endpointId: string;
  url: string;
  eventType: string;
  leadId: string | null;
  status: WebhookOutboxStatus;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookOutboxList {
  counts: Partial<Record<WebhookOutboxStatus, number>>;
  items: WebhookOutboxRow[];
}

// ------------------------------------------------------------------- Phase 6A
export interface LeadFormSubmissionRow {
  id: string;
  outcome: 'created' | 'duplicate';
  /** Why a duplicate was not attached, e.g. "A lead with this number already exists". */
  detail: string | null;
  name: string | null;
  phoneE164: string | null;
  leadId: string | null;
  createdAt: string;
}

export interface LeadFormRow {
  id: string;
  name: string;
  /** The public identifier used in the embed snippet. */
  token: string;
  stageId: string;
  stageName: string;
  ownerUserId: string | null;
  ownerName: string | null;
  headline: string | null;
  description: string | null;
  successMessage: string;
  askCompany: boolean;
  askCity: boolean;
  askEmail: boolean;
  askMessage: boolean;
  isActive: boolean;
  submissionCount: number;
  lastSubmittedAt: string | null;
  createdByName: string | null;
  /** False when neither the owner nor the creator is still an active member: the
   *  public endpoint refuses submissions and the settings screen says why. */
  accepting: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LeadFormDetail extends LeadFormRow {
  recentSubmissions: LeadFormSubmissionRow[];
}

/** The only form data an unauthenticated visitor may read. */
export interface PublicLeadForm {
  name: string;
  organizationName: string;
  headline: string | null;
  description: string | null;
  successMessage: string;
  askCompany: boolean;
  askCity: boolean;
  askEmail: boolean;
  askMessage: boolean;
}

export interface PublicLeadFormResult {
  message: string;
}

// ------------------------------------------------------------------- Phase 6B
/** One slab of a rule. `fromUnits` is inclusive, `toUnits` exclusive; only the
 *  last slab may leave `toUnits` null, so the slabs cover every unit count. */
export interface IncentiveTier {
  fromUnits: number;
  toUnits: number | null;
  ratePerUnitInr: number;
}

export interface IncentiveRuleVersion {
  version: number;
  tiers: IncentiveTier[];
  capInr: number | null;
  /** The first day this version may be used for a period. */
  effectiveFrom: string;
  createdByName: string | null;
  createdAt: string;
}

export interface IncentiveRuleRow {
  id: string;
  name: string;
  description: string | null;
  metric: IncentiveMetric;
  isActive: boolean;
  versionCount: number;
  currentVersion: IncentiveRuleVersion | null;
  createdAt: string;
  updatedAt: string;
}

export interface IncentiveRuleDetail extends IncentiveRuleRow {
  versions: IncentiveRuleVersion[];
}

export interface IncentiveMetricTotals {
  calls: number;
  connectedCalls: number;
  talkMinutes: number;
  wonLeads: number;
}

export interface IncentiveLine {
  ruleId: string;
  ruleName: string;
  metric: IncentiveMetric;
  version: number;
  units: number;
  /** What the slabs produced before the cap. */
  rawAmountInr: number;
  amountInr: number;
  capApplied: boolean;
}

export interface IncentiveMemberPreview extends IncentiveMetricTotals {
  userId: string;
  name: string;
  roleKey: string | null;
  lines: IncentiveLine[];
  totalInr: number;
}

export interface IncentivePreviewRule {
  ruleId: string;
  name: string;
  metric: IncentiveMetric;
  version: number;
  tiers: IncentiveTier[];
  capInr: number | null;
}

/** An estimate for a period. It is computed on request and never stored, so
 *  there is no payout object, invoice or ledger row behind it. */
export interface IncentivePreview {
  from: string;
  to: string;
  timezone: string;
  rules: IncentivePreviewRule[];
  members: IncentiveMemberPreview[];
  totalInr: number;
}
