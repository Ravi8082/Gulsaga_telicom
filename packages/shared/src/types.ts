// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import type {
  ActivityKind,
  LeadOutcome,
  LeadPriority,
  LeadSourceKey,
  LeadStatus,
  Locale,
  StageCategory,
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

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
    requestId?: string;
  };
}
