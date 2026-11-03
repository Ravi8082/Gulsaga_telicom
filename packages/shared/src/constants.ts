// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

export const BUSINESS_TYPE_KEYS = [
  'real_estate',
  'coaching',
  'insurance',
  'lending',
  'healthcare',
  'ecommerce',
  'other',
] as const;
export type BusinessType = (typeof BUSINESS_TYPE_KEYS)[number];

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  real_estate: 'Real estate',
  coaching: 'Coaching / education',
  insurance: 'Insurance',
  lending: 'Lending / finance',
  healthcare: 'Healthcare',
  ecommerce: 'E-commerce',
  other: 'Something else',
};

export const TEAM_SIZE_KEYS = ['1_5', '6_20', '21_50', '51_200', '200_plus'] as const;
export type TeamSizeBand = (typeof TEAM_SIZE_KEYS)[number];

export const TEAM_SIZE_LABELS: Record<TeamSizeBand, string> = {
  '1_5': '1–5 agents',
  '6_20': '6–20 agents',
  '21_50': '21–50 agents',
  '51_200': '51–200 agents',
  '200_plus': '200+ agents',
};

export const SUPPORTED_LOCALES = ['en', 'hi'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_PIPELINE_STAGES = [
  'New',
  'Contacted',
  'Qualified',
  'Proposal sent',
  'Won',
] as const;

/**
 * The pipeline every new organization starts with. `key` is stable (renaming a
 * stage changes `name` only), `category` decides what moving a lead there means.
 */
export const DEFAULT_PIPELINE_STAGE_DEFS = [
  { key: 'new', name: 'New', position: 0, category: 'open' },
  { key: 'contacted', name: 'Contacted', position: 1, category: 'open' },
  { key: 'qualified', name: 'Qualified', position: 2, category: 'open' },
  { key: 'proposal', name: 'Proposal sent', position: 3, category: 'open' },
  { key: 'won', name: 'Won', position: 4, category: 'won' },
  { key: 'lost', name: 'Lost', position: 5, category: 'lost' },
] as const;

export type StageCategory = 'open' | 'won' | 'lost';

export const LEAD_STATUSES = ['open', 'won', 'lost', 'archived'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_PRIORITIES = ['low', 'normal', 'high'] as const;
export type LeadPriority = (typeof LEAD_PRIORITIES)[number];

export const LEAD_OUTCOMES = [
  'connected',
  'no_answer',
  'not_reachable',
  'wrong_number',
  'interested',
  'not_interested',
  'callback',
] as const;
export type LeadOutcome = (typeof LEAD_OUTCOMES)[number];

export const LEAD_OUTCOME_LABELS: Record<LeadOutcome, string> = {
  connected: 'Connected',
  no_answer: 'No answer',
  not_reachable: 'Not reachable',
  wrong_number: 'Wrong number',
  interested: 'Interested',
  not_interested: 'Not interested',
  callback: 'Callback promised',
};

export const ACTIVITY_KINDS = [
  'call',
  'note',
  'whatsapp',
  'email',
  'meeting',
  'stage_change',
  'assignment',
  'import',
  'system',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  call: 'Call',
  note: 'Note',
  whatsapp: 'WhatsApp',
  email: 'Email',
  meeting: 'Meeting',
  stage_change: 'Stage changed',
  assignment: 'Assigned',
  import: 'Imported',
  system: 'System',
};

export const WORKING_DAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
] as const;

export const LEAD_SOURCE_KEYS = [
  'website_form',
  'csv_import',
  'meta_lead_ads',
  'google_lead_forms',
  'indiamart',
  'justdial',
  'manual',
  'api',
] as const;
export type LeadSourceKey = (typeof LEAD_SOURCE_KEYS)[number];

export const LEAD_SOURCE_LABELS: Record<LeadSourceKey, string> = {
  website_form: 'Website form',
  csv_import: 'CSV import',
  meta_lead_ads: 'Meta lead ads',
  google_lead_forms: 'Google lead forms',
  indiamart: 'IndiaMART',
  justdial: 'JustDial',
  manual: 'Added by hand',
  api: 'API / webhook',
};

export const ONBOARDING_STEPS = [
  'verify_email',
  'organization',
  'business_profile',
  'invite_team',
  'pipeline',
  'working_hours',
  'lead_source',
  'email_integration',
  'import_leads',
  'privacy_settings',
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const ONBOARDING_STEP_COPY: Record<
  OnboardingStep,
  { title: string; description: string; optional: boolean }
> = {
  verify_email: {
    title: 'Verify your email',
    description: 'We sent a verification link. It keeps account recovery and invitations secure.',
    optional: false,
  },
  organization: {
    title: 'Create your organization',
    description: 'This is the workspace your team will share. You can rename it later.',
    optional: false,
  },
  business_profile: {
    title: 'Tell us about your sales floor',
    description:
      'Business type and team size tune the defaults we suggest. Nothing is shared publicly.',
    optional: false,
  },
  invite_team: {
    title: 'Invite your team',
    description: 'Owners, managers, team leads, agents and QA reviewers get different permissions.',
    optional: true,
  },
  pipeline: {
    title: 'Set up your pipeline',
    description: 'Name the stages your deals move through. These drive the pipeline board.',
    optional: true,
  },
  working_hours: {
    title: 'Working hours and time zone',
    description: 'Used for follow-up reminders, distribution rules and reporting cut-offs.',
    optional: true,
  },
  lead_source: {
    title: 'Choose your first lead source',
    description:
      'Pick the source you rely on most. Connectors are labelled with their real availability.',
    optional: true,
  },
  email_integration: {
    title: 'Connect email when you are ready',
    description:
      'Follow-up email sends today through the platform relay. Connecting your own mailbox ships in Phase 6.',
    optional: true,
  },
  import_leads: {
    title: 'Import leads',
    description: 'CSV import with column mapping and row-level validation is available now.',
    optional: true,
  },
  privacy_settings: {
    title: 'Permissions, privacy and notifications',
    description:
      'Review what each role can see and choose the notification defaults for your team.',
    optional: true,
  },
};

export interface OnboardingProgress {
  completed: string[];
  skipped: string[];
  pipelineStages?: string[];
  leadSource?: string | null;
  notifications?: {
    notifyTaskReminders: boolean;
    notifyCustomerReplies: boolean;
    notifyDailyDigest: boolean;
    quietHoursEnabled: boolean;
  } | null;
  emailProvider?: string | null;
}

export function isStepTerminal(progress: OnboardingProgress, step: OnboardingStep): boolean {
  return progress.completed.includes(step) || progress.skipped.includes(step);
}

const STEP_KEYS = new Set<string>(ONBOARDING_STEPS);

export function normalizeOnboardingProgress(value: unknown): OnboardingProgress {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const cleanSteps = (input: unknown): string[] =>
    Array.isArray(input)
      ? input.filter((item): item is string => typeof item === 'string' && STEP_KEYS.has(item))
      : [];
  const notifications =
    record.notifications && typeof record.notifications === 'object'
      ? (record.notifications as Record<string, unknown>)
      : null;
  return {
    completed: cleanSteps(record.completed),
    skipped: cleanSteps(record.skipped),
    pipelineStages: Array.isArray(record.pipelineStages)
      ? record.pipelineStages.filter((item): item is string => typeof item === 'string')
      : [],
    leadSource: typeof record.leadSource === 'string' ? record.leadSource : null,
    notifications:
      notifications &&
      typeof notifications.notifyTaskReminders === 'boolean' &&
      typeof notifications.notifyCustomerReplies === 'boolean' &&
      typeof notifications.notifyDailyDigest === 'boolean' &&
      typeof notifications.quietHoursEnabled === 'boolean'
        ? {
            notifyTaskReminders: notifications.notifyTaskReminders,
            notifyCustomerReplies: notifications.notifyCustomerReplies,
            notifyDailyDigest: notifications.notifyDailyDigest,
            quietHoursEnabled: notifications.quietHoursEnabled,
          }
        : null,
    emailProvider: typeof record.emailProvider === 'string' ? record.emailProvider : null,
  };
}

export function firstIncompleteStep(
  progress: OnboardingProgress | null | undefined,
): OnboardingStep | null {
  if (!progress) return ONBOARDING_STEPS[0];
  return ONBOARDING_STEPS.find((step) => !isStepTerminal(progress, step)) ?? null;
}

export function isSetupComplete(progress: OnboardingProgress | null | undefined): boolean {
  return firstIncompleteStep(progress) === null;
}

export function onboardingPercent(progress: OnboardingProgress | null | undefined): number {
  if (!progress) return 0;
  const done = ONBOARDING_STEPS.filter((step) => isStepTerminal(progress, step)).length;
  return Math.round((done / ONBOARDING_STEPS.length) * 100);
}

export const INTEGRATION_STATUSES = ['shipped', 'phase_2', 'phase_6', 'unverified'] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export interface IntegrationEntry {
  key: string;
  name: string;
  category: string;
  status: IntegrationStatus;
  detail: string;
}

export const INTEGRATIONS: readonly IntegrationEntry[] = [
  {
    key: 'website_forms',
    name: 'Website lead forms',
    category: 'Lead capture',
    status: 'shipped',
    detail:
      'Create a form in Lead forms, embed it on your site, and submissions become leads with phone de-duplication, a honeypot and rate limits.',
  },
  {
    key: 'csv_import',
    name: 'CSV / Excel import',
    category: 'Lead capture',
    status: 'phase_2',
    detail: 'Column mapping, validation and downloadable error reports.',
  },
  {
    key: 'meta_lead_ads',
    name: 'Meta lead ads',
    category: 'Lead capture',
    status: 'phase_6',
    detail: 'Adapter interface is designed; Meta app access has not been verified.',
  },
  {
    key: 'google_lead_forms',
    name: 'Google lead forms',
    category: 'Lead capture',
    status: 'phase_6',
    detail: 'Adapter interface is designed; Google access has not been verified.',
  },
  {
    key: 'indiamart',
    name: 'IndiaMART',
    category: 'Marketplace',
    status: 'unverified',
    detail: 'Planned adapter. Requires a seller account and API access we do not have yet.',
  },
  {
    key: 'justdial',
    name: 'JustDial',
    category: 'Marketplace',
    status: 'unverified',
    detail: 'Planned adapter. Requires a business account and API access we do not have yet.',
  },
  {
    key: 'gmail',
    name: 'Gmail / Google Workspace',
    category: 'Email',
    status: 'phase_6',
    detail: 'OAuth connection, template sending and reply sync are planned for Phase 6.',
  },
  {
    key: 'microsoft365',
    name: 'Microsoft 365',
    category: 'Email',
    status: 'phase_6',
    detail: 'Graph-based sending and reply sync are planned for Phase 6.',
  },
  {
    key: 'whatsapp_click',
    name: 'WhatsApp click-to-chat',
    category: 'Messaging',
    status: 'phase_6',
    detail: 'Will open a wa.me link with an approved template. Delivery is never assumed.',
  },
  {
    key: 'whatsapp_business',
    name: 'WhatsApp Business Platform',
    category: 'Messaging',
    status: 'phase_6',
    detail: 'Official provider integration, templates and inbound webhooks. Not connected yet.',
  },
];

export const INTEGRATION_STATUS_LABELS: Record<IntegrationStatus, string> = {
  shipped: 'Live now',
  phase_2: 'Phase 2',
  phase_6: 'Phase 6',
  unverified: 'Awaiting access',
};

// ------------------------------------------------------------------- Phase 3
export const CALL_DIRECTIONS = ['outbound', 'inbound'] as const;
export type CallDirection = (typeof CALL_DIRECTIONS)[number];

export const CALL_SOURCES = ['android_call_log', 'android_manual', 'web_manual', 'api'] as const;
export type CallSource = (typeof CALL_SOURCES)[number];

export const CALL_RECORDING_STATUSES = ['none', 'available', 'failed'] as const;
export type CallRecordingStatus = (typeof CALL_RECORDING_STATUSES)[number];

/** Manual wrap-ups may use these sources; call-log rows are created only by sync. */
export const MANUAL_CALL_SOURCES = ['android_manual', 'web_manual', 'api'] as const;

export const CALL_DIRECTION_LABELS: Record<CallDirection, string> = {
  outbound: 'Outbound',
  inbound: 'Inbound',
};

export const CALL_SOURCE_LABELS: Record<CallSource, string> = {
  android_call_log: 'Android call log',
  android_manual: 'Android wrap-up',
  web_manual: 'Web wrap-up',
  api: 'API',
};

/**
 * Audio types the server accepts for a user-picked recording file. The app never
 * records calls itself; it uploads a file the agent already has.
 */
export const RECORDING_MIME_TYPES = [
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/mpeg',
  'audio/3gpp',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
] as const;
export type RecordingMimeType = (typeof RECORDING_MIME_TYPES)[number];

export const RECORDING_MAX_BYTES = 25 * 1024 * 1024;
export const CALL_LOG_SYNC_MAX_ENTRIES = 200;
/** A sync may not claim calls older than this; protects against bulk history import. */
export const CALL_LOG_SYNC_MAX_AGE_DAYS = 90;

export const MAX_CALL_NOTE_LENGTH = 2000;
export const MAX_CALL_DISPOSITION_LENGTH = 80;

// ------------------------------------------------------------------- Phase 4D
export const FOLLOW_UP_CHANNELS = ['email', 'whatsapp', 'sms'] as const;
export type FollowUpChannel = (typeof FOLLOW_UP_CHANNELS)[number];

export const FOLLOW_UP_CHANNEL_LABELS: Record<FollowUpChannel, string> = {
  email: 'Email',
  whatsapp: 'WhatsApp',
  sms: 'SMS',
};

export const CAMPAIGN_STATUSES = ['draft', 'running', 'paused', 'completed'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: 'Draft',
  running: 'Running',
  paused: 'Paused',
  completed: 'Completed',
};

export const CAMPAIGN_ASSIGNMENT_MODES = ['round_robin', 'keep_owner'] as const;
export type CampaignAssignmentMode = (typeof CAMPAIGN_ASSIGNMENT_MODES)[number];

export const CAMPAIGN_ASSIGNMENT_MODE_LABELS: Record<CampaignAssignmentMode, string> = {
  round_robin: 'Split evenly across the chosen agents',
  keep_owner: 'Keep the current owner where there is one',
};

export const CAMPAIGN_MAX_LEADS = 500;

// ------------------------------------------------------------------- Phase 4B
export const CALL_SENTIMENTS = ['positive', 'neutral', 'negative'] as const;
export type CallSentiment = (typeof CALL_SENTIMENTS)[number];

export const CALL_SENTIMENT_LABELS: Record<CallSentiment, string> = {
  positive: 'Positive',
  neutral: 'Neutral',
  negative: 'Negative',
};

export const QA_CHECKLIST_ITEM_KEYS = [
  'greeting',
  'needs',
  'accuracy',
  'consent',
  'next_step',
  'etiquette',
] as const;
export type QaChecklistKey = (typeof QA_CHECKLIST_ITEM_KEYS)[number];

/**
 * Fixed rubric so scores compare across reviewers. Each key is stored with a
 * met/not-met flag; the note that goes with a score is free text.
 */
export const QA_CHECKLIST_ITEMS: readonly { key: QaChecklistKey; label: string }[] = [
  { key: 'greeting', label: 'Opened with a greeting and introduced the company' },
  { key: 'needs', label: 'Asked what the customer actually needs' },
  { key: 'accuracy', label: 'Shared accurate pricing and availability' },
  { key: 'consent', label: 'Took consent before recording or sharing details' },
  { key: 'next_step', label: 'Confirmed a clear next step' },
  { key: 'etiquette', label: 'Stayed courteous and let the customer speak' },
];

/** Language codes the analysis seam accepts today. */
export const CALL_TRANSCRIPT_LANGUAGES = ['en-IN', 'hi-IN'] as const;
export type CallTranscriptLanguage = (typeof CALL_TRANSCRIPT_LANGUAGES)[number];

// ------------------------------------------------------------------- Phase 5A
export const TASK_STATUSES = ['open', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  open: 'Open',
  done: 'Done',
  cancelled: 'Cancelled',
};

export const MAX_TASK_TITLE_LENGTH = 200;
export const MAX_TASK_NOTES_LENGTH = 2000;
/** One page of tasks is enough for My Day and a lead panel; the list endpoint caps here. */
export const TASK_LIST_LIMIT = 200;

// ------------------------------------------------------------------- Phase 5B
/** Every tenant key starts with this so the API can tell it apart from a session JWT. */
export const API_KEY_TOKEN_PREFIX = 'vka_';

export const API_KEY_SCOPES = [
  'leads:read',
  'leads:write',
  'tasks:read',
  'tasks:write',
  'reports:read',
] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const API_KEY_SCOPE_LABELS: Record<ApiKeyScope, { label: string; description: string }> = {
  'leads:read': { label: 'Read leads', description: 'List leads and read their details.' },
  'leads:write': {
    label: 'Write leads',
    description: 'Create leads, update them and move them between stages.',
  },
  'tasks:read': { label: 'Read tasks', description: 'List tasks and reminders.' },
  'tasks:write': {
    label: 'Write tasks',
    description: 'Create, complete and reassign tasks and reminders.',
  },
  'reports:read': {
    label: 'Read reports',
    description: 'Read the operations dashboard for this workspace.',
  },
};

export const MAX_API_KEY_NAME_LENGTH = 80;
export const API_KEY_DEFAULT_EXPIRY_DAYS = 90;
export const API_KEY_MAX_EXPIRY_DAYS = 365;
export const API_KEY_LIST_LIMIT = 100;

// ------------------------------------------------------------------- Phase 5C
export const ERASURE_REQUEST_STATUSES = ['pending', 'completed', 'rejected'] as const;
export type ErasureRequestStatus = (typeof ERASURE_REQUEST_STATUSES)[number];

export const ERASURE_REQUEST_STATUS_LABELS: Record<ErasureRequestStatus, string> = {
  pending: 'Awaiting decision',
  completed: 'Erased',
  rejected: 'Rejected',
};

export const MAX_ERASURE_REASON_LENGTH = 1000;
export const ERASURE_REQUEST_LIST_LIMIT = 200;

/** Bumped when the export bundle's shape changes so consumers can branch safely. */
export const DATA_EXPORT_VERSION = 3;
/** Per-table ceiling; the bundle names any table that was cut in `meta.truncated`. */
export const DATA_EXPORT_ROW_LIMIT = 20000;

// ------------------------------------------------------------------- Phase 5D
export const WEBHOOK_OUTBOX_STATUSES = [
  'pending',
  'delivering',
  'retrying',
  'delivered',
  'dead',
] as const;
export type WebhookOutboxStatus = (typeof WEBHOOK_OUTBOX_STATUSES)[number];

export const WEBHOOK_OUTBOX_STATUS_LABELS: Record<WebhookOutboxStatus, string> = {
  pending: 'Waiting to be sent',
  delivering: 'Being sent',
  retrying: 'Waiting for the next attempt',
  delivered: 'Delivered',
  dead: 'Given up on',
};

/** The receiver's own failure text, kept short so a page of it stays readable. */
export const MAX_WEBHOOK_ERROR_LENGTH = 300;
export const WEBHOOK_OUTBOX_LIST_LIMIT = 100;

// ------------------------------------------------------------------- Phase 6A
/** Published in the embed snippet: an identifier, not a secret. 24 random bytes. */
export const LEAD_FORM_TOKEN_PREFIX = 'lf_';
export const MAX_LEAD_FORM_NAME_LENGTH = 80;
export const MAX_LEAD_FORM_HEADLINE_LENGTH = 120;
export const MAX_LEAD_FORM_DESCRIPTION_LENGTH = 500;
export const MAX_LEAD_FORM_SUCCESS_MESSAGE_LENGTH = 300;
export const LEAD_FORM_SUBMISSIONS_LIMIT = 20;

// ------------------------------------------------------------------- Phase 6B
/** Metrics an incentive rule can be written against. Every one is computed from
 *  call and lead records; nothing here is entered by hand. */
export const INCENTIVE_METRICS = ['connected_calls', 'talk_minutes', 'won_leads'] as const;
export type IncentiveMetric = (typeof INCENTIVE_METRICS)[number];

export const INCENTIVE_METRIC_LABELS: Record<IncentiveMetric, string> = {
  connected_calls: 'Connected calls',
  talk_minutes: 'Talk minutes',
  won_leads: 'Won leads',
};

export const MAX_INCENTIVE_RULE_NAME_LENGTH = 80;
export const MAX_INCENTIVE_RULE_DESCRIPTION_LENGTH = 400;
export const MAX_INCENTIVE_TIERS = 6;
export const INCENTIVE_MAX_RATE_PER_UNIT_INR = 100_000;
export const INCENTIVE_MAX_CAP_INR = 10_000_000;
/** A preview never spans more than a year, so a typo cannot scan the call table forever. */
export const INCENTIVE_PREVIEW_MAX_DAYS = 366;
