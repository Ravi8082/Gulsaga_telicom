// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import type { ZodTypeAny } from 'zod';
import {
  BUSINESS_TYPE_KEYS,
  BUSINESS_TYPE_LABELS,
  DEFAULT_TIMEZONE,
  PERMISSIONS,
  SUPPORTED_LOCALES,
  TEAM_SIZE_KEYS,
  TEAM_SIZE_LABELS,
  WORKING_DAYS,
  fullNameSchema,
  isValidTimeZone,
  passwordSchema,
  type BusinessType,
  type Locale,
  type OrganizationDetail,
  type TeamSizeBand,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { ApiKeysPanel } from '@/components/app/api-keys-panel';
import { DataProtectionPanel } from '@/components/app/data-protection-panel';
import { WebhookOutboxPanel, WebhooksPanel } from '@/components/app/webhooks-panel';
import { StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import {
  useOrganization,
  useRetention,
  useUpdateOrganization,
  useUpdateRetention,
} from '@/lib/org';
import { useSession, useUpdateProfile, useChangePassword } from '@/lib/session';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Karachi',
  'Asia/Dhaka',
  'Asia/Kathmandu',
  'Asia/Colombo',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
];

function firstIssue(schema: ZodTypeAny, value: string): string | undefined {
  const result = schema.safeParse(value);
  return result.success ? undefined : result.error.issues[0]?.message;
}

function Notice({ tone, children }: { tone: 'good' | 'bad'; children: ReactNode }) {
  return (
    <p
      role={tone === 'bad' ? 'alert' : 'status'}
      className={`mt-4 rounded-xl border px-4 py-3 text-sm leading-relaxed ${
        tone === 'good'
          ? 'border-accent/30 bg-accent/5 text-accent-strong'
          : 'border-danger/30 bg-danger/5 text-danger'
      }`}
    >
      {children}
    </p>
  );
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export default function SettingsPage() {
  const session = useSession();
  const org = useOrganization(Boolean(session.data?.activeOrganization));
  const canManageOrg = (session.data?.permissions ?? []).includes(PERMISSIONS.ORG_MANAGE);
  const canManageApiKeys = (session.data?.permissions ?? []).includes(PERMISSIONS.API_KEYS_MANAGE);
  const canManageIntegrations = (session.data?.permissions ?? []).includes(
    PERMISSIONS.INTEGRATIONS_MANAGE,
  );
  const permissions = session.data?.permissions ?? [];
  const canExport = permissions.includes(PERMISSIONS.DATA_EXPORT);
  const canDecideErasure = permissions.includes(PERMISSIONS.DATA_DELETE);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Your profile, your password, your workspace defaults, API keys, webhooks, data protection and how long customer data is kept."
      />

      <ProfilePanel />

      <PasswordPanel />

      {org.isPending ? (
        <StateLoading />
      ) : org.isError ? (
        <StateError error={org.error} onRetry={() => void org.refetch()} />
      ) : org.data ? (
        <>
          <OrganizationPanel detail={org.data} canManage={canManageOrg} />
          <WorkingHoursPanel detail={org.data} canManage={canManageOrg} />
        </>
      ) : null}

      <RetentionPanel canManage={canManageOrg} />

      {canManageApiKeys ? <ApiKeysPanel /> : null}

      {canManageIntegrations ? (
        <>
          <WebhooksPanel />
          <WebhookOutboxPanel />
        </>
      ) : null}

      {canExport ? <DataProtectionPanel canDecide={canDecideErasure} /> : null}

      <Panel title="Not in settings yet">
        <ul className="space-y-2 text-sm leading-relaxed text-muted">
          <li>· Two-factor authentication — planned for Phase 7 alongside SSO.</li>
          <li>
            · Push notifications — the device-token path is stored, but no Firebase project is
            configured.
          </li>
          <li>· Email and WhatsApp connector credentials — Phase 6.</li>
          <li>
            · Self-serve plan changes and invoices — Phase 7. Today plans are provisioned by us.
          </li>
        </ul>
      </Panel>
    </div>
  );
}

// ------------------------------------------------------------------ profile

function ProfilePanel() {
  const session = useSession();
  const update = useUpdateProfile();
  const user = session.data?.user;
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [locale, setLocale] = useState<Locale>(user?.locale ?? 'en');
  const [timezone, setTimezone] = useState(user?.timezone ?? DEFAULT_TIMEZONE);
  const [error, setError] = useState<string | null>(null);

  const dirty =
    !!user && (fullName !== user.fullName || locale !== user.locale || timezone !== user.timezone);

  function submit(event: FormEvent) {
    event.preventDefault();
    const nameIssue = firstIssue(fullNameSchema, fullName);
    if (nameIssue) {
      setError(nameIssue);
      return;
    }
    if (!isValidTimeZone(timezone)) {
      setError('Choose a valid IANA time zone, for example Asia/Kolkata.');
      return;
    }
    setError(null);
    update.mutate(
      { fullName: fullName.trim(), locale, timezone },
      {
        onSuccess: () => {
          document.cookie = `${LOCALE_COOKIE}=${locale};path=/;max-age=31536000;samesite=Lax`;
        },
      },
    );
  }

  return (
    <Panel
      title="Your profile"
      description="Signed in as an account in the identity pool; the same login can belong to several workspaces."
      actions={
        user ? (
          <span className="chip">{user.emailVerified ? 'verified' : 'email not verified'}</span>
        ) : null
      }
    >
      {!user ? (
        <StateLoading />
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-name" className="field-label">
                Full name
              </label>
              <input
                id="profile-name"
                className="input"
                value={fullName}
                maxLength={80}
                onChange={(event) => setFullName(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="profile-email" className="field-label">
                Email
              </label>
              <input id="profile-email" className="input" value={user.email} readOnly disabled />
              <p className="field-hint">
                Changing the login email needs a verified transfer flow — not built yet.
              </p>
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-locale" className="field-label">
                Language
              </label>
              <select
                id="profile-locale"
                className="select"
                value={locale}
                onChange={(event) => setLocale(event.target.value as Locale)}
              >
                {SUPPORTED_LOCALES.map((item) => (
                  <option key={item} value={item}>
                    {item === 'hi' ? 'हिन्दी' : 'English'}
                  </option>
                ))}
              </select>
              <p className="field-hint">
                Saved on your account and mirrored to a cookie so pages render in it before any
                script runs.
              </p>
            </div>
            <div>
              <label htmlFor="profile-timezone" className="field-label">
                Time zone
              </label>
              <input
                id="profile-timezone"
                className="input"
                list="tz-options"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
              />
              <datalist id="tz-options">
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </div>
          </div>

          {error ? <Notice tone="bad">{error}</Notice> : null}
          {update.isError ? (
            <Notice tone="bad">{messageOf(update.error, 'The profile could not be saved.')}</Notice>
          ) : null}
          {update.isSuccess && !dirty ? <Notice tone="good">Profile saved.</Notice> : null}

          <div className="flex items-center justify-end gap-3 border-t border-line pt-5">
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                setFullName(user.fullName);
                setLocale(user.locale);
                setTimezone(user.timezone);
                setError(null);
              }}
              disabled={!dirty}
            >
              Reset
            </button>
            <button
              type="submit"
              disabled={update.isPending || !dirty}
              className="btn-primary btn-sm"
            >
              {update.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Save profile
            </button>
          </div>
        </form>
      )}
    </Panel>
  );
}

// ----------------------------------------------------------------- password

function PasswordPanel() {
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const issue = firstIssue(passwordSchema, next);
    if (issue) {
      setError(issue);
      return;
    }
    if (next !== confirm) {
      setError('The two new passwords do not match.');
      return;
    }
    setError(null);
    change.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: () => {
          setCurrent('');
          setNext('');
          setConfirm('');
        },
      },
    );
  }

  return (
    <Panel
      title="Password"
      description="At least twelve characters with a letter and a number. Stored with argon2id; we cannot read it back."
    >
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-3">
          <div>
            <label htmlFor="pw-current" className="field-label">
              Current password
            </label>
            <input
              id="pw-current"
              type="password"
              className="input"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="pw-next" className="field-label">
              New password
            </label>
            <input
              id="pw-next"
              type="password"
              className="input"
              autoComplete="new-password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="pw-confirm" className="field-label">
              Repeat new password
            </label>
            <input
              id="pw-confirm"
              type="password"
              className="input"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              required
            />
          </div>
        </div>

        {error ? <Notice tone="bad">{error}</Notice> : null}
        {change.isError ? (
          <Notice tone="bad">
            {messageOf(change.error, 'The password could not be changed.')}
          </Notice>
        ) : null}
        {change.isSuccess ? (
          <Notice tone="good">
            Password changed. Every other session was signed out; this one keeps working until the
            refresh token rotates.
          </Notice>
        ) : null}

        <div className="flex justify-end border-t border-line pt-5">
          <button
            type="submit"
            disabled={change.isPending || current.length === 0 || next.length === 0}
            className="btn-primary btn-sm"
          >
            {change.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            Change password
          </button>
        </div>
      </form>
    </Panel>
  );
}

// ------------------------------------------------------------ organization

function OrganizationPanel({
  detail,
  canManage,
}: {
  detail: OrganizationDetail;
  canManage: boolean;
}) {
  const update = useUpdateOrganization();
  const [name, setName] = useState(detail.name);
  const [businessType, setBusinessType] = useState<string>(detail.businessType);
  const [teamSize, setTeamSize] = useState<string>(detail.teamSize);
  const [timezone, setTimezone] = useState(detail.timezone);
  const [saved, setSaved] = useState(false);

  const dirty =
    name !== detail.name ||
    businessType !== detail.businessType ||
    teamSize !== detail.teamSize ||
    timezone !== detail.timezone;

  function submit(event: FormEvent) {
    event.preventDefault();
    const issue = firstIssue(fullNameSchema, name);
    if (issue) {
      setSaved(false);
      return;
    }
    setSaved(false);
    update.mutate(
      {
        name: name.trim(),
        businessType: businessType as BusinessType,
        teamSize: teamSize as TeamSizeBand,
        timezone,
      },
      { onSuccess: () => setSaved(true) },
    );
  }

  return (
    <Panel
      title="Workspace"
      description={`Address ${detail.slug}. Created ${new Date(detail.createdAt).toLocaleDateString('en-IN')}.`}
    >
      {!canManage ? (
        <Notice tone="bad">
          You need the Manage organization permission to edit these fields. Your role can still see
          them.
        </Notice>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="org-name" className="field-label">
                Organization name
              </label>
              <input
                id="org-name"
                className="input"
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
              />
              <p className="field-hint">The address slug never changes when you rename.</p>
            </div>
            <div>
              <label htmlFor="org-tz" className="field-label">
                Workspace time zone
              </label>
              <input
                id="org-tz"
                className="input"
                list="tz-options-org"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
              />
              <datalist id="tz-options-org">
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </div>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="org-type" className="field-label">
                Business type
              </label>
              <select
                id="org-type"
                className="select"
                value={businessType}
                onChange={(event) => setBusinessType(event.target.value)}
              >
                {BUSINESS_TYPE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {BUSINESS_TYPE_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="org-size" className="field-label">
                Team size
              </label>
              <select
                id="org-size"
                className="select"
                value={teamSize}
                onChange={(event) => setTeamSize(event.target.value)}
              >
                {TEAM_SIZE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {TEAM_SIZE_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {update.isError ? (
            <Notice tone="bad">
              {messageOf(update.error, 'The workspace could not be saved.')}
            </Notice>
          ) : null}
          {saved ? (
            <Notice tone="good">Workspace saved and written to the audit log.</Notice>
          ) : null}

          <div className="flex justify-end border-t border-line pt-5">
            <button
              type="submit"
              disabled={update.isPending || !dirty}
              className="btn-primary btn-sm"
            >
              {update.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Save workspace
            </button>
          </div>
        </form>
      )}
    </Panel>
  );
}

function WorkingHoursPanel({
  detail,
  canManage,
}: {
  detail: OrganizationDetail;
  canManage: boolean;
}) {
  const update = useUpdateOrganization();
  const hours = detail.workingHours;
  const [days, setDays] = useState<number[]>(hours?.days ?? [1, 2, 3, 4, 5]);
  const [start, setStart] = useState(hours?.start ?? '09:30');
  const [end, setEnd] = useState(hours?.end ?? '18:30');
  const [saved, setSaved] = useState(false);

  const invalid = days.length === 0 || start >= end;

  return (
    <Panel
      title="Working hours"
      description="Used for My Day ordering, quiet hours and reporting cut-offs. Push and email reminders are not built yet."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSaved(false);
          update.mutate(
            {
              workingHours: {
                days: [...days].sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)),
                start,
                end,
              },
            },
            { onSuccess: () => setSaved(true) },
          );
        }}
        className="space-y-5"
      >
        <div>
          <span className="field-label">Working days</span>
          <div className="flex flex-wrap gap-2">
            {WORKING_DAYS.map((day) => {
              const on = days.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  disabled={!canManage}
                  aria-pressed={on}
                  onClick={() =>
                    setDays((prev) =>
                      prev.includes(day.value)
                        ? prev.filter((item) => item !== day.value)
                        : [...prev, day.value],
                    )
                  }
                  className={`btn btn-sm ${on ? 'border-transparent bg-accent text-accent-ink' : 'border-line text-muted'}`}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="wh-start" className="field-label">
              Day starts
            </label>
            <input
              id="wh-start"
              type="time"
              className="input"
              disabled={!canManage}
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="wh-end" className="field-label">
              Day ends
            </label>
            <input
              id="wh-end"
              type="time"
              className="input"
              disabled={!canManage}
              value={end}
              onChange={(event) => setEnd(event.target.value)}
            />
          </div>
        </div>
        <p className="text-sm text-muted">
          Currently stored:{' '}
          <span className="text-ink">
            {hours
              ? `${hours.days
                  .map((day) => WORKING_DAYS.find((item) => item.value === day)?.label ?? day)
                  .join(', ')} · ${hours.start}–${hours.end} (${detail.timezone})`
              : 'nothing set — the defaults above are only applied once you save.'}
          </span>
        </p>

        {update.isError ? (
          <Notice tone="bad">{messageOf(update.error, 'Working hours could not be saved.')}</Notice>
        ) : null}
        {saved ? <Notice tone="good">Working hours saved.</Notice> : null}

        {canManage ? (
          <div className="flex justify-end border-t border-line pt-5">
            <button
              type="submit"
              disabled={update.isPending || invalid}
              className="btn-primary btn-sm"
            >
              {update.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Save working hours
            </button>
          </div>
        ) : null}
      </form>
    </Panel>
  );
}

// --------------------------------------------------------------- retention

function RetentionPanel({ canManage }: { canManage: boolean }) {
  const retention = useRetention();
  const update = useUpdateRetention();
  const [form, setForm] = useState<{
    recordingDays: string;
    transcriptDays: string;
    messageDays: string;
    leadDays: string;
  } | null>(null);
  const [saved, setSaved] = useState(false);

  if (retention.isPending) {
    return (
      <Panel title="Data retention">
        <StateLoading />
      </Panel>
    );
  }
  if (retention.isError) {
    return (
      <Panel title="Data retention">
        <StateError error={retention.error} onRetry={() => void retention.refetch()} />
      </Panel>
    );
  }

  const row = retention.data;
  const values = form ?? {
    recordingDays: String(row?.recordingDays ?? 90),
    transcriptDays: String(row?.transcriptDays ?? 180),
    messageDays: String(row?.messageDays ?? 365),
    leadDays: row?.leadDays == null ? '' : String(row.leadDays),
  };

  const numbers = {
    recordingDays: Number(values.recordingDays),
    transcriptDays: Number(values.transcriptDays),
    messageDays: Number(values.messageDays),
  };
  const leadDays = values.leadDays.trim().length === 0 ? null : Number(values.leadDays);
  const valid =
    Object.values(numbers).every((n) => Number.isInteger(n) && n >= 1 && n <= 3650) &&
    (leadDays === null || (Number.isInteger(leadDays) && leadDays >= 30 && leadDays <= 3650));

  return (
    <Panel
      title="Data retention"
      description="How long call recordings, transcripts and messages are kept. Shorter is safer; a scheduled sweep enforces all three windows, and a deleted transcript removes its derived summary too."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSaved(false);
          update.mutate({ ...numbers, leadDays }, { onSuccess: () => setSaved(true) });
        }}
        className="space-y-5"
      >
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <NumberField
            id="ret-recordings"
            label="Call recordings (days)"
            value={values.recordingDays}
            disabled={!canManage}
            onChange={(value) => {
              setSaved(false);
              setForm({ ...values, recordingDays: value });
            }}
          />
          <NumberField
            id="ret-transcripts"
            label="Transcripts (days)"
            value={values.transcriptDays}
            disabled={!canManage}
            onChange={(value) => {
              setSaved(false);
              setForm({ ...values, transcriptDays: value });
            }}
          />
          <NumberField
            id="ret-messages"
            label="Chat messages (days)"
            value={values.messageDays}
            disabled={!canManage}
            onChange={(value) => {
              setSaved(false);
              setForm({ ...values, messageDays: value });
            }}
          />
          <NumberField
            id="ret-leads"
            label="Closed leads (days, blank keeps them)"
            value={values.leadDays}
            disabled={!canManage}
            onChange={(value) => {
              setSaved(false);
              setForm({ ...values, leadDays: value });
            }}
          />
        </div>

        {!valid ? (
          <Notice tone="bad">Use whole days: 1–3650, and 30 or more for closed leads.</Notice>
        ) : null}
        {!canManage ? (
          <Notice tone="bad">Your role can view the policy but not change it.</Notice>
        ) : null}
        {update.isError ? (
          <Notice tone="bad">
            {messageOf(update.error, 'The retention policy could not be saved.')}
          </Notice>
        ) : null}
        {saved ? (
          <Notice tone="good">Retention saved. The change is in the audit log.</Notice>
        ) : null}

        {row ? (
          <p className="text-xs text-muted">
            Last updated {new Date(row.updatedAt).toLocaleString('en-IN')}.
          </p>
        ) : null}

        {canManage ? (
          <div className="flex justify-end border-t border-line pt-5">
            <button
              type="submit"
              disabled={update.isPending || !valid}
              className="btn-primary btn-sm"
            >
              {update.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Save retention
            </button>
          </div>
        ) : null}
      </form>
    </Panel>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <input
        id={id}
        type="number"
        min={1}
        max={3650}
        className="input"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
