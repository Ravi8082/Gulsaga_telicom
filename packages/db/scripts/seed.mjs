// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// Seeds reference data (permissions, system roles, plans) and, outside production
// and only when VAANI_DEMO_PASSWORD is set, the two demo organizations used for
// local verification and screenshots.

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { hash } from '@node-rs/argon2';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // optional
}

let shared;
try {
  shared = await import('@vaani/shared');
} catch {
  console.error('Could not load @vaani/shared. Run `npm run build:packages` first.');
  process.exit(1);
}

const adminUrl = process.env.ADMIN_DATABASE_URL;
if (!adminUrl) {
  console.error('ADMIN_DATABASE_URL is required. Copy .env.example to .env first.');
  process.exit(1);
}

const PERMISSION_DESCRIPTIONS = {
  'org.view': 'View organization profile and settings',
  'org.manage': 'Change organization profile, working hours and defaults',
  'members.view': 'See teammates and their roles',
  'members.invite': 'Invite new teammates',
  'members.manage': 'Change roles, suspend or restore members',
  'roles.manage': 'Create and edit custom roles',
  'audit.view': 'Read the organization audit trail',
  'billing.view': 'View plan, usage and invoices',
  'billing.manage': 'Change plan, payment method and spending limits',
  'leads.view.own': 'Work leads assigned to you',
  'leads.view.team': 'View leads owned by your team',
  'leads.view.all': 'View every lead in the organization',
  'leads.assign': 'Assign and reassign leads',
  'leads.export': 'Export lead data',
  'follow_ups.send': 'Send follow-up email or messaging to a lead',
  'campaigns.manage': 'Create and run dialler campaigns',
  'calls.analyse': 'Transcribe calls and generate summaries',
  'qa.review': 'Review calls, transcripts and disputes',
  'reports.view': 'View operational reports',
  'integrations.manage': 'Connect and configure integrations',
  'api_keys.manage': 'Create and revoke API keys',
  'data.export': 'Request an organization data export',
  'data.delete': 'Request organization data deletion',
};

const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

// The demo logins are only created when the operator supplies this; the script never invents a
// password and never prints it.
const DEMO_PASSWORD = process.env.VAANI_DEMO_PASSWORD ?? '';

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function seedCore(client) {
  for (const permission of shared.ALL_PERMISSIONS) {
    await client.query(
      `INSERT INTO permissions (key, description) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description`,
      [permission, PERMISSION_DESCRIPTIONS[permission] ?? permission],
    );
  }

  for (const roleKey of shared.SYSTEM_ROLES) {
    await client.query(
      `INSERT INTO roles (key, name, is_system)
       SELECT $1, $2, true
       WHERE NOT EXISTS (SELECT 1 FROM roles WHERE organization_id IS NULL AND key = $1)`,
      [roleKey, shared.ROLE_LABELS[roleKey].en],
    );
  }

  const roles = await client.query('SELECT id, key FROM roles WHERE organization_id IS NULL');
  for (const role of roles.rows) {
    const permissions = shared.permissionsForRole(role.key);
    await client.query('DELETE FROM role_permissions WHERE role_id = $1', [role.id]);
    for (const permission of permissions) {
      await client.query('INSERT INTO role_permissions (role_id, permission_key) VALUES ($1, $2)', [
        role.id,
        permission,
      ]);
    }
  }

  for (const [index, plan] of shared.PLANS.entries()) {
    await client.query(
      `INSERT INTO subscription_plans (
         key, name, tagline, price_monthly_per_seat_inr, price_annual_per_seat_inr,
         min_seats, max_seats, ai_minutes_per_seat, whatsapp_messages_per_seat,
         storage_gb, api_access, sso, includes, highlighted, sort_order
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (key) DO UPDATE SET
         name = EXCLUDED.name,
         tagline = EXCLUDED.tagline,
         price_monthly_per_seat_inr = EXCLUDED.price_monthly_per_seat_inr,
         price_annual_per_seat_inr = EXCLUDED.price_annual_per_seat_inr,
         min_seats = EXCLUDED.min_seats,
         max_seats = EXCLUDED.max_seats,
         ai_minutes_per_seat = EXCLUDED.ai_minutes_per_seat,
         whatsapp_messages_per_seat = EXCLUDED.whatsapp_messages_per_seat,
         storage_gb = EXCLUDED.storage_gb,
         api_access = EXCLUDED.api_access,
         sso = EXCLUDED.sso,
         includes = EXCLUDED.includes,
         highlighted = EXCLUDED.highlighted,
         sort_order = EXCLUDED.sort_order`,
      [
        plan.key,
        plan.name,
        plan.tagline,
        plan.priceMonthlyPerSeatInr,
        plan.priceAnnualPerSeatInr,
        plan.limits.minSeats,
        plan.limits.maxSeats,
        plan.limits.aiMinutesPerSeat,
        plan.limits.whatsappMessagesPerSeat,
        plan.limits.storageGb,
        plan.limits.apiAccess,
        plan.limits.sso,
        JSON.stringify(plan.includes),
        plan.highlighted,
        index,
      ],
    );
  }
  console.log('seeded permissions, system roles and plans');
}

async function upsertDemoUser(client, fullName, email, locale = 'en') {
  const passwordHash = await hash(DEMO_PASSWORD, ARGON2_OPTIONS);
  const result = await client.query(
    `INSERT INTO users (email, password_hash, full_name, email_verified_at, locale)
     VALUES ($1, $2, $3, now(), $4)
     ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING id`,
    [email, passwordHash, fullName, locale],
  );
  return result.rows[0].id;
}

async function seedDemo(client, orgsAlreadyExisted) {
  const demoUsers = {
    demo: ['Devansh Mehta', 'demo@vaani.local'],
    priya: ['Priya Nair', 'priya@vaani.local'],
    arjun: ['Arjun Rao', 'arjun@vaani.local'],
    sara: ['Sara Khan', 'sara@vaani.local', 'hi'],
    rohit: ['Rohit Sharma', 'rohit@vaani.local'],
    meera: ['Meera Iyer', 'meera@vaani.local'],
    asha: ['Asha Verma', 'asha@vaani.local'],
  };

  const userIds = {};
  for (const [key, [name, email, locale]] of Object.entries(demoUsers)) {
    userIds[key] = await upsertDemoUser(client, name, email, locale ?? 'en');
  }

  const roleRows = await client.query('SELECT id, key FROM roles WHERE organization_id IS NULL');
  const roleIdByKey = Object.fromEntries(roleRows.rows.map((row) => [row.key, row.id]));

  const completeProgress = JSON.stringify({
    completed: [...shared.ONBOARDING_STEPS],
    skipped: [],
    pipelineStages: [...shared.DEFAULT_PIPELINE_STAGES],
    leadSource: 'website_form',
    notifications: {
      notifyTaskReminders: true,
      notifyCustomerReplies: true,
      notifyDailyDigest: true,
      quietHoursEnabled: false,
    },
  });
  const partialProgress = JSON.stringify({
    completed: ['verify_email', 'organization', 'business_profile'],
    skipped: ['invite_team'],
    pipelineStages: [],
    leadSource: null,
    notifications: null,
  });

  const meridian = await client.query(
    `INSERT INTO organizations (
       name, slug, business_type, team_size, timezone, working_hours,
       onboarding_progress, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [
      'Meridian Realty',
      'meridian-realty',
      'real_estate',
      '21_50',
      'Asia/Kolkata',
      JSON.stringify({ days: [1, 2, 3, 4, 5, 6], start: '09:30', end: '18:30' }),
      completeProgress,
      userIds.demo,
    ],
  );
  const meridianId = meridian.rows[0].id;

  const asha = await client.query(
    `INSERT INTO organizations (
       name, slug, business_type, team_size, timezone, working_hours,
       onboarding_progress, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [
      'Asha Coaching',
      'asha-coaching',
      'coaching',
      '6_20',
      'Asia/Kolkata',
      JSON.stringify({ days: [1, 2, 3, 4, 5], start: '10:00', end: '19:00' }),
      partialProgress,
      userIds.asha,
    ],
  );
  const ashaId = asha.rows[0].id;

  if (orgsAlreadyExisted) {
    console.log('demo organizations already present; refreshed users only');
    return;
  }

  const teams = {};
  for (const name of ['Property desk', 'NRI desk']) {
    const team = await client.query(
      'INSERT INTO teams (organization_id, name) VALUES ($1, $2) RETURNING id',
      [meridianId, name],
    );
    teams[name] = team.rows[0].id;
  }

  const memberships = [
    [meridianId, userIds.demo, 'owner', null],
    [meridianId, userIds.priya, 'manager', null],
    [meridianId, userIds.arjun, 'team_lead', teams['Property desk']],
    [meridianId, userIds.sara, 'agent', teams['Property desk']],
    [meridianId, userIds.rohit, 'agent', teams['NRI desk']],
    [meridianId, userIds.meera, 'qa_reviewer', null],
    [ashaId, userIds.asha, 'owner', null],
    [ashaId, userIds.demo, 'agent', null],
  ];
  for (const [orgId, userId, roleKey, teamId] of memberships) {
    await client.query(
      `INSERT INTO organization_members (
         organization_id, user_id, role_id, team_id, status, joined_at
       ) VALUES ($1,$2,$3,$4,'active', now() - interval '30 days')
       ON CONFLICT (organization_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id`,
      [orgId, userId, roleIdByKey[roleKey], teamId],
    );
  }

  const inviteToken = crypto.randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO invitations (
       organization_id, email, role_id, invited_by, token_hash, expires_at
     ) VALUES ($1, $2, $3, $4, $5, now() + interval '7 days')
     ON CONFLICT DO NOTHING`,
    [meridianId, 'kabir@example.com', roleIdByKey.agent, userIds.demo, sha256(inviteToken)],
  );

  for (const [orgId, planKey, seats] of [
    [meridianId, 'growth', 12],
    [ashaId, 'focus', 5],
  ]) {
    await client.query(
      `INSERT INTO subscriptions (organization_id, plan_key, status, seats, trial_ends_at)
       VALUES ($1,$2,'trialing',$3, now() + interval '11 days')
       ON CONFLICT (organization_id) DO NOTHING`,
      [orgId, planKey, seats],
    );
  }

  for (const orgId of [meridianId, ashaId]) {
    await client.query(
      `INSERT INTO data_retention_policies (organization_id, updated_by)
       VALUES ($1, $2) ON CONFLICT (organization_id) DO NOTHING`,
      [orgId, userIds.demo],
    );
  }

  const auditEvents = [
    ['organization.created', 'organization', meridianId, 'Organization created during onboarding'],
    ['member.invited', 'invitation', null, 'Invitation sent to kabir@example.com as Sales Agent'],
    ['member.role_changed', 'member', userIds.arjun, 'Arjun Rao promoted to Team Lead'],
    [
      'organization.updated',
      'organization',
      meridianId,
      'Working hours set to Mon–Sat, 09:30–18:30',
    ],
    ['auth.login', 'session', null, 'Signed in from a new browser'],
    ['auth.login', 'session', null, 'Signed in from the Android agent app'],
  ];
  for (const [index, [action, entityType, entityId, summary]] of auditEvents.entries()) {
    await client.query(
      `INSERT INTO audit_logs (
         organization_id, actor_user_id, actor_email, action, entity_type, entity_id, summary, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7, now() - ($8 || ' hours')::interval)`,
      [
        meridianId,
        userIds.demo,
        'demo@vaani.local',
        action,
        entityType,
        entityId,
        summary,
        String(index * 5 + 1),
      ],
    );
  }

  console.log('seeded demo organizations: Meridian Realty, Asha Coaching');
  console.log('demo sign-in: demo@vaani.local with the VAANI_DEMO_PASSWORD value you supplied');
}

/** Creates the default pipeline for an organization that does not have one yet. */
async function ensurePipeline(client, orgId, orgName) {
  const existing = await client.query(
    'SELECT id FROM pipelines WHERE organization_id = $1 AND is_default LIMIT 1',
    [orgId],
  );
  let pipelineId = existing.rows[0]?.id;

  if (!pipelineId) {
    const created = await client.query(
      `INSERT INTO pipelines (organization_id, name, is_default)
       VALUES ($1, 'Sales pipeline', true)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [orgId],
    );
    pipelineId = created.rows[0]?.id;
    if (!pipelineId) {
      const again = await client.query(
        'SELECT id FROM pipelines WHERE organization_id = $1 AND is_default LIMIT 1',
        [orgId],
      );
      pipelineId = again.rows[0].id;
    }
  }

  const stages = await client.query('SELECT id, key FROM pipeline_stages WHERE pipeline_id = $1', [
    pipelineId,
  ]);
  if (stages.rowCount === 0) {
    for (const stage of shared.DEFAULT_PIPELINE_STAGE_DEFS) {
      await client.query(
        `INSERT INTO pipeline_stages (organization_id, pipeline_id, key, name, position, category)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (pipeline_id, key) DO NOTHING`,
        [orgId, pipelineId, stage.key, stage.name, stage.position, stage.category],
      );
    }
    const reloaded = await client.query(
      'SELECT id, key FROM pipeline_stages WHERE pipeline_id = $1',
      [pipelineId],
    );
    return {
      pipelineId,
      stageIdByKey: Object.fromEntries(reloaded.rows.map((r) => [r.key, r.id])),
    };
  }

  return {
    pipelineId,
    stageIdByKey: Object.fromEntries(stages.rows.map((r) => [r.key, r.id])),
  };
}

const DEMO_LEADS = [
  {
    org: 'meridian-realty',
    name: 'Ananya Sharma',
    phone: '9820011223',
    city: 'Pune',
    company: null,
    source: 'meta_lead_ads',
    stage: 'new',
    owner: 'sara@vaani.local',
    team: 'Property desk',
    priority: 'high',
    valuePaise: 720000000,
    followUpHours: 3,
    notes: 'Asked about a 3BHK in Wakad. Budget 85L, loan pre-approved.',
  },
  {
    org: 'meridian-realty',
    name: 'Rohit Menon',
    phone: '9987334455',
    city: 'Mumbai',
    company: 'Menon Textiles',
    source: 'website_form',
    stage: 'contacted',
    owner: 'sara@vaani.local',
    team: 'Property desk',
    priority: 'normal',
    valuePaise: 1250000000,
    followUpHours: -2,
    notes: 'Comparing two projects. Wife decides; send the brochure before the fee card.',
  },
  {
    org: 'meridian-realty',
    name: 'Kavya Iyer',
    phone: '9004556677',
    city: 'Bengaluru',
    company: null,
    source: 'indiamart',
    stage: 'qualified',
    owner: 'rohit@vaani.local',
    team: 'NRI desk',
    priority: 'high',
    valuePaise: 2100000000,
    followUpHours: 26,
    notes: 'NRI buyer, wants a site visit video call on Saturday.',
  },
  {
    org: 'meridian-realty',
    name: 'Imran Qureshi',
    phone: '9711223344',
    city: 'Delhi',
    company: null,
    source: 'website_form',
    stage: 'new',
    owner: 'arjun@vaani.local',
    team: 'Property desk',
    priority: 'normal',
    valuePaise: null,
    followUpHours: 1,
    notes: null,
  },
  {
    org: 'meridian-realty',
    name: 'Neha Bansal',
    phone: '9811220099',
    city: 'Gurugram',
    company: 'Bansal Interiors',
    source: 'justdial',
    stage: 'proposal',
    owner: 'rohit@vaani.local',
    team: 'NRI desk',
    priority: 'high',
    valuePaise: 950000000,
    followUpHours: -30,
    notes: 'Proposal sent. Waiting on the society NOC.',
  },
  {
    org: 'meridian-realty',
    name: 'Vikram Desai',
    phone: '9922334455',
    city: 'Ahmedabad',
    company: null,
    source: 'manual',
    stage: 'won',
    owner: 'sara@vaani.local',
    team: 'Property desk',
    priority: 'normal',
    valuePaise: 640000000,
    followUpHours: null,
    notes: 'Booked 2BHK, token received.',
  },
  {
    org: 'meridian-realty',
    name: 'Farah Siddiqui',
    phone: '9877665544',
    city: 'Hyderabad',
    company: null,
    source: 'google_lead_forms',
    stage: 'lost',
    owner: 'rohit@vaani.local',
    team: 'NRI desk',
    priority: 'low',
    valuePaise: null,
    followUpHours: null,
    notes: 'Went with a builder closer to her office.',
  },
  {
    org: 'meridian-realty',
    name: 'Deepak Rawat',
    phone: '9833445566',
    city: 'Jaipur',
    company: null,
    source: 'csv_import',
    stage: 'new',
    owner: null,
    team: null,
    priority: 'normal',
    valuePaise: null,
    followUpHours: null,
    notes: null,
  },
  {
    org: 'asha-coaching',
    name: 'Pooja Rane',
    phone: '9845566778',
    city: 'Pune',
    company: null,
    source: 'website_form',
    stage: 'contacted',
    owner: 'asha@vaani.local',
    team: null,
    priority: 'normal',
    valuePaise: 4500000,
    followUpHours: 5,
    notes: 'Parent asked for the batch schedule and fee split.',
  },
  {
    org: 'asha-coaching',
    name: 'Sameer Joshi',
    phone: '9766554433',
    city: 'Pune',
    company: null,
    source: 'meta_lead_ads',
    stage: 'qualified',
    owner: 'asha@vaani.local',
    team: null,
    priority: 'high',
    valuePaise: 6000000,
    followUpHours: 48,
    notes: 'Weekend batch, wants a demo class.',
  },
];

const DEMO_ACTIVITIES = [
  {
    org: 'meridian-realty',
    lead: '9987334455',
    actor: 'sara@vaani.local',
    kind: 'call',
    outcome: 'callback',
    summary: 'Called. Wants the brochure and a call back on Friday at 11:00.',
    hoursAgo: 20,
    nextFollowUpHours: -2,
  },
  {
    org: 'meridian-realty',
    lead: '9987334455',
    actor: 'sara@vaani.local',
    kind: 'note',
    outcome: null,
    summary: 'Brochure sent on WhatsApp. Wife prefers the east-facing units.',
    hoursAgo: 18,
    nextFollowUpHours: null,
  },
  {
    org: 'meridian-realty',
    lead: '9004556677',
    actor: 'rohit@vaani.local',
    kind: 'call',
    outcome: 'interested',
    summary: 'Video call booked for Saturday 11:00 IST. Needs the payment plan.',
    hoursAgo: 6,
    nextFollowUpHours: 26,
  },
  {
    org: 'asha-coaching',
    lead: '9845566778',
    actor: 'asha@vaani.local',
    kind: 'whatsapp',
    outcome: null,
    summary: 'Sent the weekend batch schedule.',
    hoursAgo: 4,
    nextFollowUpHours: null,
  },
];

async function seedLeads(client) {
  const orgs = await client.query('SELECT id, slug FROM organizations ORDER BY created_at');
  const pipelines = new Map();
  for (const org of orgs.rows) {
    pipelines.set(org.slug, await ensurePipeline(client, org.id, org.slug));
  }

  const users = await client.query('SELECT id, email FROM users');
  const userIdByEmail = Object.fromEntries(users.rows.map((r) => [r.email, r.id]));
  const teams = await client.query('SELECT id, organization_id, name FROM teams');
  const teamId = (orgId, name) =>
    teams.rows.find((r) => r.organization_id === orgId && r.name === name)?.id ?? null;

  const orgIdBySlug = Object.fromEntries(orgs.rows.map((r) => [r.slug, r.id]));
  let inserted = 0;

  for (const lead of DEMO_LEADS) {
    const orgId = orgIdBySlug[lead.org];
    const pipeline = pipelines.get(lead.org);
    if (!orgId || !pipeline) continue;

    const e164 = `+91${lead.phone}`;
    const ownerId = lead.owner ? (userIdByEmail[lead.owner] ?? null) : null;
    const followUp = lead.followUpHours === null ? null : `${lead.followUpHours} hours`;

    const result = await client.query(
      `INSERT INTO leads (
         organization_id, name, phone, phone_e164, company, city, source, stage_id, status,
         priority, owner_user_id, team_id, value_paise, notes, next_follow_up_at,
         last_activity_at, last_outcome, created_by
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,
         CASE WHEN $9 = 'won' THEN 'won' WHEN $9 = 'lost' THEN 'lost' ELSE 'open' END,
         $10,$11,$12,$13,$14,
         CASE WHEN $15::text IS NULL THEN NULL ELSE now() + $15::interval END,
         now() - interval '2 days', NULL, $16
       )
       ON CONFLICT (organization_id, phone_e164) DO NOTHING
       RETURNING id`,
      [
        orgId,
        lead.name,
        lead.phone,
        e164,
        lead.company,
        lead.city,
        lead.source,
        pipeline.stageIdByKey[lead.stage] ?? pipeline.stageIdByKey.new,
        lead.stage,
        lead.priority,
        ownerId,
        lead.team ? teamId(orgId, lead.team) : null,
        lead.valuePaise,
        lead.notes,
        followUp,
        ownerId ?? userIdByEmail['demo@vaani.local'] ?? null,
      ],
    );
    if (result.rowCount) inserted += 1;
  }

  for (const activity of DEMO_ACTIVITIES) {
    const orgId = orgIdBySlug[activity.org];
    if (!orgId) continue;
    const lead = await client.query(
      'SELECT id FROM leads WHERE organization_id = $1 AND phone_e164 = $2',
      [orgId, `+91${activity.lead}`],
    );
    if (!lead.rowCount) continue;
    const leadId = lead.rows[0].id;

    const existing = await client.query(
      'SELECT 1 FROM lead_activities WHERE lead_id = $1 AND summary = $2',
      [leadId, activity.summary],
    );
    if (existing.rowCount) continue;

    const nextFollowUp =
      activity.nextFollowUpHours === null ? null : `${activity.nextFollowUpHours} hours`;

    await client.query(
      `INSERT INTO lead_activities (
         organization_id, lead_id, actor_user_id, kind, outcome, summary,
         next_follow_up_at, occurred_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,
         CASE WHEN $7::text IS NULL THEN NULL ELSE now() + $7::interval END,
         now() - make_interval(hours => $8)
       )`,
      [
        orgId,
        leadId,
        userIdByEmail[activity.actor] ?? null,
        activity.kind,
        activity.outcome,
        activity.summary,
        nextFollowUp,
        activity.hoursAgo,
      ],
    );

    await client.query(
      `UPDATE leads SET
         last_activity_at = now() - make_interval(hours => $2),
         last_outcome = COALESCE($3, last_outcome)
       WHERE id = $1`,
      [leadId, activity.hoursAgo, activity.outcome],
    );
  }

  if (inserted > 0) console.log(`seeded ${inserted} demo leads across ${pipelines.size} pipelines`);
  return inserted;
}

const DEMO_CALLS = [
  {
    lead: '9820011223',
    hoursAgo: 2,
    durationSeconds: 245,
    outcome: 'interested',
    disposition: 'Site visit',
    notes: 'Wakad site visit booked for Sunday 11:00. Send the floor plan.',
  },
  {
    lead: '9987334455',
    hoursAgo: 20,
    durationSeconds: 180,
    outcome: 'callback',
    disposition: 'Brochure',
    notes: 'Wants the brochure before Friday. Call back at 11:00.',
  },
  {
    lead: '9004556677',
    hoursAgo: 5,
    durationSeconds: 420,
    outcome: 'interested',
    disposition: 'Payment plan',
    notes: 'Needs the payment plan for the video call.',
  },
  {
    lead: '9711223344',
    hoursAgo: 3,
    durationSeconds: 0,
    outcome: 'no_answer',
    disposition: null,
    notes: null,
  },
  {
    lead: '9845566778',
    hoursAgo: 1,
    durationSeconds: 310,
    outcome: 'connected',
    disposition: 'Demo class',
    notes: 'Demo class confirmed for Saturday.',
  },
];

async function seedCalls(client) {
  const users = await client.query('SELECT id, email FROM users');
  const userIdByEmail = Object.fromEntries(users.rows.map((r) => [r.email, r.id]));
  let inserted = 0;

  for (const [index, call] of DEMO_CALLS.entries()) {
    const lead = await client.query(
      `SELECT l.id, l.organization_id, l.owner_user_id
       FROM leads l
       WHERE l.phone_e164 = $1
       ORDER BY l.created_at
       LIMIT 1`,
      [`+91${call.lead}`],
    );
    if (!lead.rowCount) continue;
    const row = lead.rows[0];
    const agentId = row.owner_user_id ?? userIdByEmail['demo@vaani.local'];
    if (!agentId) continue;

    const result = await client.query(
      `INSERT INTO calls (
         organization_id, lead_id, agent_user_id, direction, source, client_call_id,
         started_at, ended_at, duration_seconds, outcome, disposition, notes
       ) VALUES (
         $1,$2,$3,'outbound','android_call_log',$4,
         now() - make_interval(hours => $5),
         now() - make_interval(hours => $5) + make_interval(secs => $6),
         $6,$7,$8,$9
       )
       ON CONFLICT (organization_id, agent_user_id, client_call_id)
         WHERE client_call_id IS NOT NULL
       DO NOTHING`,
      [
        row.organization_id,
        row.id,
        agentId,
        `demo-call-${index + 1}`,
        call.hoursAgo,
        call.durationSeconds,
        call.outcome,
        call.disposition,
        call.notes,
      ],
    );
    if (result.rowCount) inserted += 1;
  }

  if (inserted > 0) console.log(`seeded ${inserted} demo calls`);
}

async function main() {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await seedCore(client);
    await client.query('COMMIT');

    const production = process.env.NODE_ENV === 'production';
    const demoAllowed = !production || process.argv.includes('--demo');
    if (!demoAllowed) {
      console.log('skipping demo data in production (pass --demo to override)');
      return;
    }
    if (DEMO_PASSWORD.length < 8) {
      console.log(
        'VAANI_DEMO_PASSWORD is unset: reference data only (permissions, system roles, plans). ' +
          'Set it to also seed the demo organizations, accounts, leads and calls.',
      );
      return;
    }

    const existing = await client.query(
      "SELECT 1 FROM organizations WHERE slug = 'meridian-realty'",
    );
    await client.query('BEGIN');
    await seedDemo(client, existing.rowCount > 0);
    await seedLeads(client);
    await seedCalls(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
