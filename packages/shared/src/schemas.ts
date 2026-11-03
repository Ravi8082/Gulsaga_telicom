// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { z } from 'zod';
import {
  API_KEY_DEFAULT_EXPIRY_DAYS,
  API_KEY_MAX_EXPIRY_DAYS,
  API_KEY_SCOPES,
  BUSINESS_TYPE_KEYS,
  CALL_DIRECTIONS,
  CALL_LOG_SYNC_MAX_ENTRIES,
  CAMPAIGN_ASSIGNMENT_MODES,
  CAMPAIGN_MAX_LEADS,
  FOLLOW_UP_CHANNELS,
  INCENTIVE_MAX_CAP_INR,
  INCENTIVE_MAX_RATE_PER_UNIT_INR,
  INCENTIVE_METRICS,
  INCENTIVE_PREVIEW_MAX_DAYS,
  LEAD_OUTCOMES,
  LEAD_PRIORITIES,
  LEAD_SOURCE_KEYS,
  LEAD_STATUSES,
  MANUAL_CALL_SOURCES,
  MAX_API_KEY_NAME_LENGTH,
  MAX_INCENTIVE_RULE_DESCRIPTION_LENGTH,
  MAX_INCENTIVE_RULE_NAME_LENGTH,
  MAX_INCENTIVE_TIERS,
  MAX_LEAD_FORM_DESCRIPTION_LENGTH,
  MAX_LEAD_FORM_HEADLINE_LENGTH,
  MAX_LEAD_FORM_NAME_LENGTH,
  MAX_LEAD_FORM_SUCCESS_MESSAGE_LENGTH,
  MAX_CALL_DISPOSITION_LENGTH,
  MAX_CALL_NOTE_LENGTH,
  MAX_ERASURE_REASON_LENGTH,
  MAX_TASK_NOTES_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  ONBOARDING_STEPS,
  QA_CHECKLIST_ITEM_KEYS,
  SUPPORTED_LOCALES,
  TASK_LIST_LIMIT,
  TASK_STATUSES,
  TEAM_SIZE_KEYS,
} from './constants';
import { ASSIGNABLE_ROLES } from './permissions';
import { toIndianE164 } from './phone';
import { tiersAreContiguous } from './incentives';

const COMMON_PASSWORDS = new Set([
  'password1234',
  'password123456',
  'qwertyuiop12',
  '123456789012',
  'letmein12345',
  'admin1234567',
  'welcome12345',
  'iloveyou1234',
]);

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(5, 'Enter a valid email address')
  .max(254)
  .email('Enter a valid email address');

export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(128, 'Use 128 characters or fewer')
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
    message: 'Include at least one letter and one number',
  })
  .refine((value) => !COMMON_PASSWORDS.has(value.toLowerCase()), {
    message: 'That password is too common. Choose something less predictable.',
  });

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'Enter your name')
  .max(80)
  .regex(/^[\p{L}\p{M} .'’-]+$/u, 'Use letters, spaces, dots, apostrophes or hyphens');

export const timeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidTimeZone, 'Choose a valid time zone');

const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');

export const workingHoursSchema = z
  .object({
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Pick at least one working day')
      .max(7)
      .refine((days) => new Set(days).size === days.length, 'Days must be unique'),
    start: timeOfDaySchema,
    end: timeOfDaySchema,
  })
  .refine((value) => value.start < value.end, {
    message: 'End time must be after start time',
    path: ['end'],
  });

export const registerSchema = z.object({
  fullName: fullNameSchema,
  email: emailSchema,
  password: passwordSchema,
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: 'Accept the terms to create an account' }),
  }),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(32).max(200),
  password: passwordSchema,
});

export const verifyEmailSchema = z.object({
  token: z.string().min(32).max(200),
});

export const resendVerificationSchema = z.object({ email: emailSchema });

export const updateProfileSchema = z.object({
  fullName: fullNameSchema,
  locale: z.enum(SUPPORTED_LOCALES),
  timezone: timeZoneSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, 'Use lowercase letters, numbers and hyphens');

export const organizationNameSchema = z
  .string()
  .trim()
  .min(2, 'Enter your organization name')
  .max(80)
  .regex(/^[\p{L}\p{N}\p{M} .,&'’()\-]+$/u, 'Use letters, numbers and common punctuation');

export const createOrganizationSchema = z.object({
  name: organizationNameSchema,
  slug: slugSchema.optional(),
  businessType: z.enum(BUSINESS_TYPE_KEYS),
  teamSize: z.enum(TEAM_SIZE_KEYS),
  timezone: timeZoneSchema.default('Asia/Kolkata'),
});

export const updateOrganizationSchema = z.object({
  name: organizationNameSchema.optional(),
  businessType: z.enum(BUSINESS_TYPE_KEYS).optional(),
  teamSize: z.enum(TEAM_SIZE_KEYS).optional(),
  timezone: timeZoneSchema.optional(),
  workingHours: workingHoursSchema.optional(),
});

export const pipelineStagesSchema = z
  .array(z.string().trim().min(1).max(40))
  .min(2, 'Add at least two stages')
  .max(8, 'Use at most eight stages')
  .refine(
    (stages) => new Set(stages.map((stage) => stage.toLowerCase())).size === stages.length,
    'Stage names must be unique',
  );

export const inviteMemberSchema = z.object({
  email: emailSchema,
  roleKey: z.enum(ASSIGNABLE_ROLES),
  teamName: z.string().trim().min(1).max(60).optional(),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(32).max(200),
  fullName: fullNameSchema.optional(),
  password: passwordSchema.optional(),
});

export const updateMemberRoleSchema = z.object({
  roleKey: z.enum(ASSIGNABLE_ROLES),
});

export const updateMemberStatusSchema = z.object({
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().min(3).max(300).optional(),
});

export const switchOrganizationSchema = z.object({ orgId: z.string().uuid() });

export const onboardingDataSchemas = {
  verify_email: z.object({}),
  organization: z.object({}),
  business_profile: z.object({
    businessType: z.enum(BUSINESS_TYPE_KEYS),
    teamSize: z.enum(TEAM_SIZE_KEYS),
  }),
  invite_team: z.object({}),
  pipeline: z.object({ stages: pipelineStagesSchema }),
  working_hours: z.object({
    timezone: timeZoneSchema,
    workingHours: workingHoursSchema,
  }),
  lead_source: z.object({ source: z.enum(LEAD_SOURCE_KEYS) }),
  email_integration: z.object({
    provider: z.enum(['gmail', 'microsoft365', 'later']),
  }),
  import_leads: z.object({ mode: z.literal('later') }),
  privacy_settings: z.object({
    notifyTaskReminders: z.boolean(),
    notifyCustomerReplies: z.boolean(),
    notifyDailyDigest: z.boolean(),
    quietHoursEnabled: z.boolean(),
  }),
} as const;

const onboardingDataValues = Object.values(onboardingDataSchemas) as unknown as [
  z.ZodTypeAny,
  ...z.ZodTypeAny[],
];
void onboardingDataValues;

export const onboardingUpdateSchema = z.object({
  step: z.enum(ONBOARDING_STEPS),
  action: z.enum(['complete', 'skip', 'save']),
  data: z.record(z.unknown()).optional(),
});

export const demoRequestSchema = z.object({
  fullName: fullNameSchema,
  workEmail: emailSchema,
  phone: z.string().trim().max(32).optional().or(z.literal('')),
  company: z.string().trim().min(2).max(80),
  teamSize: z.enum(TEAM_SIZE_KEYS),
  interest: z.enum([
    'real_estate',
    'coaching',
    'insurance',
    'lending',
    'healthcare',
    'ecommerce',
    'other',
  ]),
  message: z.string().trim().max(1000).optional().or(z.literal('')),
  consent: z.literal(true, {
    errorMap: () => ({ message: 'We need consent to contact you' }),
  }),
  website: z.string().max(0).optional(),
});

export const contactMessageSchema = z.object({
  fullName: fullNameSchema,
  email: emailSchema,
  topic: z.enum(['sales', 'support', 'privacy', 'security', 'other']),
  message: z.string().trim().min(10, 'Tell us a little more').max(2000),
  consent: z.literal(true, {
    errorMap: () => ({ message: 'We need consent to reply' }),
  }),
  website: z.string().max(0).optional(),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const retentionUpdateSchema = z.object({
  recordingDays: z.coerce.number().int().min(1).max(3650),
  transcriptDays: z.coerce.number().int().min(1).max(3650),
  messageDays: z.coerce.number().int().min(1).max(3650),
  leadDays: z.coerce.number().int().min(30).max(3650).nullable(),
});

// ------------------------------------------------------------------ Phase 2
const isoDateTime = z
  .string()
  .datetime({ offset: true, message: 'Use an ISO date and time with an offset' });

export const leadNameSchema = z.string().trim().min(1, 'Enter the lead name').max(160);

/** Empty strings from HTML forms become "no value" instead of a validation error. */
function blankToUndefined(max: number) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().max(max).optional(),
  );
}

/**
 * In a partial update a blank field means "clear it", not "leave it alone" — otherwise an
 * agent could never delete a note they typed wrong. Omitting the key still means no change.
 */
function blankToNull(max: number) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max).nullable().optional(),
  );
}

const optionalEmail = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  emailSchema.optional(),
);

/**
 * Accepts what a person types; the API stores the ten national digits and the
 * +91 E.164 form, which the leads table enforces with CHECK constraints.
 */
export const leadPhoneSchema = z
  .string()
  .trim()
  .min(10, 'Enter a 10-digit phone number')
  .max(20)
  .refine((value) => toIndianE164(value) !== null, 'Enter a valid Indian mobile number');

export const leadSourceSchema = z.enum(LEAD_SOURCE_KEYS);
export const leadPrioritySchema = z.enum(LEAD_PRIORITIES);
export const leadStatusSchema = z.enum(LEAD_STATUSES);

const leadFields = {
  name: leadNameSchema,
  phone: leadPhoneSchema,
  email: optionalEmail,
  company: blankToUndefined(120),
  city: blankToUndefined(80),
  source: leadSourceSchema,
  sourceDetail: blankToUndefined(160),
  priority: leadPrioritySchema,
  ownerUserId: z.string().uuid().nullable().optional(),
  teamId: z.string().uuid().nullable().optional(),
  stageId: z.string().uuid().optional(),
  valuePaise: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
  notes: blankToUndefined(2000),
  nextFollowUpAt: isoDateTime.nullable().optional(),
};

export const createLeadSchema = z.object({
  ...leadFields,
  source: leadSourceSchema.default('manual'),
  priority: leadPrioritySchema.default('normal'),
});

export const updateLeadSchema = z
  .object({
    ...leadFields,
    archive: z.boolean().optional(),
  })
  .partial();

export const leadListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  stageId: z.string().uuid().optional(),
  ownerUserId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  status: leadStatusSchema.optional(),
  source: leadSourceSchema.optional(),
  priority: leadPrioritySchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(['recent', 'created', 'follow_up', 'name']).default('recent'),
});

/** The list filters, without pagination: an export takes the whole scoped result. */
export const leadExportQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  stageId: z.string().uuid().optional(),
  ownerUserId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  status: leadStatusSchema.optional(),
  source: leadSourceSchema.optional(),
  priority: leadPrioritySchema.optional(),
  sort: z.enum(['recent', 'created', 'follow_up', 'name']).default('recent'),
});

export const assignLeadSchema = z.object({
  ownerUserId: z.string().uuid().nullable(),
  teamId: z.string().uuid().nullable().optional(),
});

export const moveLeadStageSchema = z.object({ stageId: z.string().uuid() });

export const leadBoardQuerySchema = z.object({
  pipelineId: z.string().uuid().optional(),
});

export const logActivitySchema = z
  .object({
    kind: z.enum(['call', 'note', 'whatsapp', 'email', 'meeting']),
    outcome: z.enum(LEAD_OUTCOMES).nullable().optional(),
    summary: z.string().trim().min(1, 'Add a one-line summary').max(1000),
    nextFollowUpAt: isoDateTime.nullable().optional(),
  })
  .refine((value) => value.kind !== 'call' || Boolean(value.outcome), {
    message: 'Record what happened on the call',
    path: ['outcome'],
  });

const columnRef = z.string().trim().min(1).max(80);

export const csvMappingSchema = z.object({
  name: columnRef,
  phone: columnRef,
  email: columnRef.optional(),
  company: columnRef.optional(),
  city: columnRef.optional(),
  notes: columnRef.optional(),
});

const csvCell = z.union([z.string(), z.number(), z.null()]);

export const importRowsSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mapping: csvMappingSchema,
  rows: z
    .array(z.record(z.string(), csvCell))
    .min(1, 'The file has no rows')
    .max(2000, 'Import at most 2000 rows at a time'),
  defaultSource: leadSourceSchema.default('csv_import'),
  assignTo: z.string().uuid().nullable().optional(),
});

export const WEBHOOK_EVENT_TYPES = ['lead.created', 'lead.assigned', 'lead.stage_changed'] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export const createWebhookSchema = z.object({
  url: z
    .string()
    .trim()
    .url('Enter a valid URL')
    .refine((value) => value.startsWith('https://'), 'Webhooks must use https'),
  eventTypes: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1, 'Choose at least one event'),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
export type DemoRequestInput = z.infer<typeof demoRequestSchema>;
export type ContactMessageInput = z.infer<typeof contactMessageSchema>;
export type OnboardingUpdateInput = z.infer<typeof onboardingUpdateSchema>;
export type PaginationInput = z.infer<typeof paginationSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
export type UpdateMemberStatusInput = z.infer<typeof updateMemberStatusSchema>;
export type RetentionUpdateInput = z.infer<typeof retentionUpdateSchema>;
export type CreateLeadInput = z.infer<typeof createLeadSchema>;
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;
export type LeadListQuery = z.infer<typeof leadListQuerySchema>;
export type LeadExportQuery = z.infer<typeof leadExportQuerySchema>;
export type AssignLeadInput = z.infer<typeof assignLeadSchema>;
export type MoveLeadStageInput = z.infer<typeof moveLeadStageSchema>;
export type LeadBoardQuery = z.infer<typeof leadBoardQuerySchema>;
export type LogActivityInput = z.infer<typeof logActivitySchema>;
export type ImportRowsInput = z.infer<typeof importRowsSchema>;
export type CreateWebhookInput = z.infer<typeof createWebhookSchema>;

// ------------------------------------------------------------------- Phase 3

const callOutcomeSchema = z.enum(LEAD_OUTCOMES);
const callDurationSchema = z.number().int().min(0).max(86_400);

export const createCallSchema = z
  .object({
    leadId: z.string().uuid(),
    direction: z.enum(CALL_DIRECTIONS).default('outbound'),
    source: z.enum(MANUAL_CALL_SOURCES).default('web_manual'),
    /** Stable id from the device so a retried wrap-up cannot create a second call. */
    clientCallId: z.string().trim().min(1).max(128).optional(),
    startedAt: isoDateTime,
    endedAt: isoDateTime.optional(),
    durationSeconds: callDurationSchema.default(0),
    outcome: callOutcomeSchema,
    disposition: blankToUndefined(MAX_CALL_DISPOSITION_LENGTH),
    notes: blankToUndefined(MAX_CALL_NOTE_LENGTH),
    nextFollowUpAt: isoDateTime.nullable().optional(),
  })
  .refine((value) => !value.endedAt || Date.parse(value.endedAt) >= Date.parse(value.startedAt), {
    message: 'The call cannot end before it starts',
    path: ['endedAt'],
  });

export const updateCallSchema = z.object({
  outcome: callOutcomeSchema.optional(),
  disposition: blankToNull(MAX_CALL_DISPOSITION_LENGTH),
  notes: blankToNull(MAX_CALL_NOTE_LENGTH),
  nextFollowUpAt: isoDateTime.nullable().optional(),
});

const callLogEntrySchema = z.object({
  clientCallId: z.string().trim().min(1).max(128),
  phone: z
    .string()
    .trim()
    .min(10)
    .max(20)
    .refine((value) => toIndianE164(value) !== null, 'Not an Indian mobile number'),
  direction: z.enum(CALL_DIRECTIONS),
  startedAt: isoDateTime,
  durationSeconds: callDurationSchema,
  outcome: callOutcomeSchema,
});

/**
 * Entries are intentionally loose at the batch level so one malformed row from a
 * device cannot discard the other 199. Each entry is parsed on its own.
 */
export const callLogSyncSchema = z.object({
  entries: z.array(z.unknown()).min(1).max(CALL_LOG_SYNC_MAX_ENTRIES),
});

export const callListQuerySchema = z.object({
  leadId: z.string().uuid().optional(),
  agentUserId: z.string().uuid().optional(),
  outcome: callOutcomeSchema.optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(['recent', 'oldest']).default('recent'),
});

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Enter a real date');

export const operationsQuerySchema = z
  .object({
    from: daySchema.optional(),
    to: daySchema.optional(),
    teamId: z.string().uuid().optional(),
    agentUserId: z.string().uuid().optional(),
    source: leadSourceSchema.optional(),
  })
  .refine((value) => !value.from || !value.to || Date.parse(value.from) <= Date.parse(value.to), {
    message: 'The end date must be on or after the start date',
    path: ['to'],
  })
  // The dashboard returns one point per day, so an unbounded range is an
  // unbounded response. A year is far more than any sales review needs.
  .refine(
    (value) =>
      !value.from || !value.to || Date.parse(value.to) - Date.parse(value.from) <= 366 * 86_400_000,
    { message: 'Choose a range of one year or less', path: ['to'] },
  );

export const registerPushTokenSchema = z.object({
  token: z.string().trim().min(16).max(4096),
  platform: z.literal('android'),
  deviceLabel: blankToUndefined(120),
});

export const unregisterPushTokenSchema = z.object({
  token: z.string().trim().min(16).max(4096),
});

export const mobileRefreshSchema = z.object({
  refreshToken: z.string().trim().min(20).max(200),
});

export const mobileLogoutSchema = z.object({
  refreshToken: z.string().trim().min(20).max(200).optional(),
});

export type CreateCallInput = z.infer<typeof createCallSchema>;
export type UpdateCallInput = z.infer<typeof updateCallSchema>;
export type CallLogEntryInput = z.infer<typeof callLogEntrySchema>;
export type CallLogSyncInput = z.infer<typeof callLogSyncSchema>;
export type CallListQuery = z.infer<typeof callListQuerySchema>;
export type OperationsQuery = z.infer<typeof operationsQuerySchema>;
export type RegisterPushTokenInput = z.infer<typeof registerPushTokenSchema>;

// ------------------------------------------------------------------- Phase 4D
export const followUpChannelSchema = z.enum(FOLLOW_UP_CHANNELS);

/**
 * The recipient is never part of the request: email goes to the lead's stored
 * address, so this endpoint cannot be used to send arbitrary mail.
 */
export const sendFollowUpSchema = z
  .object({
    leadId: z.string().uuid(),
    channel: followUpChannelSchema.default('email'),
    subject: blankToUndefined(160),
    body: z.string().trim().min(1, 'Write the message').max(2000),
  })
  .refine((value) => value.channel !== 'email' || Boolean(value.subject), {
    message: 'Add a subject line',
    path: ['subject'],
  });

export const followUpListQuerySchema = z.object({
  leadId: z.string().uuid().optional(),
  channel: followUpChannelSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const createCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Name the campaign').max(80),
  assignmentMode: z.enum(CAMPAIGN_ASSIGNMENT_MODES).default('round_robin'),
  stageId: z.string().uuid().optional(),
  source: leadSourceSchema.optional(),
  priority: leadPrioritySchema.optional(),
  maxLeads: z.coerce.number().int().min(1).max(CAMPAIGN_MAX_LEADS).default(100),
  agentIds: z
    .array(z.string().uuid())
    .min(1, 'Choose at least one agent')
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length, 'Choose each agent once'),
});

export const campaignActionSchema = z.object({
  action: z.enum(['start', 'pause', 'resume', 'complete']),
});

export type SendFollowUpInput = z.infer<typeof sendFollowUpSchema>;
export type FollowUpListQuery = z.infer<typeof followUpListQuerySchema>;
export type CreateCampaignInput = z.infer<typeof createCampaignSchema>;
export type CampaignActionInput = z.infer<typeof campaignActionSchema>;

// ------------------------------------------------------------------- Phase 4B
export const qaReviewSchema = z.object({
  score: z.coerce
    .number()
    .int('Use a whole number')
    .min(0, 'Score cannot be negative')
    .max(100, 'Score cannot exceed 100'),
  checklist: z
    .array(
      z.object({
        key: z.enum(QA_CHECKLIST_ITEM_KEYS),
        met: z.boolean(),
      }),
    )
    .length(
      QA_CHECKLIST_ITEM_KEYS.length,
      `Score all ${QA_CHECKLIST_ITEM_KEYS.length} checklist items`,
    )
    .refine(
      (items) => new Set(items.map((item) => item.key)).size === items.length,
      'Score each checklist item once',
    ),
  notes: blankToUndefined(4000),
});

export type QaReviewInput = z.infer<typeof qaReviewSchema>;

// ------------------------------------------------------------------- Phase 5A
export const createTaskSchema = z.object({
  leadId: z.string().uuid().optional(),
  title: z
    .string()
    .trim()
    .min(1, 'Write the task')
    .max(MAX_TASK_TITLE_LENGTH, `Use ${MAX_TASK_TITLE_LENGTH} characters or fewer`),
  notes: blankToUndefined(MAX_TASK_NOTES_LENGTH),
  dueAt: isoDateTime,
  priority: leadPrioritySchema.default('normal'),
  assignedUserId: z.string().uuid().optional(),
});

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1, 'Write the task').max(MAX_TASK_TITLE_LENGTH).optional(),
    notes: blankToNull(MAX_TASK_NOTES_LENGTH),
    dueAt: isoDateTime.optional(),
    priority: leadPrioritySchema.optional(),
    assignedUserId: z.string().uuid().optional(),
    status: z.enum(TASK_STATUSES).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Choose something to change' });

export const taskListQuerySchema = z.object({
  leadId: z.string().uuid().optional(),
  status: z.enum(TASK_STATUSES).optional(),
  assignedUserId: z.string().uuid().optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  limit: z.coerce.number().int().min(1).max(TASK_LIST_LIMIT).default(100),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;

export { callLogEntrySchema };

export { onboardingDataValues };

// ------------------------------------------------------------------- Phase 5B
export const createApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name the key')
    .max(MAX_API_KEY_NAME_LENGTH, `Use ${MAX_API_KEY_NAME_LENGTH} characters or fewer`),
  scopes: z
    .array(z.enum(API_KEY_SCOPES))
    .min(1, 'Choose at least one scope')
    .max(API_KEY_SCOPES.length)
    .refine((scopes) => new Set(scopes).size === scopes.length, 'Choose each scope once'),
  expiresInDays: z.coerce
    .number()
    .int()
    .min(1)
    .max(API_KEY_MAX_EXPIRY_DAYS, `Keys last at most ${API_KEY_MAX_EXPIRY_DAYS} days`)
    .default(API_KEY_DEFAULT_EXPIRY_DAYS),
});

export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;

// ------------------------------------------------------------------- Phase 5C
export const createErasureRequestSchema = z.object({
  leadId: z.string().uuid('Choose the lead whose data should be erased'),
  reason: z
    .string()
    .trim()
    .min(5, 'Explain why this request is being made')
    .max(MAX_ERASURE_REASON_LENGTH, `Use ${MAX_ERASURE_REASON_LENGTH} characters or fewer`),
});

export const rejectErasureRequestSchema = z.object({
  note: blankToUndefined(MAX_ERASURE_REASON_LENGTH),
});

export type CreateErasureRequestInput = z.infer<typeof createErasureRequestSchema>;
export type RejectErasureRequestInput = z.infer<typeof rejectErasureRequestSchema>;

// ------------------------------------------------------------------- Phase 6A
const leadFormConfig = {
  headline: blankToUndefined(MAX_LEAD_FORM_HEADLINE_LENGTH),
  description: blankToUndefined(MAX_LEAD_FORM_DESCRIPTION_LENGTH),
  successMessage: z
    .string()
    .trim()
    .min(1, 'Write the message a visitor sees after submitting')
    .max(MAX_LEAD_FORM_SUCCESS_MESSAGE_LENGTH),
  askCompany: z.boolean(),
  askCity: z.boolean(),
  askEmail: z.boolean(),
  askMessage: z.boolean(),
  isActive: z.boolean(),
  stageId: z.string().uuid().optional(),
  /** `null` sends every lead in unassigned; otherwise a teammate owns the form. */
  ownerUserId: z.string().uuid().nullable().optional(),
};

export const createLeadFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name the form')
    .max(MAX_LEAD_FORM_NAME_LENGTH, `Use ${MAX_LEAD_FORM_NAME_LENGTH} characters or fewer`),
  ...leadFormConfig,
  successMessage: leadFormConfig.successMessage.default(
    'Thank you. Our team will call you shortly.',
  ),
  askCompany: leadFormConfig.askCompany.default(true),
  askCity: leadFormConfig.askCity.default(true),
  askEmail: leadFormConfig.askEmail.default(true),
  askMessage: leadFormConfig.askMessage.default(true),
  isActive: leadFormConfig.isActive.default(true),
});

export const updateLeadFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name the form')
      .max(MAX_LEAD_FORM_NAME_LENGTH, `Use ${MAX_LEAD_FORM_NAME_LENGTH} characters or fewer`),
    ...leadFormConfig,
    // A blank headline is a request to remove it, not to keep the old one.
    headline: blankToNull(MAX_LEAD_FORM_HEADLINE_LENGTH),
    description: blankToNull(MAX_LEAD_FORM_DESCRIPTION_LENGTH),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export type CreateLeadFormInput = z.infer<typeof createLeadFormSchema>;
export type UpdateLeadFormInput = z.infer<typeof updateLeadFormSchema>;

/**
 * What a visitor's browser may send. The form decides which optional fields are
 * asked for; anything it did not ask for is ignored rather than rejected, so an
 * old cached snippet keeps working after an administrator hides a field.
 */
export const publicLeadFormSubmissionSchema = z.object({
  name: leadNameSchema,
  phone: leadPhoneSchema,
  email: optionalEmail,
  company: blankToUndefined(120),
  city: blankToUndefined(80),
  message: blankToUndefined(2000),
  /** Hidden from people; a bot fills it in and the submission is dropped. */
  website: z.string().max(200).optional(),
});

export type PublicLeadFormSubmissionInput = z.infer<typeof publicLeadFormSubmissionSchema>;

// ------------------------------------------------------------------- Phase 6B
const incentiveTierSchema = z.object({
  fromUnits: z.coerce.number().int().min(0).max(1_000_000),
  /** `null` only on the final slab: it stays open-ended. */
  toUnits: z.coerce.number().int().min(1).max(1_000_001).nullable(),
  ratePerUnitInr: z.coerce.number().min(0).max(INCENTIVE_MAX_RATE_PER_UNIT_INR),
});

const incentiveTiersSchema = z
  .array(incentiveTierSchema)
  .min(1, 'Add at least one slab')
  .max(MAX_INCENTIVE_TIERS, `Use at most ${MAX_INCENTIVE_TIERS} slabs`)
  .refine(
    tiersAreContiguous,
    'Slabs must start at 0, meet without gaps or overlaps, and the last one must stay open-ended',
  );

const incentiveCapSchema = z.coerce
  .number()
  .min(0)
  .max(INCENTIVE_MAX_CAP_INR)
  .nullable()
  .optional();

export const createIncentiveRuleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name the rule')
    .max(
      MAX_INCENTIVE_RULE_NAME_LENGTH,
      `Use ${MAX_INCENTIVE_RULE_NAME_LENGTH} characters or fewer`,
    ),
  description: blankToUndefined(MAX_INCENTIVE_RULE_DESCRIPTION_LENGTH),
  metric: z.enum(INCENTIVE_METRICS),
  tiers: incentiveTiersSchema,
  capInr: incentiveCapSchema,
  effectiveFrom: daySchema,
});

export const addIncentiveRuleVersionSchema = z.object({
  tiers: incentiveTiersSchema,
  capInr: incentiveCapSchema,
  effectiveFrom: daySchema,
});

export const updateIncentiveRuleSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name the rule')
      .max(
        MAX_INCENTIVE_RULE_NAME_LENGTH,
        `Use ${MAX_INCENTIVE_RULE_NAME_LENGTH} characters or fewer`,
      ),
    description: blankToNull(MAX_INCENTIVE_RULE_DESCRIPTION_LENGTH),
    isActive: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export const incentivePreviewQuerySchema = z
  .object({
    from: daySchema.optional(),
    to: daySchema.optional(),
  })
  .refine(
    (value) =>
      !value.from ||
      !value.to ||
      (Date.parse(value.from) <= Date.parse(value.to) &&
        (Date.parse(value.to) - Date.parse(value.from)) / 86_400_000 <= INCENTIVE_PREVIEW_MAX_DAYS),
    `Choose a range of up to ${INCENTIVE_PREVIEW_MAX_DAYS} days, starting before it ends`,
  );

export type CreateIncentiveRuleInput = z.infer<typeof createIncentiveRuleSchema>;
export type AddIncentiveRuleVersionInput = z.infer<typeof addIncentiveRuleVersionSchema>;
export type UpdateIncentiveRuleInput = z.infer<typeof updateIncentiveRuleSchema>;
export type IncentivePreviewQuery = z.infer<typeof incentivePreviewQuerySchema>;
