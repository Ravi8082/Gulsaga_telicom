// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// Weekly usage digest, read-only, aggregate only. It answers the question the Phase 3 gate
// actually asks — are real agents calling every day? — without printing a single lead, phone
// number or email address.
//
//   npm run usage:digest                     # last 7 days
//   npm run usage:digest -- --days 14        # the two-week gate window
//   npm run usage:digest -- --json           # machine-readable, for a cron mail or a chart
//
// Connects through ADMIN_DATABASE_URL because it spans every organization; the API never does.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // the environment can provide the URL instead
}

function flagValue(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const raw = process.argv[index + 1];
  const parsed = Number(raw);
  return Number.isInteger(parsed) ? parsed : fallback;
}

const days = Math.min(Math.max(flagValue('days', 7), 1), 90);
const json = process.argv.includes('--json');
// "Daily for two weeks" with a day of slack: 10 of 14. Scaled down for shorter windows.
const minDays = Math.min(Math.max(flagValue('min-days', Math.ceil((days * 10) / 14)), 1), days);

const url = process.env.ADMIN_DATABASE_URL;
if (!url) {
  console.error('ADMIN_DATABASE_URL is not set. Put it in .env first.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();

try {
  // The whole run is read-only at the database, not just by convention.
  await client.query('BEGIN READ ONLY');

  const orgRows = await client.query(
    `WITH bounds AS (
       SELECT now() - make_interval(days => $1::int) AS from_ts
     ),
     per_call AS (
       SELECT c.organization_id,
              count(*)::int AS calls,
              count(*) FILTER (WHERE c.direction = 'outbound')::int AS outbound,
              count(*) FILTER (
                WHERE c.outcome IN ('connected', 'interested', 'not_interested', 'callback')
              )::int AS connected,
              coalesce(sum(c.duration_seconds), 0)::bigint AS talk_seconds,
              count(DISTINCT c.agent_user_id)::int AS agents
       FROM calls c, bounds b
       WHERE c.started_at >= b.from_ts
       GROUP BY c.organization_id
     ),
     recordings AS (
       SELECT r.organization_id, count(*)::int AS recordings
       FROM call_recordings r
       JOIN calls c ON c.id = r.call_id
       CROSS JOIN bounds b
       WHERE c.started_at >= b.from_ts
       GROUP BY r.organization_id
     ),
     follow_ups AS (
       SELECT l.organization_id,
              count(*) FILTER (WHERE l.next_follow_up_at < now())::int AS overdue,
              count(*) FILTER (
                WHERE l.next_follow_up_at >= now()
                  AND l.next_follow_up_at < now() + interval '7 days'
              )::int AS due_week
       FROM leads l
       WHERE l.status = 'open' AND l.next_follow_up_at IS NOT NULL
       GROUP BY l.organization_id
     ),
     seats AS (
       SELECT m.organization_id, count(*)::int AS seats
       FROM organization_members m
       WHERE m.status = 'active'
       GROUP BY m.organization_id
     )
     SELECT o.name AS organization,
            o.slug,
            coalesce(s.seats, 0)::int AS seats,
            coalesce(pc.agents, 0)::int AS agents_calling,
            coalesce(pc.calls, 0)::int AS calls,
            coalesce(pc.outbound, 0)::int AS outbound,
            coalesce(pc.connected, 0)::int AS connected,
            coalesce(pc.talk_seconds, 0)::bigint AS talk_seconds,
            coalesce(r.recordings, 0)::int AS recordings,
            coalesce(f.overdue, 0)::int AS overdue_follow_ups,
            coalesce(f.due_week, 0)::int AS follow_ups_due_7d
     FROM organizations o
     LEFT JOIN seats s ON s.organization_id = o.id
     LEFT JOIN per_call pc ON pc.organization_id = o.id
     LEFT JOIN recordings r ON r.organization_id = o.id
     LEFT JOIN follow_ups f ON f.organization_id = o.id
     WHERE o.status = 'active'
     ORDER BY calls DESC, o.name`,
    [days],
  );

  const pilotResult = await client.query(
    `WITH bounds AS (
       SELECT now() - make_interval(days => $1::int) AS from_ts
     ),
     per_agent AS (
       SELECT c.organization_id,
              c.agent_user_id,
              count(DISTINCT (c.started_at AT TIME ZONE o.timezone)::date)::int AS call_days
       FROM calls c
       JOIN organizations o ON o.id = c.organization_id
       CROSS JOIN bounds b
       WHERE c.started_at >= b.from_ts
       GROUP BY c.organization_id, c.agent_user_id
     )
     SELECT count(*)::int AS agents_any_call,
            count(*) FILTER (WHERE call_days >= $2::int)::int AS agents_daily,
            (SELECT count(*)::int FROM calls) AS calls_ever,
            (SELECT to_char(min(started_at)::date, 'YYYY-MM-DD') FROM calls) AS first_call_date
     FROM per_agent`,
    [days, minDays],
  );

  await client.query('ROLLBACK');

  const pilot = pilotResult.rows[0];
  const totals = orgRows.rows.reduce(
    (sum, row) => ({
      calls: sum.calls + row.calls,
      connected: sum.connected + row.connected,
      agents: sum.agents + row.agents_calling,
      talkSeconds: sum.talkSeconds + Number(row.talk_seconds),
      recordings: sum.recordings + row.recordings,
    }),
    { calls: 0, connected: 0, agents: 0, talkSeconds: 0, recordings: 0 },
  );

  if (json) {
    console.log(
      JSON.stringify(
        {
          window_days: days,
          min_calling_days: minDays,
          organizations: orgRows.rows.map((row) => ({
            organization: row.organization,
            slug: row.slug,
            seats: row.seats,
            agents_calling: row.agents_calling,
            calls: row.calls,
            outbound: row.outbound,
            connected: row.connected,
            talk_minutes: Math.round(Number(row.talk_seconds) / 60),
            recordings: row.recordings,
            overdue_follow_ups: row.overdue_follow_ups,
            follow_ups_due_7d: row.follow_ups_due_7d,
          })),
          pilot: {
            agents_any_call: pilot.agents_any_call,
            agents_calling_daily: pilot.agents_daily,
            min_calling_days: minDays,
            calls_ever: pilot.calls_ever,
            first_call_date: pilot.first_call_date,
            gate_met: pilot.agents_daily >= 10 && days >= 14,
          },
        },
        null,
        2,
      ),
    );
  } else {
    const header = [
      'ORGANIZATION',
      'SLUG',
      'SEATS',
      'AGENTS',
      'CALLS',
      'OUT',
      'CONN%',
      'TALK_MIN',
      'REC',
      'OVERDUE',
      'DUE7D',
    ];
    const body = orgRows.rows.map((row) => [
      row.organization,
      row.slug,
      String(row.seats),
      String(row.agents_calling),
      String(row.calls),
      String(row.outbound),
      row.calls > 0 ? String(Math.round((row.connected / row.calls) * 100)) : '-',
      String(Math.round(Number(row.talk_seconds) / 60)),
      String(row.recordings),
      String(row.overdue_follow_ups),
      String(row.follow_ups_due_7d),
    ]);
    const widths = header.map((title, index) =>
      Math.max(title.length, ...body.map((cells) => cells[index].length)),
    );
    const line = (cells) =>
      console.log(
        cells
          .map((cell, index) => cell.padEnd(widths[index]))
          .join('  ')
          .trimEnd(),
      );

    console.log(
      `Vaani CRM usage, last ${days} day(s), all organizations (${new Intl.DateTimeFormat('en-CA').format(new Date())})`,
    );
    line(header);
    console.log(widths.map((width) => '-'.repeat(width)).join('  '));
    body.forEach(line);

    const connectionRate =
      totals.calls > 0 ? Math.round((totals.connected / totals.calls) * 100) : 0;
    console.log(
      `\nTotal: ${totals.calls} calls by ${totals.agents} agent(s), ${connectionRate}% connected, ` +
        `${Math.round(totals.talkSeconds / 60)} talk minute(s), ${totals.recordings} recording(s).`,
    );

    console.log(
      `\nPilot gate: 10 agents calling on at least ${minDays} of the last ${days} day(s).`,
    );
    console.log(`  agents with any call:  ${pilot.agents_any_call}`);
    console.log(`  agents calling daily:  ${pilot.agents_daily}`);
    console.log(
      `  calls ever recorded:   ${pilot.calls_ever}` +
        (pilot.first_call_date ? ` (since ${pilot.first_call_date})` : ''),
    );
    console.log(
      `  gate met:              ${pilot.agents_daily >= 10 && days >= 14 ? 'yes' : 'not yet'}`,
    );
    if (days < 14) {
      console.log('  (short window: the gate needs --days 14 before it can be met)');
    }
  }
} finally {
  await client.end();
}
