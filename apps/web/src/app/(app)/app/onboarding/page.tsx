// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { CheckCircle2, CircleDashed, Loader2, MinusCircle, Plus, X } from 'lucide-react';
import {
  ASSIGNABLE_ROLES,
  BUSINESS_TYPE_KEYS,
  BUSINESS_TYPE_LABELS,
  DEFAULT_PIPELINE_STAGES,
  DEFAULT_TIMEZONE,
  LEAD_SOURCE_KEYS,
  LEAD_SOURCE_LABELS,
  ONBOARDING_STEPS,
  ONBOARDING_STEP_COPY,
  ROLE_LABELS,
  TEAM_SIZE_KEYS,
  TEAM_SIZE_LABELS,
  WORKING_DAYS,
  firstIncompleteStep,
  isStepTerminal,
  isValidTimeZone,
  onboardingPercent,
  translate,
  type BusinessType,
  type CreateOrganizationInput,
  type LeadSourceKey,
  type OnboardingStep,
  type OrganizationDetail,
  type SystemRole,
  type TeamSizeBand,
} from '@vaani/shared';
import { ApiError, authPost } from '@/lib/api';
import {
  useCreateOrganization,
  useInviteMember,
  useInvitations,
  useOrganization,
  useRevokeInvitation,
  useUpdateOnboarding,
} from '@/lib/org';
import { useSession } from '@/lib/session';
import { useClientLocale } from '@/lib/use-client-locale';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateError, StateLoading } from '@/components/app/state';

type Action = 'complete' | 'skip';

const LAST_STEP: OnboardingStep = 'privacy_settings';

interface Wizard {
  detail: OrganizationDetail;
  email: string;
  emailVerified: boolean;
  busy: boolean;
  submit: (action: Action, data?: Record<string, unknown>) => void;
  back: () => void;
  hasBack: boolean;
}

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1').replace(
  /\/$/,
  '',
);
const showMailboxHint = (process.env.NEXT_PUBLIC_NODE_ENV ?? 'development') !== 'production';

export default function OnboardingPage() {
  const locale = useClientLocale();
  const router = useRouter();
  const session = useSession();
  const hasOrg = Boolean(session.data?.activeOrganization);
  const org = useOrganization(hasOrg);
  const update = useUpdateOnboarding();
  const [picked, setPicked] = useState<OnboardingStep | null>(null);

  if (session.isPending || (hasOrg && org.isPending)) return <StateLoading />;
  if (session.isError || !session.data) {
    return <StateError error={session.error} onRetry={() => void session.refetch()} />;
  }
  if (!session.data.activeOrganization) return <CreateWorkspace />;
  if (org.isError) return <StateError error={org.error} onRetry={() => void org.refetch()} />;

  const detail = org.data;
  if (!detail) return <StateError error={org.error ?? 'Your workspace could not be loaded.'} />;

  const progress = detail.onboarding;
  const current = picked ?? firstIncompleteStep(progress) ?? LAST_STEP;
  const index = ONBOARDING_STEPS.indexOf(current);
  const copy = ONBOARDING_STEP_COPY[current];
  const percent = onboardingPercent(progress);

  const submit = (action: Action, data?: Record<string, unknown>) => {
    update.mutate(
      { step: current, action, data },
      {
        onSuccess: (next) => {
          for (let i = index + 1; i < ONBOARDING_STEPS.length; i += 1) {
            const candidate = ONBOARDING_STEPS[i];
            if (!candidate) break;
            if (!isStepTerminal(next.onboarding, candidate)) {
              setPicked(candidate);
              return;
            }
          }
          const earliest = firstIncompleteStep(next.onboarding);
          if (earliest) {
            setPicked(earliest);
            return;
          }
          setPicked(null);
          router.push('/app');
        },
      },
    );
  };

  const wizard: Wizard = {
    detail,
    email: session.data.user.email,
    emailVerified: session.data.user.emailVerified,
    busy: update.isPending,
    submit,
    back: () => {
      const previous = ONBOARDING_STEPS[index - 1];
      if (previous) setPicked(previous);
    },
    hasBack: index > 0,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={translate(locale, 'app.setupProgress')}
        description="Ten short steps. Five are optional and every one can be changed later from settings."
        actions={
          <span className="chip">
            {percent}%<span className="normal-case tracking-normal">done</span>
          </span>
        }
      />

      <div className="h-1.5 overflow-hidden rounded-full bg-ink/10">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-500"
          style={{ width: `${percent}%` }}
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      </div>

      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {ONBOARDING_STEPS.map((step, i) => {
          const terminal = isStepTerminal(progress, step);
          const done = progress.completed.includes(step);
          const isCurrent = step === current;
          const Icon = done ? CheckCircle2 : terminal ? MinusCircle : CircleDashed;
          return (
            <li key={step}>
              <button
                type="button"
                onClick={() => setPicked(step)}
                aria-current={isCurrent ? 'step' : undefined}
                className={`flex w-full items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  isCurrent
                    ? 'border-accent bg-accent/5'
                    : 'border-line bg-raised/60 hover:border-ink/30'
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    done ? 'text-accent' : terminal ? 'text-muted' : 'text-line'
                  }`}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-muted">
                    {String(i + 1).padStart(2, '0')}
                    {ONBOARDING_STEP_COPY[step].optional ? ' · optional' : ''}
                  </span>
                  <span className="mt-0.5 block truncate text-sm font-medium text-ink">
                    {copyTitle(step)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Panel title={copy.title} description={copy.description}>
          <StepBody key={current} step={current} wizard={wizard} />
          {update.isError ? <ErrorNote error={update.error} /> : null}
        </Panel>

        <aside className="card-surface space-y-4 p-5 text-sm leading-relaxed text-muted">
          <div>
            <h2 className="font-display text-lg text-ink">Where your workspace stands</h2>
            <dl className="mt-3 space-y-2">
              <Definition label="Workspace" value={detail.name} />
              <Definition label="Address" value={detail.slug} />
              <Definition label="Time zone" value={detail.timezone} />
            </dl>
          </div>
          <p>
            Live today: accounts, roles, organization settings, the audit trail, leads, the Android
            call queue, dashboards, follow-up email, campaigns and QA scorecards.
          </p>
          <p>
            Questions? Read the{' '}
            <Link href="/help" className="link-quiet">
              help centre
            </Link>{' '}
            or{' '}
            <Link href="/contact" className="link-quiet">
              contact us
            </Link>
            .
          </p>
        </aside>
      </div>
    </div>
  );
}

function copyTitle(step: OnboardingStep): string {
  return ONBOARDING_STEP_COPY[step].title;
}

function Definition({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-xs uppercase tracking-[0.12em]">{label}</dt>
      <dd className="truncate text-right text-ink">{value}</dd>
    </div>
  );
}

function StepBody({ step, wizard }: { step: OnboardingStep; wizard: Wizard }) {
  switch (step) {
    case 'verify_email':
      return <VerifyEmailStep wizard={wizard} />;
    case 'organization':
      return <OrganizationStep wizard={wizard} />;
    case 'business_profile':
      return <BusinessProfileStep wizard={wizard} />;
    case 'invite_team':
      return <InviteTeamStep wizard={wizard} />;
    case 'pipeline':
      return <PipelineStep wizard={wizard} />;
    case 'working_hours':
      return <WorkingHoursStep wizard={wizard} />;
    case 'lead_source':
      return <LeadSourceStep wizard={wizard} />;
    case 'email_integration':
      return <EmailStep wizard={wizard} />;
    case 'import_leads':
      return <ImportStep wizard={wizard} />;
    case 'privacy_settings':
      return <PrivacyStep wizard={wizard} />;
    default:
      return null;
  }
}

function StepFooter({
  busy,
  optional,
  hasBack,
  onBack,
  onSkip,
  primaryLabel = 'Save and continue',
  primaryType = 'submit',
  onPrimary,
  disabled,
}: {
  busy: boolean;
  optional: boolean;
  hasBack: boolean;
  onBack: () => void;
  onSkip: () => void;
  primaryLabel?: string;
  primaryType?: 'submit' | 'button';
  onPrimary?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
      {hasBack ? (
        <button type="button" onClick={onBack} className="btn-ghost btn-sm">
          Back
        </button>
      ) : (
        <span />
      )}
      <div className="flex flex-wrap items-center gap-3">
        {optional ? (
          <button type="button" onClick={onSkip} className="btn-secondary btn-sm">
            Skip for now
          </button>
        ) : null}
        <button
          type={primaryType}
          onClick={primaryType === 'button' ? onPrimary : undefined}
          disabled={busy || disabled}
          className="btn-primary btn-sm"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {primaryLabel}
        </button>
      </div>
    </div>
  );
}

function ErrorNote({ error }: { error: unknown }) {
  const isApiError = error instanceof ApiError;
  const message = isApiError
    ? error.message
    : typeof error === 'string'
      ? error
      : 'Something went wrong. Try again.';
  const fields = isApiError ? Object.entries(error.details ?? {}) : [];
  return (
    <div
      role="alert"
      className="mt-5 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
    >
      <p>{message}</p>
      {fields.length > 0 ? (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs">
          {fields.map(([field, messages]) => (
            <li key={field}>
              <span className="font-semibold">{field}</span>: {messages.join(', ')}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="field-label">
        {label}
      </label>
      {children}
      {error ? (
        <p className="field-error">{error}</p>
      ) : hint ? (
        <p className="field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

function StatusNote({ tone, children }: { tone: 'good' | 'plain'; children: ReactNode }) {
  return (
    <p
      role="status"
      className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${
        tone === 'good'
          ? 'border-accent/30 bg-accent/5 text-accent-strong'
          : 'border-line bg-paper/60 text-muted'
      }`}
    >
      {children}
    </p>
  );
}

function Toggle({
  id,
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  id: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-line bg-paper/60 p-4">
      <SwitchPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        className="mt-0.5 h-6 w-11 shrink-0 rounded-full bg-ink/20 transition data-[state=checked]:bg-accent"
      >
        <SwitchPrimitive.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-paper shadow transition-transform data-[state=checked]:translate-x-[1.375rem]" />
      </SwitchPrimitive.Root>
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-medium text-ink">{label}</span>
        {hint ? (
          <span className="mt-1 block text-xs leading-relaxed text-muted">{hint}</span>
        ) : null}
      </label>
    </div>
  );
}

// ------------------------------------------------------------------- step 1

function VerifyEmailStep({ wizard }: { wizard: Wizard }) {
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function resend() {
    setSending(true);
    setError(null);
    try {
      await authPost<void>('/auth/resend-verification', { email: wizard.email });
      setNotice(`A fresh link is on its way to ${wizard.email}.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not send a new link.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      {wizard.emailVerified ? (
        <StatusNote tone="good">
          {wizard.email} is verified. Verification also protects password recovery and invitation
          acceptance.
        </StatusNote>
      ) : (
        <>
          <StatusNote tone="plain">
            We sent a verification link to <span className="text-ink">{wizard.email}</span>. This
            step stays blocked until the link is used — the API rejects it otherwise.
          </StatusNote>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={resend}
              disabled={sending}
              className="btn-secondary btn-sm"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              Send the link again
            </button>
          </div>
          {showMailboxHint ? (
            <p className="text-xs leading-relaxed text-muted">
              Local development: the file mail transport writes messages you can read at{' '}
              <a href={`${API_BASE}/public/dev-mailbox`} className="link-quiet break-all">
                {API_BASE}/public/dev-mailbox
              </a>
              .
            </p>
          ) : null}
        </>
      )}
      {notice ? <StatusNote tone="good">{notice}</StatusNote> : null}
      {error ? <ErrorNote error={error} /> : null}

      <StepFooter
        busy={wizard.busy}
        optional={false}
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
        primaryLabel={wizard.emailVerified ? 'Continue' : 'I have verified it'}
        primaryType="button"
        onPrimary={() => wizard.submit('complete')}
      />
    </div>
  );
}

// ------------------------------------------------------------------- step 2

function OrganizationStep({ wizard }: { wizard: Wizard }) {
  return (
    <div className="space-y-5">
      <StatusNote tone="good">
        <span className="text-ink">{wizard.detail.name}</span> exists at address{' '}
        <span className="text-ink">{wizard.detail.slug}</span>. Creating a workspace automatically
        marks email verification and this step as complete, and opens a fourteen-day trial of the
        Growth plan provisioned by hand during the pilot.
      </StatusNote>
      <p className="text-sm leading-relaxed text-muted">
        Renaming the workspace keeps the same address — change it later from{' '}
        <Link href="/app/settings" className="link-quiet">
          settings
        </Link>
        .
      </p>
      <StepFooter
        busy={wizard.busy}
        optional={false}
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
        primaryLabel="Continue"
        primaryType="button"
        onPrimary={() => wizard.submit('complete')}
      />
    </div>
  );
}

// --------------------------------------------------------------- create org

function CreateWorkspace() {
  const locale = useClientLocale();
  const create = useCreateOrganization();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('real_estate');
  const [teamSize, setTeamSize] = useState<TeamSizeBand>('6_20');
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);

  const session = useSession();
  const emailVerified = session.data?.user.emailVerified ?? false;

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmedSlug = slug.trim().toLowerCase();
    const input: CreateOrganizationInput = {
      name: name.trim(),
      businessType,
      teamSize,
      timezone,
      ...(trimmedSlug.length > 0 ? { slug: trimmedSlug } : {}),
    };
    create.mutate(input);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={translate(locale, 'app.createOrg')}
        description="A workspace holds your team, leads and audit trail. Nothing is shared between workspaces — row-level security enforces it in the database."
      />
      <Panel title="Workspace details">
        <form onSubmit={submit} className="space-y-5" noValidate>
          <Field
            label="Organization name"
            htmlFor="org-name"
            hint="Letters, numbers and common punctuation."
          >
            <input
              id="org-name"
              className="input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Northline Estates"
              required
            />
          </Field>
          <Field
            label="Address slug"
            htmlFor="org-slug"
            hint="Optional. Lowercase letters, numbers and hyphens; we derive one from the name if you leave it blank."
          >
            <input
              id="org-slug"
              className="input"
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              placeholder="northline-estates"
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Business type" htmlFor="org-business-type">
              <Select
                id="org-business-type"
                value={businessType}
                onChange={(value) => setBusinessType(value as BusinessType)}
                options={BUSINESS_TYPE_KEYS.map((key) => ({
                  value: key,
                  label: BUSINESS_TYPE_LABELS[key],
                }))}
              />
            </Field>
            <Field
              label="Team size"
              htmlFor="org-team-size"
              hint="Used to seed the trial seat count."
            >
              <Select
                id="org-team-size"
                value={teamSize}
                onChange={(value) => setTeamSize(value as TeamSizeBand)}
                options={TEAM_SIZE_KEYS.map((key) => ({
                  value: key,
                  label: TEAM_SIZE_LABELS[key],
                }))}
              />
            </Field>
          </div>
          <Field
            label="Time zone"
            htmlFor="org-timezone"
            error={isValidTimeZone(timezone) ? undefined : 'Choose a valid IANA time zone.'}
            hint="Follow-up reminders and reporting cut-offs use this."
          >
            <input
              id="org-timezone"
              className="input"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            />
          </Field>

          {!emailVerified ? (
            <StatusNote tone="plain">
              Verify your email first. The API refuses workspace creation for unverified accounts —
              use “send the verification link again” on the sign-in page.
            </StatusNote>
          ) : null}

          {create.isError ? <ErrorNote error={create.error} /> : null}

          <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
            <Link href="/app" className="btn-ghost btn-sm">
              Back to the app
            </Link>
            <button
              type="submit"
              disabled={create.isPending || name.trim().length < 2 || !isValidTimeZone(timezone)}
              className="btn-primary btn-sm"
            >
              {create.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Create workspace
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}

function Select({
  id,
  value,
  onChange,
  options,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      id={id}
      className="select"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

// ------------------------------------------------------------------- step 3

function BusinessProfileStep({ wizard }: { wizard: Wizard }) {
  const [businessType, setBusinessType] = useState<BusinessType>(
    (BUSINESS_TYPE_KEYS as readonly string[]).includes(wizard.detail.businessType)
      ? (wizard.detail.businessType as BusinessType)
      : 'other',
  );
  const [teamSize, setTeamSize] = useState<TeamSizeBand>(
    (TEAM_SIZE_KEYS as readonly string[]).includes(wizard.detail.teamSize)
      ? (wizard.detail.teamSize as TeamSizeBand)
      : '1_5',
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        wizard.submit('complete', { businessType, teamSize });
      }}
      className="space-y-5"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="What does your team sell?" htmlFor="bp-type">
          <Select
            id="bp-type"
            value={businessType}
            onChange={(value) => setBusinessType(value as BusinessType)}
            options={BUSINESS_TYPE_KEYS.map((key) => ({
              value: key,
              label: BUSINESS_TYPE_LABELS[key],
            }))}
          />
        </Field>
        <Field label="How many people call?" htmlFor="bp-size">
          <Select
            id="bp-size"
            value={teamSize}
            onChange={(value) => setTeamSize(value as TeamSizeBand)}
            options={TEAM_SIZE_KEYS.map((key) => ({ value: key, label: TEAM_SIZE_LABELS[key] }))}
          />
        </Field>
      </div>
      <p className="text-sm leading-relaxed text-muted">
        These two answers only tune defaults — seat estimates on the trial and the sample pipeline
        we suggest. They are never published or shared with another organization.
      </p>
      <StepFooter
        busy={wizard.busy}
        optional={false}
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
      />
    </form>
  );
}

// ------------------------------------------------------------------- step 4

function InviteTeamStep({ wizard }: { wizard: Wizard }) {
  const locale = useClientLocale();
  const invitations = useInvitations();
  const invite = useInviteMember();
  const revoke = useRevokeInvitation();
  const [email, setEmail] = useState('');
  const [roleKey, setRoleKey] = useState<string>('agent');
  const [teamName, setTeamName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    try {
      await invite.mutateAsync({
        email,
        roleKey,
        teamName: teamName.trim().length > 0 ? teamName.trim() : undefined,
      });
      setEmail('');
      setTeamName('');
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : 'Could not send the invitation.');
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={send} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Work email" htmlFor="it-email">
            <input
              id="it-email"
              type="email"
              className="input"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="agent@company.in"
              required
            />
          </Field>
          <Field label="Role" htmlFor="it-role">
            <select
              id="it-role"
              className="select"
              value={roleKey}
              onChange={(event) => setRoleKey(event.target.value)}
            >
              {ASSIGNABLE_ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role][locale === 'hi' ? 'hi' : 'en']}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          label="Team name"
          htmlFor="it-team"
          hint="Optional. Used for team-scoped visibility in lead lists and reports."
        >
          <input
            id="it-team"
            className="input"
            value={teamName}
            onChange={(event) => setTeamName(event.target.value)}
            placeholder="Mumbai outbound"
          />
        </Field>
        <p className="text-xs leading-relaxed text-muted">
          {ROLE_LABELS[roleKey as SystemRole].description}
        </p>
        {formError ? <ErrorNote error={formError} /> : null}
        <button type="submit" disabled={invite.isPending} className="btn-secondary btn-sm">
          {invite.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          Send invitation
        </button>
      </form>

      <div>
        <h3 className="text-sm font-semibold text-ink">Pending invitations</h3>
        {invitations.isPending ? (
          <StateLoading />
        ) : invitations.isError ? (
          <ErrorNote error={invitations.error} />
        ) : (invitations.data ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nobody invited yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
            {(invitations.data ?? []).map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink">{row.email}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {ROLE_LABELS[row.roleKey]?.en ?? row.roleKey} · {row.status} · expires{' '}
                    {new Date(row.expiresAt).toLocaleDateString()}
                  </p>
                </div>
                {row.status === 'pending' ? (
                  <button
                    type="button"
                    onClick={() => revoke.mutate(row.id)}
                    className="btn-ghost btn-sm"
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {showMailboxHint ? (
          <p className="mt-3 text-xs leading-relaxed text-muted">
            Local development: invitations are written by the file mail transport — read them at{' '}
            <a href={`${API_BASE}/public/dev-mailbox`} className="link-quiet break-all">
              {API_BASE}/public/dev-mailbox
            </a>{' '}
            and open the invite link they contain.
          </p>
        ) : null}
      </div>

      <StepFooter
        busy={wizard.busy}
        optional
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
        primaryLabel="Done inviting"
        primaryType="button"
        onPrimary={() => wizard.submit('complete')}
      />
    </div>
  );
}

// ------------------------------------------------------------------- step 5

function PipelineStep({ wizard }: { wizard: Wizard }) {
  const stored = wizard.detail.onboarding.pipelineStages;
  const [stages, setStages] = useState<string[]>(
    stored.length >= 2 ? stored : [...DEFAULT_PIPELINE_STAGES],
  );
  const [draft, setDraft] = useState('');

  const trimmed = stages.map((stage) => stage.trim()).filter((stage) => stage.length > 0);
  const duplicates = new Set(trimmed.map((stage) => stage.toLowerCase())).size !== trimmed.length;
  const tooLong = trimmed.some((stage) => stage.length > 40);
  const invalid = trimmed.length < 2 || trimmed.length > 8 || duplicates || tooLong;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        wizard.submit('complete', { stages: trimmed });
      }}
      className="space-y-5"
    >
      <ul className="space-y-2">
        {stages.map((stage, i) => (
          <li key={`${stage}-${i}`} className="flex items-center gap-2">
            <span className="w-6 shrink-0 text-xs text-muted">{i + 1}</span>
            <input
              className="input"
              value={stage}
              onChange={(event) =>
                setStages((prev) =>
                  prev.map((item, index) => (index === i ? event.target.value : item)),
                )
              }
              aria-label={`Stage ${i + 1}`}
            />
            <button
              type="button"
              onClick={() => setStages((prev) => prev.filter((_, index) => index !== i))}
              className="btn-ghost btn-sm px-2"
              aria-label={`Remove ${stage}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor="pl-add" className="field-label">
            Add a stage
          </label>
          <input
            id="pl-add"
            className="input"
            value={draft}
            maxLength={40}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Site visit booked"
          />
        </div>
        <button
          type="button"
          disabled={draft.trim().length === 0 || stages.length >= 8}
          onClick={() => {
            setStages((prev) => [...prev, draft.trim()]);
            setDraft('');
          }}
          className="btn-secondary btn-sm"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add
        </button>
        <button
          type="button"
          onClick={() => setStages([...DEFAULT_PIPELINE_STAGES])}
          className="btn-ghost btn-sm"
        >
          Use the five default stages
        </button>
      </div>

      {invalid ? (
        <p className="field-error">
          Use two to eight stages, 40 characters or fewer each, no duplicates.
        </p>
      ) : (
        <p className="field-hint">
          The pipeline board uses these stages. Moves are explicit buttons rather than drag
          gestures, so a stage change is deliberate and keyboard-reachable.
        </p>
      )}

      <StepFooter
        busy={wizard.busy}
        optional
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
        disabled={invalid}
      />
    </form>
  );
}

// ------------------------------------------------------------------- step 6

function WorkingHoursStep({ wizard }: { wizard: Wizard }) {
  const hours = wizard.detail.workingHours;
  const [timezone, setTimezone] = useState(wizard.detail.timezone || DEFAULT_TIMEZONE);
  const [days, setDays] = useState<number[]>(hours?.days ?? [1, 2, 3, 4, 5]);
  const [start, setStart] = useState(hours?.start ?? '09:30');
  const [end, setEnd] = useState(hours?.end ?? '18:30');

  const badTimezone = !isValidTimeZone(timezone);
  const badWindow = !(
    days.length > 0 &&
    /^\d{2}:\d{2}$/.test(start) &&
    /^\d{2}:\d{2}$/.test(end) &&
    start < end
  );
  const invalid = badTimezone || badWindow;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        wizard.submit('complete', { timezone, workingHours: { days, start, end } });
      }}
      className="space-y-5"
    >
      <Field
        label="Time zone"
        htmlFor="wh-tz"
        error={badTimezone ? 'Choose a valid IANA time zone, for example Asia/Kolkata.' : undefined}
        hint="IANA names only — Asia/Kolkata, Asia/Karachi, Asia/Dubai."
      >
        <input
          id="wh-tz"
          className="input"
          value={timezone}
          onChange={(event) => setTimezone(event.target.value)}
        />
      </Field>

      <div>
        <span className="field-label">Working days</span>
        <div className="flex flex-wrap gap-2">
          {WORKING_DAYS.map((day) => {
            const on = days.includes(day.value);
            return (
              <button
                key={day.value}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setDays((prev) =>
                    prev.includes(day.value)
                      ? prev.filter((item) => item !== day.value)
                      : [...prev, day.value].sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)),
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
        <Field label="Day starts" htmlFor="wh-start">
          <input
            id="wh-start"
            type="time"
            className="input"
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
        </Field>
        <Field
          label="Day ends"
          htmlFor="wh-end"
          error={badWindow && start >= end ? 'End time must be after the start time.' : undefined}
        >
          <input
            id="wh-end"
            type="time"
            className="input"
            value={end}
            onChange={(event) => setEnd(event.target.value)}
          />
        </Field>
      </div>

      <p className="text-sm leading-relaxed text-muted">
        The window drives My Day ordering and reporting cut-offs today. Push and email reminders are
        not built yet, so nothing sends outside the app.
      </p>

      <StepFooter
        busy={wizard.busy}
        optional
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
        disabled={invalid}
      />
    </form>
  );
}

// ------------------------------------------------------------------- step 7

function LeadSourceStep({ wizard }: { wizard: Wizard }) {
  const stored = wizard.detail.onboarding.leadSource;
  const [source, setSource] = useState<LeadSourceKey>(
    stored && (LEAD_SOURCE_KEYS as readonly string[]).includes(stored)
      ? (stored as LeadSourceKey)
      : 'manual',
  );

  const availability: Partial<Record<LeadSourceKey, string>> = {
    website_form:
      'Available now: create a form under Lead forms and paste its embed code on your site. Submissions arrive as leads.',
    csv_import: 'Available now in Leads, under Import.',
    meta_lead_ads: 'Adapter designed, not connected. Needs verified Meta app access.',
    google_lead_forms: 'Adapter designed, not connected. Needs verified Google access.',
    indiamart: 'No API access verified yet.',
    justdial: 'No API access verified yet.',
    manual: 'Available now — create a lead from the Leads screen.',
    api: 'Available now: tenant API keys live in Settings, and lead forms provide the public inbound endpoint.',
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        wizard.submit('complete', { source });
      }}
      className="space-y-5"
    >
      <Field label="Where most leads come from today" htmlFor="ls-select">
        <Select
          id="ls-select"
          value={source}
          onChange={(value) => setSource(value as LeadSourceKey)}
          options={LEAD_SOURCE_KEYS.map((key) => ({ value: key, label: LEAD_SOURCE_LABELS[key] }))}
        />
      </Field>
      <StatusNote tone="plain">
        {availability[source] ?? 'Noted for your workspace defaults.'}
      </StatusNote>
      <p className="text-sm leading-relaxed text-muted">
        Pick one now; add more later. The integrations page labels every connector with the phase
        that actually delivers it.
      </p>

      <StepFooter
        busy={wizard.busy}
        optional
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
      />
    </form>
  );
}

// ------------------------------------------------------------------- step 8

function EmailStep({ wizard }: { wizard: Wizard }) {
  const stored = wizard.detail.onboarding.emailProvider;
  const [provider, setProvider] = useState<string>(stored ?? 'later');

  const options = [
    {
      value: 'gmail',
      label: 'Gmail / Google Workspace',
      detail: 'OAuth connection and template sending land in Phase 6.',
    },
    {
      value: 'microsoft365',
      label: 'Microsoft 365',
      detail: 'Graph-based sending and reply sync land in Phase 6.',
    },
    {
      value: 'later',
      label: 'Decide later',
      detail: 'Nothing is lost — connect email from settings whenever you are ready.',
    },
  ];

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        wizard.submit('complete', { provider });
      }}
      className="space-y-5"
    >
      <div className="space-y-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${
              provider === option.value
                ? 'border-accent bg-accent/5'
                : 'border-line hover:border-ink/30'
            }`}
          >
            <input
              type="radio"
              name="email-provider"
              className="mt-1 h-4 w-4 accent-accent"
              checked={provider === option.value}
              onChange={() => setProvider(option.value)}
            />
            <span>
              <span className="block text-sm font-medium text-ink">{option.label}</span>
              <span className="mt-1 block text-xs leading-relaxed text-muted">{option.detail}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="text-sm leading-relaxed text-muted">
        Follow-up email currently sends through the platform relay, so no OAuth credentials are
        collected here. Connecting your own Gmail or Microsoft mailbox, reply sync and unsubscribe
        handling are Phase 6.
      </p>

      <StepFooter
        busy={wizard.busy}
        optional
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
      />
    </form>
  );
}

// ------------------------------------------------------------------- step 9

function ImportStep({ wizard }: { wizard: Wizard }) {
  return (
    <div className="space-y-5">
      <StatusNote tone="plain">
        CSV import with column mapping, phone deduplication and per-row validation is available now
        in Leads, under Import. This step only records that you intend to use it.
      </StatusNote>
      <ul className="space-y-2 text-sm leading-relaxed text-muted">
        <li>· Keep one phone column; Indian numbers are normalised to +91 on import.</li>
        <li>· Duplicate detection runs on phone and email per workspace.</li>
        <li>· Every import is written to the audit trail with the acting user.</li>
      </ul>
      <StepFooter
        busy={wizard.busy}
        optional
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
        primaryLabel="Import later — continue"
        primaryType="button"
        onPrimary={() => wizard.submit('complete', { mode: 'later' })}
      />
    </div>
  );
}

// ------------------------------------------------------------------ step 10

function PrivacyStep({ wizard }: { wizard: Wizard }) {
  const stored = wizard.detail.onboarding.notifications;
  const [taskReminders, setTaskReminders] = useState(stored?.notifyTaskReminders ?? true);
  const [customerReplies, setCustomerReplies] = useState(stored?.notifyCustomerReplies ?? true);
  const [dailyDigest, setDailyDigest] = useState(stored?.notifyDailyDigest ?? false);
  const [quietHours, setQuietHours] = useState(stored?.quietHoursEnabled ?? false);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        wizard.submit('complete', {
          notifyTaskReminders: taskReminders,
          notifyCustomerReplies: customerReplies,
          notifyDailyDigest: dailyDigest,
          quietHoursEnabled: quietHours,
        });
      }}
      className="space-y-5"
    >
      <div className="space-y-3">
        <Toggle
          id="ps-tasks"
          checked={taskReminders}
          onChange={setTaskReminders}
          label="Task and follow-up reminders"
          hint="Due follow-ups already appear in My Day. Push and email reminders are not built yet."
        />
        <Toggle
          id="ps-replies"
          checked={customerReplies}
          onChange={setCustomerReplies}
          label="Customer replies on my conversations"
          hint="Only for conversations the agent owns."
        />
        <Toggle
          id="ps-digest"
          checked={dailyDigest}
          onChange={setDailyDigest}
          label="Daily wrap-up digest"
          hint="A daily email digest is not built yet."
        />
        <Toggle
          id="ps-quiet"
          checked={quietHours}
          onChange={setQuietHours}
          label="Quiet hours outside the working window"
          hint="Uses the working hours you set above; nothing bypasses a quiet window."
        />
      </div>

      <div className="rounded-xl border border-line bg-paper/60 p-4">
        <h3 className="text-sm font-semibold text-ink">What each role can see</h3>
        <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-muted">
          {ASSIGNABLE_ROLES.map((role) => (
            <li key={role}>
              <span className="font-medium text-ink">{ROLE_LABELS[role].en}</span> —{' '}
              {ROLE_LABELS[role].description}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Scope is enforced in PostgreSQL with row-level security, not only hidden in the interface.
          Full matrix on the features page.
        </p>
      </div>

      <StepFooter
        busy={wizard.busy}
        optional
        hasBack={wizard.hasBack}
        onBack={wizard.back}
        onSkip={() => wizard.submit('skip')}
        primaryLabel="Finish setup"
      />
    </form>
  );
}
