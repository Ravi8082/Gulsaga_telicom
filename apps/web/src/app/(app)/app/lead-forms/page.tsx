// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  LEAD_FORM_SUBMISSIONS_LIMIT,
  MAX_LEAD_FORM_DESCRIPTION_LENGTH,
  MAX_LEAD_FORM_HEADLINE_LENGTH,
  MAX_LEAD_FORM_NAME_LENGTH,
  MAX_LEAD_FORM_SUCCESS_MESSAGE_LENGTH,
  PERMISSIONS,
  type LeadFormRow,
  type MemberRow,
  type PipelineSummary,
  type UpdateLeadFormInput,
} from '@vaani/shared';
import { PageHeader } from '@/components/app/panel';
import { StateDenied, StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { API_BASE, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/lead-format';
import {
  useCreateLeadForm,
  useDeleteLeadForm,
  useLeadForm,
  useLeadForms,
  useUpdateLeadForm,
} from '@/lib/lead-forms';
import { embedSnippet, fetchSnippet } from '@/lib/lead-form-snippets';
import { usePipelines } from '@/lib/leads';
import { useMembers } from '@/lib/org';
import { usePermissions, useSession } from '@/lib/session';
import { siteUrl } from '@/lib/site';
import { cn } from '@/lib/utils';

const DEFAULT_SUCCESS_MESSAGE = 'Thank you. Our team will call you shortly.';

interface StageOption {
  id: string;
  label: string;
}

interface FormValues {
  name: string;
  headline: string;
  description: string;
  successMessage: string;
  stageId: string;
  ownerUserId: string;
  askCompany: boolean;
  askCity: boolean;
  askEmail: boolean;
  askMessage: boolean;
}

function stageOptions(pipelines: PipelineSummary[]): StageOption[] {
  return pipelines.flatMap((pipeline) =>
    pipeline.stages
      .filter((stage) => stage.category === 'open')
      .map((stage) => ({ id: stage.id, label: `${pipeline.name} · ${stage.name}` })),
  );
}

function blankValues(ownerUserId: string): FormValues {
  return {
    name: '',
    headline: '',
    description: '',
    successMessage: DEFAULT_SUCCESS_MESSAGE,
    stageId: '',
    ownerUserId,
    askCompany: true,
    askCity: true,
    askEmail: true,
    askMessage: true,
  };
}

function valuesFromForm(form: LeadFormRow): FormValues {
  return {
    name: form.name,
    headline: form.headline ?? '',
    description: form.description ?? '',
    successMessage: form.successMessage,
    stageId: form.stageId,
    ownerUserId: form.ownerUserId ?? '',
    askCompany: form.askCompany,
    askCity: form.askCity,
    askEmail: form.askEmail,
    askMessage: form.askMessage,
  };
}

function statusOf(form: LeadFormRow): { label: string; tone: string } {
  if (!form.isActive) return { label: 'Paused', tone: 'border-line text-muted' };
  if (!form.accepting) {
    return { label: 'Not accepting', tone: 'border-danger/30 bg-danger/5 text-danger' };
  }
  return { label: 'Live', tone: 'border-accent/30 bg-accent/5 text-accent-strong' };
}

export default function LeadFormsPage() {
  const session = useSession();
  const permissions = usePermissions();
  const canManage = permissions.has(PERMISSIONS.INTEGRATIONS_MANAGE);
  const forms = useLeadForms(canManage);
  const pipelines = usePipelines(canManage);
  const members = useMembers(canManage);

  const [creating, setCreating] = useState(false);
  const [newFormId, setNewFormId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const stages = useMemo(() => stageOptions(pipelines.data ?? []), [pipelines.data]);
  const activeMembers = useMemo(
    () => (members.data ?? []).filter((member) => member.status === 'active'),
    [members.data],
  );

  if (session.isPending) return <StateLoading />;
  if (!canManage) return <StateDenied />;

  const currentUserId = session.data?.user.id ?? '';
  const rows = forms.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lead forms"
        description="A hosted form with your own link. Every submission lands in this workspace as a lead, assigned to the person you choose and placed in the stage you pick."
        actions={
          <>
            {rows.length > 0 ? (
              <span className="chip">
                {rows.length.toLocaleString('en-IN')}
                <span className="normal-case tracking-normal">forms</span>
              </span>
            ) : null}
            {creating ? null : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setNotice(null);
                  setCreating(true);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New form
              </button>
            )}
          </>
        }
      />

      {notice ? (
        <p
          role="status"
          className="rounded-xl border border-accent/30 bg-accent/5 px-4 py-3 text-sm leading-relaxed text-accent-strong"
        >
          {notice}
        </p>
      ) : null}

      {creating ? (
        <CreateFormPanel
          stages={stages}
          members={activeMembers}
          currentUserId={currentUserId}
          onClose={() => setCreating(false)}
          onCreated={(form) => {
            setCreating(false);
            setNewFormId(form.id);
            setNotice(
              `“${form.name}” created. Copy its embed code below and paste it on your site.`,
            );
          }}
        />
      ) : null}

      {forms.isPending ? (
        <StateLoading />
      ) : forms.isError ? (
        <StateError error={forms.error} onRetry={() => void forms.refetch()} />
      ) : rows.length === 0 ? (
        <StateEmpty
          title="No lead forms yet"
          body="Create a form, paste its embed code on your website, and enquiries become leads here instead of sitting in an inbox."
        />
      ) : (
        <ul className="space-y-4">
          {rows.map((form) => (
            <li key={form.id}>
              <FormCard
                form={form}
                stages={stages}
                members={activeMembers}
                defaultOpenEmbed={form.id === newFormId}
                onNotice={setNotice}
              />
            </li>
          ))}
        </ul>
      )}

      <section className="card-surface p-5 sm:p-6">
        <h2 className="font-display text-xl leading-snug">How submissions behave</h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted">
          <li>
            · A phone number that already exists is not duplicated. The visitor still sees the
            success message; the attempt is recorded on the form and in the audit trail.
          </li>
          <li>
            · The form goes quiet if it is paused, or if its owner and creator both leave the
            workspace. Reassign the owner to bring it back.
          </li>
          <li>
            · Submissions are stored with the name and phone number so duplicates can be spotted.
            Erasing the lead also blanks that submission row.
          </li>
          <li>
            · Public requests are rate limited per network. The form is meant for real enquiries,
            not bulk imports — use the import screen for lists you already own.
          </li>
        </ul>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------- create

function CreateFormPanel({
  stages,
  members,
  currentUserId,
  onClose,
  onCreated,
}: {
  stages: StageOption[];
  members: MemberRow[];
  currentUserId: string;
  onClose: () => void;
  onCreated: (form: LeadFormRow) => void;
}) {
  const uid = useId();
  const create = useCreateLeadForm();
  const [values, setValues] = useState<FormValues>(() => blankValues(currentUserId));
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!values.name.trim()) {
      setError('Name the form.');
      return;
    }
    if (!values.successMessage.trim()) {
      setError('Write the message a visitor sees after submitting.');
      return;
    }
    setError(null);
    create.mutate(
      {
        name: values.name.trim(),
        headline: values.headline.trim() ? values.headline.trim() : undefined,
        description: values.description.trim() ? values.description.trim() : undefined,
        successMessage: values.successMessage.trim(),
        stageId: values.stageId || undefined,
        ownerUserId: values.ownerUserId === '' ? null : values.ownerUserId,
        askCompany: values.askCompany,
        askCity: values.askCity,
        askEmail: values.askEmail,
        askMessage: values.askMessage,
        isActive: true,
      },
      {
        onSuccess: onCreated,
        onError: (caught) => {
          setError(caught instanceof ApiError ? caught.message : 'The form could not be created.');
        },
      },
    );
  }

  return (
    <section className="card-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl leading-snug">New lead form</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            The public page is created for you. You can pause it at any time.
          </p>
        </div>
      </div>

      <form onSubmit={submit} className="mt-5 space-y-5">
        <LeadFormFields
          uid={uid}
          values={values}
          onChange={setValues}
          stages={stages}
          members={members}
          ownerHint="Submissions are assigned to this person."
        />

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2 border-t border-line pt-5">
          <button type="submit" className="btn btn-primary" disabled={create.isPending}>
            {create.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4" aria-hidden="true" />
            )}
            Create form
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

// -------------------------------------------------------------------- fields

function LeadFormFields({
  uid,
  values,
  onChange,
  stages,
  members,
  ownerHint,
  disabled,
}: {
  uid: string;
  values: FormValues;
  onChange: (values: FormValues) => void;
  stages: StageOption[];
  members: MemberRow[];
  ownerHint?: string;
  disabled?: boolean;
}) {
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    onChange({ ...values, [key]: value });

  const ownerKnown = members.some((member) => member.userId === values.ownerUserId);
  const stageKnown = stages.some((stage) => stage.id === values.stageId);

  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-name`} className="field-label">
            Form name
          </label>
          <input
            id={`${uid}-name`}
            className="input"
            value={values.name}
            maxLength={MAX_LEAD_FORM_NAME_LENGTH}
            disabled={disabled}
            required
            onChange={(event) => set('name', event.target.value)}
            placeholder="Website enquiry"
          />
          <p className="field-hint">Shown in this list and in the submission log.</p>
        </div>
        <div>
          <label htmlFor={`${uid}-headline`} className="field-label">
            Headline <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={`${uid}-headline`}
            className="input"
            value={values.headline}
            maxLength={MAX_LEAD_FORM_HEADLINE_LENGTH}
            disabled={disabled}
            onChange={(event) => set('headline', event.target.value)}
            placeholder="Get a callback within an hour"
          />
        </div>
      </div>

      <div>
        <label htmlFor={`${uid}-description`} className="field-label">
          Description <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={`${uid}-description`}
          className="textarea"
          rows={3}
          value={values.description}
          maxLength={MAX_LEAD_FORM_DESCRIPTION_LENGTH}
          disabled={disabled}
          onChange={(event) => set('description', event.target.value)}
          placeholder="Tell visitors what happens after they submit."
        />
      </div>

      <div>
        <label htmlFor={`${uid}-success`} className="field-label">
          Message after submitting
        </label>
        <input
          id={`${uid}-success`}
          className="input"
          value={values.successMessage}
          maxLength={MAX_LEAD_FORM_SUCCESS_MESSAGE_LENGTH}
          disabled={disabled}
          required
          onChange={(event) => set('successMessage', event.target.value)}
        />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-stage`} className="field-label">
            Put new leads in
          </label>
          <select
            id={`${uid}-stage`}
            className="select"
            value={values.stageId}
            disabled={disabled}
            onChange={(event) => set('stageId', event.target.value)}
          >
            <option value="">First open stage (automatic)</option>
            {stageOptionsMissing(values.stageId, stages)}
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${uid}-owner`} className="field-label">
            Assign leads to
          </label>
          <select
            id={`${uid}-owner`}
            className="select"
            value={values.ownerUserId}
            disabled={disabled}
            onChange={(event) => set('ownerUserId', event.target.value)}
          >
            <option value="">Unassigned</option>
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.fullName} · {member.roleKey}
              </option>
            ))}
            {values.ownerUserId && !ownerKnown ? (
              <option value={values.ownerUserId}>Former owner (no longer active)</option>
            ) : null}
          </select>
          <p className="field-hint">{ownerHint ?? 'The assigned person can be changed later.'}</p>
        </div>
      </div>

      {!stageKnown && values.stageId ? (
        <p className="text-xs text-muted">
          The saved stage is no longer an open stage. Choose a new one before saving.
        </p>
      ) : null}

      <fieldset>
        <legend className="field-label">Ask visitors for</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {(
            [
              ['askCompany', 'Company', 'Company name, if they are calling on behalf of one.'],
              ['askCity', 'City', 'Helps route the lead to the right team.'],
              ['askEmail', 'Email', 'Optional on the form; used for email follow-ups.'],
              ['askMessage', 'Message', 'An open note about what they need.'],
            ] as const
          ).map(([key, label, hint]) => (
            <label
              key={key}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 text-sm transition',
                values[key] ? 'border-accent/50 bg-accent/5' : 'border-line hover:bg-ink/5',
              )}
            >
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                checked={values[key]}
                disabled={disabled}
                onChange={(event) => set(key, event.target.checked)}
              />
              <span className="min-w-0">
                <span className="block font-medium text-ink">{label}</span>
                <span className="block text-xs leading-relaxed text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="field-hint">
          Name and phone are always asked; a lead without either is not useful to a calling team.
        </p>
      </fieldset>
    </>
  );
}

/** Keeps a form's current stage visible even if it is no longer offered. */
function stageOptionsMissing(stageId: string, stages: StageOption[]) {
  if (!stageId || stages.some((stage) => stage.id === stageId)) return null;
  return <option value={stageId}>Current stage (no longer open)</option>;
}

// ---------------------------------------------------------------------- card

function FormCard({
  form,
  stages,
  members,
  defaultOpenEmbed,
  onNotice,
}: {
  form: LeadFormRow;
  stages: StageOption[];
  members: MemberRow[];
  defaultOpenEmbed: boolean;
  onNotice: (message: string) => void;
}) {
  const update = useUpdateLeadForm();
  const remove = useDeleteLeadForm();
  const [showEmbed, setShowEmbed] = useState(defaultOpenEmbed);
  const [showSubmissions, setShowSubmissions] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const status = statusOf(form);
  const toggling = update.isPending && update.variables?.id === form.id;
  const deleting = remove.isPending && remove.variables === form.id;

  function toggleActive() {
    setError(null);
    update.mutate(
      { id: form.id, input: { isActive: !form.isActive } },
      {
        onSuccess: () =>
          onNotice(form.isActive ? `“${form.name}” paused.` : `“${form.name}” is live again.`),
        onError: (caught) =>
          setError(caught instanceof ApiError ? caught.message : 'The form could not be updated.'),
      },
    );
  }

  return (
    <article className="card-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl leading-snug">{form.name}</h2>
            <span
              className={cn('rounded-full border px-2 py-0.5 text-[11px] font-medium', status.tone)}
            >
              {status.label}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            {form.stageName} · {form.ownerName ? `Owner ${form.ownerName}` : 'Unassigned'} ·{' '}
            {form.submissionCount === 1 ? '1 submission' : `${form.submissionCount} submissions`} ·
            last {form.lastSubmittedAt ? formatDateTime(form.lastSubmittedAt) : '—'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={toggleActive}
            disabled={toggling}
          >
            {toggling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : form.isActive ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {form.isActive ? 'Pause' : 'Resume'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setEditing((open) => !open)}
            aria-expanded={editing}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Edit
          </button>

          {confirmDelete ? (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                className="btn btn-ghost btn-sm text-danger"
                disabled={deleting}
                onClick={() => {
                  setError(null);
                  remove.mutate(form.id, {
                    onSuccess: () => onNotice(`“${form.name}” deleted.`),
                    onError: (caught) => {
                      setConfirmDelete(false);
                      setError(
                        caught instanceof ApiError
                          ? caught.message
                          : 'The form could not be deleted.',
                      );
                    },
                  });
                }}
              >
                {deleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Delete for good
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmDelete(false)}
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Delete
            </button>
          )}
        </div>
      </div>

      {form.headline ? <p className="mt-3 text-sm text-ink/80">{form.headline}</p> : null}

      {!form.isActive ? (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          Paused: the public link says the form is unavailable until you resume it.
        </p>
      ) : !form.accepting ? (
        <p className="mt-2 text-xs leading-relaxed text-danger">
          The owner and creator are both gone from this workspace, so the form refuses submissions.
          Assign an active owner below to bring it back.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {editing ? (
        <EditForm
          form={form}
          stages={stages}
          members={members}
          onDone={(saved) => {
            setEditing(false);
            if (saved) onNotice(`“${form.name}” saved.`);
          }}
        />
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowEmbed((open) => !open)}
          aria-expanded={showEmbed}
        >
          {showEmbed ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Embed code
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowSubmissions((open) => !open)}
          aria-expanded={showSubmissions}
        >
          {showSubmissions ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Recent submissions
        </button>
        <Link
          href={`/f/${form.token}`}
          target="_blank"
          rel="noreferrer"
          className="btn btn-ghost btn-sm"
        >
          Open the form
        </Link>
      </div>

      {showEmbed ? <EmbedCodes form={form} /> : null}

      {showSubmissions ? (
        <div className="mt-4 border-t border-line pt-4">
          <SubmissionsPanel formId={form.id} />
        </div>
      ) : null}
    </article>
  );
}

// --------------------------------------------------------------------- edit

function EditForm({
  form,
  stages,
  members,
  onDone,
}: {
  form: LeadFormRow;
  stages: StageOption[];
  members: MemberRow[];
  onDone: (saved: boolean) => void;
}) {
  const uid = useId();
  const update = useUpdateLeadForm();
  const [values, setValues] = useState<FormValues>(() => valuesFromForm(form));
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!values.name.trim()) {
      setError('Name the form.');
      return;
    }
    if (!values.successMessage.trim()) {
      setError('Write the message a visitor sees after submitting.');
      return;
    }
    setError(null);
    const input: UpdateLeadFormInput = {
      name: values.name.trim(),
      headline: values.headline.trim() === '' ? null : values.headline.trim(),
      description: values.description.trim() === '' ? null : values.description.trim(),
      successMessage: values.successMessage.trim(),
      stageId: values.stageId,
      ownerUserId: values.ownerUserId === '' ? null : values.ownerUserId,
      askCompany: values.askCompany,
      askCity: values.askCity,
      askEmail: values.askEmail,
      askMessage: values.askMessage,
    };
    update.mutate(
      { id: form.id, input },
      {
        onSuccess: () => onDone(true),
        onError: (caught) => {
          setError(caught instanceof ApiError ? caught.message : 'The form could not be saved.');
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-5 rounded-xl border border-line p-4">
      <LeadFormFields
        uid={uid}
        values={values}
        onChange={setValues}
        stages={stages}
        members={members}
        ownerHint="Changing the owner only moves future submissions."
      />

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary btn-sm" disabled={update.isPending}>
          {update.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : null}
          Save form
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDone(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------- embed

function EmbedCodes({ form }: { form: LeadFormRow }) {
  const [copied, setCopied] = useState<'embed' | 'fetch' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const embed = embedSnippet(form, siteUrl());
  const fetchCode = fetchSnippet(form, API_BASE);

  async function copy(kind: 'embed' | 'fetch', text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setError(null);
    } catch {
      setCopied(null);
      setError('Copy the code by selecting it — the clipboard is not available here.');
    }
  }

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-line p-4">
      <CodeBlock
        label="Paste on your website"
        code={embed}
        copied={copied === 'embed'}
        onCopy={() => void copy('embed', embed)}
      />
      <CodeBlock
        label="Or post from your own form"
        code={fetchCode}
        copied={copied === 'fetch'}
        onCopy={() => void copy('fetch', fetchCode)}
      />
      <p className="text-xs leading-relaxed text-muted">
        The link is public but cannot be guessed. Pause the form to stop accepting enquiries
        immediately; deleting it breaks the link for good.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function CodeBlock({
  label,
  code,
  copied,
  onCopy,
}: {
  label: string;
  code: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCopy}>
          {copied ? (
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="mt-2 overflow-x-auto rounded-lg border border-line bg-surface p-3 font-mono text-xs leading-relaxed text-ink">
        {code}
      </pre>
    </div>
  );
}

// ------------------------------------------------------------- submissions

function SubmissionsPanel({ formId }: { formId: string }) {
  const detail = useLeadForm(formId);

  if (detail.isPending) return <StateLoading />;
  if (detail.isError) {
    return <StateError error={detail.error} onRetry={() => void detail.refetch()} />;
  }

  const rows = detail.data.recentSubmissions;

  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted">
        No submissions yet. Share the embed code or the form link to start collecting enquiries.
      </p>
    );
  }

  return (
    <div>
      <ul className="divide-y divide-line border-y border-line">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
            <div className="min-w-0">
              <p className="text-sm text-ink">
                {row.name ?? 'Unknown'}
                {row.phoneE164 ? ` · ${row.phoneE164}` : ''}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {formatDateTime(row.createdAt)}
                {row.detail ? ` · ${row.detail}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[11px] text-muted',
                  row.outcome === 'created' ? 'border-accent/30 text-accent-strong' : 'border-line',
                )}
              >
                {row.outcome === 'created' ? 'New lead' : 'Duplicate'}
              </span>
              {row.leadId ? (
                <Link href={`/app/leads/${row.leadId}`} className="link-quiet text-xs">
                  Open lead
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">
        Last {LEAD_FORM_SUBMISSIONS_LIMIT} submissions. Name and phone are blanked when the lead is
        erased.
      </p>
    </div>
  );
}
