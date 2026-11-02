// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Download, Loader2, Plus, Search, X } from 'lucide-react';
import {
  LEAD_PRIORITIES,
  LEAD_SOURCE_KEYS,
  LEAD_SOURCE_LABELS,
  LEAD_STATUSES,
  PERMISSIONS,
  type PipelineStageRow,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StatusPill, PriorityPill } from '@/components/app/lead-pills';
import { StateDenied, StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import {
  formatDateTime,
  formatPaise,
  fromDateTimeLocal,
  LEAD_PRIORITY_LABELS,
  LEAD_STATUS_LABELS,
  rupeesToPaise,
} from '@/lib/lead-format';
import {
  downloadLeadsCsv,
  useCreateLead,
  useLeadCounts,
  useLeadList,
  usePipelines,
} from '@/lib/leads';
import { usePermissions } from '@/lib/session';
import type { LeadFilters } from '@/lib/leads';

const PAGE_SIZE = 25;

export default function LeadsPage() {
  const router = useRouter();
  const permissions = usePermissions();
  const canView =
    permissions.has(PERMISSIONS.LEADS_VIEW_OWN) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_TEAM) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_ALL);

  const [filters, setFilters] = useState<LeadFilters>({
    page: 1,
    pageSize: PAGE_SIZE,
    sort: 'recent',
  });
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const canExport = permissions.has(PERMISSIONS.LEADS_EXPORT);

  const pipelines = usePipelines(canView);
  const leads = useLeadList(filters, canView);
  const counts = useLeadCounts(canView);

  if (!canView) return <StateDenied />;

  const defaultPipeline = pipelines.data?.find((item) => item.isDefault) ?? pipelines.data?.[0];
  const stages = defaultPipeline?.stages ?? [];
  const total = leads.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function apply(patch: Partial<LeadFilters>) {
    setFilters((current) => ({ ...current, ...patch, page: 1 }));
  }

  const hasFilters = Boolean(
    filters.q || filters.stageId || filters.status || filters.priority || filters.source,
  );

  async function exportCsv() {
    setExporting(true);
    setExportError(null);
    try {
      await downloadLeadsCsv(filters);
    } catch (caught) {
      setExportError(
        caught instanceof ApiError ? caught.message : 'The CSV could not be downloaded.',
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leads"
        description="Every lead your role can see, newest first. Search by name or number, narrow by stage, and open a lead to log the call."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canExport ? (
              <button
                type="button"
                onClick={() => void exportCsv()}
                disabled={exporting}
                className="btn-secondary btn-sm"
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Export CSV
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setShowAdd((open) => !open)}
              className="btn-primary btn-sm"
            >
              {showAdd ? (
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {showAdd ? 'Close' : 'Add lead'}
            </button>
          </div>
        }
      />

      {exportError ? (
        <p role="alert" className="text-sm text-danger">
          {exportError}
        </p>
      ) : null}

      {counts.data ? (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
          <Metric label="Open" value={counts.data.open} />
          <Metric label="Won" value={counts.data.won} />
          <Metric label="Lost" value={counts.data.lost} />
          <Metric label="Due today" value={counts.data.dueToday} />
          <Metric label="Overdue" value={counts.data.overdue} />
          <Metric label="Unassigned" value={counts.data.unassigned} />
        </div>
      ) : null}

      {showAdd ? (
        <AddLeadPanel
          stages={stages}
          onCancel={() => setShowAdd(false)}
          onCreated={(leadId) => router.push(`/app/leads/${leadId}`)}
        />
      ) : null}

      <Panel
        title="All leads"
        description={leads.data ? `${total} lead${total === 1 ? '' : 's'} in scope.` : undefined}
      >
        <div className="flex flex-wrap items-end gap-3">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              apply({ q: search.trim() || undefined });
            }}
            className="flex min-w-[14rem] flex-1 items-end gap-2"
          >
            <div className="w-full">
              <label htmlFor="lead-search" className="field-label">
                Search
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  id="lead-search"
                  className="input pl-9"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Name, phone, company or email"
                />
              </div>
            </div>
            <button type="submit" className="btn-secondary btn-sm">
              Search
            </button>
          </form>

          <div>
            <label htmlFor="filter-status" className="field-label">
              Status
            </label>
            <select
              id="filter-status"
              className="select py-2 text-sm"
              value={filters.status ?? ''}
              onChange={(event) => apply({ status: event.target.value || undefined })}
            >
              <option value="">All</option>
              {LEAD_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {LEAD_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-stage" className="field-label">
              Stage
            </label>
            <select
              id="filter-stage"
              className="select py-2 text-sm"
              value={filters.stageId ?? ''}
              onChange={(event) => apply({ stageId: event.target.value || undefined })}
            >
              <option value="">All</option>
              {stages.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-priority" className="field-label">
              Priority
            </label>
            <select
              id="filter-priority"
              className="select py-2 text-sm"
              value={filters.priority ?? ''}
              onChange={(event) => apply({ priority: event.target.value || undefined })}
            >
              <option value="">All</option>
              {LEAD_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {LEAD_PRIORITY_LABELS[priority]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-source" className="field-label">
              Source
            </label>
            <select
              id="filter-source"
              className="select py-2 text-sm"
              value={filters.source ?? ''}
              onChange={(event) => apply({ source: event.target.value || undefined })}
            >
              <option value="">All</option>
              {LEAD_SOURCE_KEYS.map((source) => (
                <option key={source} value={source}>
                  {LEAD_SOURCE_LABELS[source]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-sort" className="field-label">
              Sort
            </label>
            <select
              id="filter-sort"
              className="select py-2 text-sm"
              value={filters.sort}
              onChange={(event) => apply({ sort: event.target.value as LeadFilters['sort'] })}
            >
              <option value="recent">Recently active</option>
              <option value="created">Newest</option>
              <option value="follow_up">Next follow-up</option>
              <option value="name">Name</option>
            </select>
          </div>

          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilters({ page: 1, pageSize: PAGE_SIZE, sort: filters.sort });
              }}
              className="btn-ghost btn-sm"
            >
              Clear filters
            </button>
          ) : null}
        </div>

        {leads.isPending ? (
          <StateLoading />
        ) : leads.isError ? (
          <StateError error={leads.error} onRetry={() => void leads.refetch()} />
        ) : leads.data.items.length === 0 ? (
          <StateEmpty
            title="No leads match"
            body="Adjust the filters, add a lead by hand, or import a CSV."
          />
        ) : (
          <div className="-mx-2 mt-4 overflow-x-auto">
            <table className="w-full min-w-[52rem] text-sm">
              <caption className="sr-only">Leads in scope</caption>
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Lead
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Phone
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Stage
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Priority
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Owner
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Next follow-up
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {leads.data.items.map((lead) => (
                  <tr key={lead.id} className="transition hover:bg-ink/[0.03]">
                    <td className="px-2 py-3">
                      <Link
                        href={`/app/leads/${lead.id}`}
                        className="font-medium text-ink hover:underline"
                      >
                        {lead.name}
                      </Link>
                      <p className="text-xs text-muted">
                        {[lead.company, lead.city].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </td>
                    <td className="px-2 py-3 tabular-nums text-ink/85">{lead.phone}</td>
                    <td className="px-2 py-3 text-ink/85">{lead.stageName}</td>
                    <td className="px-2 py-3">
                      <StatusPill status={lead.status} />
                    </td>
                    <td className="px-2 py-3">
                      <PriorityPill priority={lead.priority} />
                    </td>
                    <td className="px-2 py-3 text-ink/85">{lead.ownerName ?? 'Unassigned'}</td>
                    <td className="px-2 py-3 text-muted">{formatDateTime(lead.nextFollowUpAt)}</td>
                    <td className="px-2 py-3 text-right tabular-nums text-ink/85">
                      {formatPaise(lead.valuePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {leads.data && total > 0 ? (
          <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted">
            <p>
              Page {filters.page} of {pageCount} · {total} result{total === 1 ? '' : 's'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={filters.page <= 1}
                onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={filters.page >= pageCount}
                onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-paper/70 px-4 py-3">
      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl tabular-nums">{value}</p>
    </div>
  );
}

function AddLeadPanel({
  stages,
  onCancel,
  onCreated,
}: {
  stages: PipelineStageRow[];
  onCancel: () => void;
  onCreated: (leadId: string) => void;
}) {
  const create = useCreateLead();
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    company: '',
    city: '',
    source: 'manual',
    priority: 'normal',
    stageId: '',
    value: '',
    nextFollowUpAt: '',
    notes: '',
  });
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const lead = await create.mutateAsync({
        name: form.name.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        ...(form.company.trim() ? { company: form.company.trim() } : {}),
        ...(form.city.trim() ? { city: form.city.trim() } : {}),
        source: form.source as (typeof LEAD_SOURCE_KEYS)[number],
        priority: form.priority as (typeof LEAD_PRIORITIES)[number],
        ...(form.stageId ? { stageId: form.stageId } : {}),
        valuePaise: rupeesToPaise(form.value),
        nextFollowUpAt: fromDateTimeLocal(form.nextFollowUpAt),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      });
      onCreated(lead.id);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The lead could not be saved.');
    }
  }

  return (
    <Panel
      title="Add a lead"
      description="Phone numbers are stored as Indian E.164; duplicates are rejected."
    >
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Full name" htmlFor="add-name">
          <input
            id="add-name"
            className="input"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            placeholder="Priya Sharma"
            required
          />
        </Field>
        <Field label="Mobile number" htmlFor="add-phone">
          <input
            id="add-phone"
            className="input"
            inputMode="tel"
            value={form.phone}
            onChange={(event) => setForm({ ...form, phone: event.target.value })}
            placeholder="98765 43210"
            required
          />
        </Field>
        <Field label="Email (optional)" htmlFor="add-email">
          <input
            id="add-email"
            type="email"
            className="input"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
            placeholder="priya@company.in"
          />
        </Field>
        <Field label="Company (optional)" htmlFor="add-company">
          <input
            id="add-company"
            className="input"
            value={form.company}
            onChange={(event) => setForm({ ...form, company: event.target.value })}
          />
        </Field>
        <Field label="City (optional)" htmlFor="add-city">
          <input
            id="add-city"
            className="input"
            value={form.city}
            onChange={(event) => setForm({ ...form, city: event.target.value })}
          />
        </Field>
        <Field label="Source" htmlFor="add-source">
          <select
            id="add-source"
            className="select"
            value={form.source}
            onChange={(event) => setForm({ ...form, source: event.target.value })}
          >
            {LEAD_SOURCE_KEYS.map((source) => (
              <option key={source} value={source}>
                {LEAD_SOURCE_LABELS[source]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Priority" htmlFor="add-priority">
          <select
            id="add-priority"
            className="select"
            value={form.priority}
            onChange={(event) => setForm({ ...form, priority: event.target.value })}
          >
            {LEAD_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {LEAD_PRIORITY_LABELS[priority]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Stage" htmlFor="add-stage">
          <select
            id="add-stage"
            className="select"
            value={form.stageId}
            onChange={(event) => setForm({ ...form, stageId: event.target.value })}
          >
            <option value="">First stage</option>
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Deal value (₹, optional)" htmlFor="add-value">
          <input
            id="add-value"
            className="input"
            inputMode="numeric"
            value={form.value}
            onChange={(event) => setForm({ ...form, value: event.target.value })}
            placeholder="45000"
          />
        </Field>
        <Field label="Next follow-up (optional)" htmlFor="add-follow-up">
          <input
            id="add-follow-up"
            type="datetime-local"
            className="input"
            value={form.nextFollowUpAt}
            onChange={(event) => setForm({ ...form, nextFollowUpAt: event.target.value })}
          />
        </Field>
        <div className="sm:col-span-2 lg:col-span-3">
          <Field label="Notes (optional)" htmlFor="add-notes">
            <textarea
              id="add-notes"
              className="textarea"
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
              placeholder="Context worth keeping before the first call"
            />
          </Field>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-danger sm:col-span-2 lg:col-span-3">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-3 sm:col-span-2 lg:col-span-3">
          <button type="submit" disabled={create.isPending} className="btn-primary btn-sm">
            {create.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            Save lead
          </button>
          <button type="button" onClick={onCancel} className="btn-ghost btn-sm">
            Cancel
          </button>
        </div>
      </form>
    </Panel>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="field-label">
        {label}
      </label>
      {children}
    </div>
  );
}
