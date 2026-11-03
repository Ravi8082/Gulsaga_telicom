// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { Fragment, useId, useMemo, useState, type FormEvent } from 'react';
import { Loader2, Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  INCENTIVE_METRICS,
  INCENTIVE_METRIC_LABELS,
  MAX_INCENTIVE_RULE_DESCRIPTION_LENGTH,
  MAX_INCENTIVE_RULE_NAME_LENGTH,
  MAX_INCENTIVE_TIERS,
  PERMISSIONS,
  ROLE_LABELS,
  isSystemRole,
  tiersAreContiguous,
  type IncentiveMetric,
  type IncentiveRuleDetail,
  type IncentiveRuleRow,
  type IncentiveTier,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied, StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import {
  formatDayLabel,
  formatInr,
  todayInIst,
  useAddIncentiveRuleVersion,
  useCreateIncentiveRule,
  useIncentivePreview,
  useIncentiveRules,
  useUpdateIncentiveRule,
} from '@/lib/incentives';
import { usePermissions, useSession } from '@/lib/session';
import { cn } from '@/lib/utils';

function metricUnit(metric: IncentiveMetric): string {
  if (metric === 'connected_calls') return 'connected calls';
  if (metric === 'talk_minutes') return 'talk minutes';
  return 'won leads';
}

function roleName(roleKey: string | null): string {
  if (!roleKey) return 'No role';
  return isSystemRole(roleKey) ? ROLE_LABELS[roleKey].en : roleKey;
}

function tierRange(tier: IncentiveTier): string {
  return tier.toUnits === null ? `${tier.fromUnits}+` : `${tier.fromUnits}–${tier.toUnits - 1}`;
}

function slabSummary(tiers: IncentiveTier[]): string {
  if (tiers.length === 0) return 'No slabs saved';
  return tiers
    .map((tier) => `${tierRange(tier)} at ${formatInr(tier.ratePerUnitInr)}/unit`)
    .join(' · ');
}

export default function IncentivesPage() {
  const session = useSession();
  const permissions = usePermissions();
  const canView = permissions.has(PERMISSIONS.INCENTIVES_VIEW);
  const canManage = permissions.has(PERMISSIONS.INCENTIVES_MANAGE);

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const invalidRange = Boolean(from && to && from > to);

  const preview = useIncentivePreview(from || undefined, to || undefined, canView && !invalidRange);
  const rules = useIncentiveRules(canView);

  if (session.isPending) return <StateLoading />;
  if (!canView) return <StateDenied />;

  const scope = permissions.has(PERMISSIONS.LEADS_VIEW_ALL)
    ? 'everyone in this workspace'
    : permissions.has(PERMISSIONS.LEADS_VIEW_TEAM)
      ? 'your team'
      : 'you';
  const ruleRows = rules.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Incentives"
        description="Estimate what each person earns from connected calls, talk minutes and won leads. These are projections from the activity already logged — nothing here is paid out or written to a ledger."
        actions={
          <>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs text-muted">
                From
                <input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                  className="input mt-1 block w-40"
                />
              </label>
              <label className="text-xs text-muted">
                To
                <input
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  className="input mt-1 block w-40"
                />
              </label>
              <button
                type="button"
                onClick={() => void preview.refetch()}
                className="btn-secondary btn-sm"
                disabled={preview.isFetching || invalidRange}
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', preview.isFetching && 'animate-spin')}
                  aria-hidden="true"
                />
                Refresh
              </button>
            </div>
            {canManage && !creating ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setNotice(null);
                  setCreating(true);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New rule
              </button>
            ) : null}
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

      {invalidRange ? (
        <p className="text-sm text-danger" role="alert">
          The end date must be on or after the start date.
        </p>
      ) : null}

      <Panel
        title="Estimate"
        description={`Showing ${scope}. Days are counted in the workspace timezone. With no dates chosen, this month is used.`}
        actions={
          preview.data ? (
            <span className="chip">
              {formatInr(preview.data.totalInr)}
              <span className="normal-case tracking-normal">total estimate</span>
            </span>
          ) : null
        }
      >
        {invalidRange ? (
          <p className="text-sm text-muted">Fix the dates above to see the estimate.</p>
        ) : preview.isPending ? (
          <StateLoading />
        ) : preview.isError ? (
          <StateError error={preview.error} onRetry={() => void preview.refetch()} />
        ) : preview.data.members.length === 0 ? (
          <StateEmpty
            title="Nobody to estimate yet"
            body="Add active team members and log calls or wins in this range to see an estimate."
          />
        ) : (
          <>
            <p className="-mt-1 mb-3 text-xs text-muted">
              {formatDayLabel(preview.data.from)} to {formatDayLabel(preview.data.to)} ·{' '}
              {preview.data.timezone} ·{' '}
              {preview.data.rules.length === 1
                ? '1 active rule'
                : `${preview.data.rules.length} active rules`}
            </p>

            {preview.data.rules.length === 0 ? (
              <p className="mb-3 text-sm leading-relaxed text-muted">
                No active rules apply to this period, so every estimate is zero. A rule takes effect
                from its effective date — a rule dated later will not pay for an earlier range.
              </p>
            ) : null}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[38rem] text-sm">
                <caption className="sr-only">Estimated incentive by person</caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                    <th scope="col" className="px-2 py-2 font-semibold">
                      Person
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Calls
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Connected
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Talk min
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Won
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Estimate
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {preview.data.members.map((member) => (
                    <Fragment key={member.userId}>
                      <tr>
                        <th scope="row" className="px-2 py-3 text-left align-top font-medium">
                          <span className="block text-ink">{member.name}</span>
                          <span className="block text-xs font-normal text-muted">
                            {roleName(member.roleKey)}
                          </span>
                        </th>
                        <td className="px-2 py-3 text-right tabular-nums">{member.calls}</td>
                        <td className="px-2 py-3 text-right tabular-nums">
                          {member.connectedCalls}
                        </td>
                        <td className="px-2 py-3 text-right tabular-nums">{member.talkMinutes}</td>
                        <td className="px-2 py-3 text-right tabular-nums">{member.wonLeads}</td>
                        <td className="px-2 py-3 text-right font-medium tabular-nums">
                          {member.totalInr > 0 ? (
                            <span className="text-accent-strong">{formatInr(member.totalInr)}</span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td colSpan={6} className="px-2 pb-3">
                          {member.lines.length === 0 ? (
                            <p className="text-xs text-muted">
                              No qualifying activity in this range.
                            </p>
                          ) : (
                            <ul className="flex flex-wrap gap-1.5">
                              {member.lines.map((line) => (
                                <li
                                  key={line.ruleId}
                                  className="rounded-full border border-line px-2 py-0.5 text-xs text-muted"
                                >
                                  {line.ruleName} v{line.version} ·{' '}
                                  {line.units.toLocaleString('en-IN')} {metricUnit(line.metric)} ={' '}
                                  <span className="text-ink">{formatInr(line.amountInr)}</span>
                                  {line.capApplied
                                    ? ` (capped from ${formatInr(line.rawAmountInr)})`
                                    : ''}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line">
                    <td
                      colSpan={5}
                      className="px-2 py-3 text-right text-xs uppercase tracking-[0.12em] text-muted"
                    >
                      Total estimate
                    </td>
                    <td className="px-2 py-3 text-right font-display text-lg text-accent-strong">
                      {formatInr(preview.data.totalInr)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Panel>

      {creating ? (
        <NewRulePanel
          onClose={() => setCreating(false)}
          onCreated={(rule) => {
            setCreating(false);
            setNotice(`“${rule.name}” created with version 1.`);
          }}
        />
      ) : null}

      <Panel
        title="Rules"
        description="Each change creates a new version. A version applies from its effective date onward; earlier periods keep the version they had."
      >
        {rules.isPending ? (
          <StateLoading />
        ) : rules.isError ? (
          <StateError error={rules.error} onRetry={() => void rules.refetch()} />
        ) : ruleRows.length === 0 ? (
          <StateEmpty
            title="No incentive rules yet"
            body="A rule turns one activity metric into a rupee estimate using rate slabs and an optional cap."
          />
        ) : (
          <ul className="space-y-3">
            {ruleRows.map((rule) => (
              <li key={rule.id}>
                <RuleCard rule={rule} canManage={canManage} onNotice={setNotice} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="How the estimate is worked out">
        <ul className="space-y-2 text-sm leading-relaxed text-muted">
          <li>
            · Connected calls are calls a person answered (connected, interested, not interested or
            callback). Every call still counts in the Calls column.
          </li>
          <li>
            · Talk minutes are whole minutes of call duration. A call is counted on the day it
            started, in the workspace timezone.
          </li>
          <li>
            · A won lead counts on the day it moved into a won stage, and goes to the lead&apos;s
            current owner. Reassigning a lead moves its win with it.
          </li>
          <li>
            · Each unit earns the rate of the slab it falls in. A cap, if set, applies after the
            slabs. Partial units are dropped — nine connected calls at a &ldquo;10 and above&rdquo;
            rate are all paid at the lower rate.
          </li>
          <li>
            · Previews never create a payout, invoice or ledger entry. Final payouts, deductions and
            payroll stay outside this CRM.
          </li>
        </ul>
      </Panel>
    </div>
  );
}

// --------------------------------------------------------------------- rules

function RuleCard({
  rule,
  canManage,
  onNotice,
}: {
  rule: IncentiveRuleRow;
  canManage: boolean;
  onNotice: (message: string) => void;
}) {
  const update = useUpdateIncentiveRule();
  const [versioning, setVersioning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = rule.currentVersion;
  const toggling = update.isPending;

  function toggleActive() {
    setError(null);
    update.mutate(
      { id: rule.id, input: { isActive: !rule.isActive } },
      {
        onSuccess: () => {
          setVersioning(false);
          onNotice(rule.isActive ? `“${rule.name}” paused.` : `“${rule.name}” is active again.`);
        },
        onError: (caught) =>
          setError(caught instanceof ApiError ? caught.message : 'The rule could not be updated.'),
      },
    );
  }

  return (
    <article className="rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-lg leading-snug">{rule.name}</h3>
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                rule.isActive
                  ? 'border-accent/30 bg-accent/5 text-accent-strong'
                  : 'border-line text-muted',
              )}
            >
              {rule.isActive ? 'Active' : 'Paused'}
            </span>
            <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">
              {INCENTIVE_METRIC_LABELS[rule.metric]}
            </span>
          </div>
          {rule.description ? (
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{rule.description}</p>
          ) : null}
          <p className="mt-2 text-xs leading-relaxed text-muted">
            {current ? (
              <>
                Version {current.version} of {rule.versionCount} · effective{' '}
                {formatDayLabel(current.effectiveFrom)} ·{' '}
                {current.capInr === null ? 'no cap' : `capped at ${formatInr(current.capInr)}`}
              </>
            ) : (
              'No version saved yet'
            )}
          </p>
          {current ? (
            <p className="mt-1 text-xs leading-relaxed text-ink/80">{slabSummary(current.tiers)}</p>
          ) : null}
        </div>

        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={toggleActive}
              disabled={toggling}
            >
              {toggling ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : rule.isActive ? (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {rule.isActive ? 'Pause' : 'Resume'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setVersioning((open) => !open)}
              aria-expanded={versioning}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New version
            </button>
          </div>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {versioning ? (
        <NewVersionPanel
          rule={rule}
          onClose={() => setVersioning(false)}
          onSaved={(next) => {
            setVersioning(false);
            onNotice(
              `“${rule.name}” now has version ${next.versionCount}, effective ${formatDayLabel(
                next.currentVersion?.effectiveFrom ?? '',
              )}.`,
            );
          }}
        />
      ) : null}
    </article>
  );
}

// --------------------------------------------------------------------- forms

interface TierDraft {
  toUnits: string;
  ratePerUnitInr: string;
}

function draftFromTiers(tiers: IncentiveTier[]): TierDraft[] {
  if (tiers.length === 0) return [{ toUnits: '', ratePerUnitInr: '' }];
  return tiers.map((tier) => ({
    toUnits: tier.toUnits === null ? '' : String(tier.toUnits),
    ratePerUnitInr: String(tier.ratePerUnitInr),
  }));
}

/** Returns the parsed slabs, or a message the form can show. */
function tiersFromDraft(rows: TierDraft[]): IncentiveTier[] | string {
  if (rows.length === 0) return 'Add at least one slab.';
  if (rows.length > MAX_INCENTIVE_TIERS) {
    return `Keep it to ${MAX_INCENTIVE_TIERS} slabs or fewer.`;
  }
  const tiers: IncentiveTier[] = [];
  let fromUnits = 0;
  for (const [index, row] of rows.entries()) {
    const last = index === rows.length - 1;
    const rate = row.ratePerUnitInr.trim() === '' ? Number.NaN : Number(row.ratePerUnitInr);
    if (!Number.isFinite(rate) || rate < 0) {
      return `Slab ${index + 1} needs a rate of zero or more.`;
    }
    if (last) {
      if (row.toUnits.trim() !== '') return 'The last slab must stay open-ended.';
      tiers.push({ fromUnits, toUnits: null, ratePerUnitInr: rate });
      continue;
    }
    if (row.toUnits.trim() === '') {
      return `Only the last slab can stay open-ended — fill in where slab ${index + 1} ends.`;
    }
    const toUnits = Number(row.toUnits);
    if (!Number.isInteger(toUnits) || toUnits <= fromUnits) {
      return `Slab ${index + 1} must end on a whole number above ${fromUnits}.`;
    }
    tiers.push({ fromUnits, toUnits, ratePerUnitInr: rate });
    fromUnits = toUnits;
  }
  if (!tiersAreContiguous(tiers)) {
    return 'Slabs must meet without gaps or overlaps and the last one must stay open-ended.';
  }
  return tiers;
}

function parseCap(value: string): number | null | string {
  if (value.trim() === '') return null;
  const cap = Number(value);
  if (!Number.isFinite(cap) || cap < 0) return 'A cap must be zero or more, or left blank.';
  return cap;
}

function validateDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function NewRulePanel({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (rule: IncentiveRuleDetail) => void;
}) {
  const uid = useId();
  const create = useCreateIncentiveRule();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [metric, setMetric] = useState<IncentiveMetric>('connected_calls');
  const [rows, setRows] = useState<TierDraft[]>([{ toUnits: '', ratePerUnitInr: '' }]);
  const [cap, setCap] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(todayInIst());
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError('Name the rule.');
      return;
    }
    const tiers = tiersFromDraft(rows);
    if (typeof tiers === 'string') {
      setError(tiers);
      return;
    }
    const capInr = parseCap(cap);
    if (typeof capInr === 'string') {
      setError(capInr);
      return;
    }
    if (!validateDay(effectiveFrom)) {
      setError('Choose the day this rule starts paying from.');
      return;
    }
    setError(null);
    create.mutate(
      {
        name: name.trim(),
        description: description.trim() ? description.trim() : undefined,
        metric,
        tiers,
        capInr,
        effectiveFrom,
      },
      {
        onSuccess: onCreated,
        onError: (caught) =>
          setError(caught instanceof ApiError ? caught.message : 'The rule could not be created.'),
      },
    );
  }

  return (
    <section className="card-surface p-5 sm:p-6">
      <h2 className="font-display text-xl leading-snug">New incentive rule</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">
        One rule pays for one metric. Split the rate into slabs and set a cap if the bonus should
        stop growing.
      </p>

      <form onSubmit={submit} className="mt-5 space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor={`${uid}-name`} className="field-label">
              Rule name
            </label>
            <input
              id={`${uid}-name`}
              className="input"
              value={name}
              maxLength={MAX_INCENTIVE_RULE_NAME_LENGTH}
              required
              onChange={(event) => setName(event.target.value)}
              placeholder="Floor connect bonus"
            />
          </div>
          <div>
            <label htmlFor={`${uid}-metric`} className="field-label">
              Metric
            </label>
            <select
              id={`${uid}-metric`}
              className="select"
              value={metric}
              onChange={(event) => setMetric(event.target.value as IncentiveMetric)}
            >
              {INCENTIVE_METRICS.map((option) => (
                <option key={option} value={option}>
                  {INCENTIVE_METRIC_LABELS[option]}
                </option>
              ))}
            </select>
            <p className="field-hint">The metric is fixed once the rule exists.</p>
          </div>
        </div>

        <div>
          <label htmlFor={`${uid}-description`} className="field-label">
            Description <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={`${uid}-description`}
            className="input"
            value={description}
            maxLength={MAX_INCENTIVE_RULE_DESCRIPTION_LENGTH}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Paid monthly on connected calls"
          />
        </div>

        <TierEditor rows={rows} onChange={setRows} />

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor={`${uid}-cap`} className="field-label">
              Cap in rupees <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id={`${uid}-cap`}
              type="number"
              min={0}
              step="0.01"
              className="input"
              value={cap}
              onChange={(event) => setCap(event.target.value)}
              placeholder="Leave blank for no cap"
            />
            <p className="field-hint">Applies after the slabs, per person per period.</p>
          </div>
          <div>
            <label htmlFor={`${uid}-from`} className="field-label">
              Effective from
            </label>
            <input
              id={`${uid}-from`}
              type="date"
              className="input"
              value={effectiveFrom}
              required
              onChange={(event) => setEffectiveFrom(event.target.value)}
            />
            <p className="field-hint">
              Periods ending before this day are not affected by this version.
            </p>
          </div>
        </div>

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
            Create rule
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

function NewVersionPanel({
  rule,
  onClose,
  onSaved,
}: {
  rule: IncentiveRuleRow;
  onClose: () => void;
  onSaved: (rule: IncentiveRuleDetail) => void;
}) {
  const uid = useId();
  const addVersion = useAddIncentiveRuleVersion();
  const [rows, setRows] = useState<TierDraft[]>(() =>
    draftFromTiers(rule.currentVersion?.tiers ?? []),
  );
  const [cap, setCap] = useState(
    rule.currentVersion?.capInr === null || rule.currentVersion?.capInr === undefined
      ? ''
      : String(rule.currentVersion.capInr),
  );
  const [effectiveFrom, setEffectiveFrom] = useState(todayInIst());
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const tiers = tiersFromDraft(rows);
    if (typeof tiers === 'string') {
      setError(tiers);
      return;
    }
    const capInr = parseCap(cap);
    if (typeof capInr === 'string') {
      setError(capInr);
      return;
    }
    if (!validateDay(effectiveFrom)) {
      setError('Choose the day this version starts paying from.');
      return;
    }
    const known = rule.currentVersion?.effectiveFrom;
    if (known && effectiveFrom <= known) {
      setError(`This version must start after the current version (${formatDayLabel(known)}).`);
      return;
    }
    setError(null);
    addVersion.mutate(
      { id: rule.id, input: { tiers, capInr, effectiveFrom } },
      {
        onSuccess: onSaved,
        onError: (caught) =>
          setError(caught instanceof ApiError ? caught.message : 'The version could not be saved.'),
      },
    );
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-5 rounded-xl border border-line p-4">
      <div>
        <h4 className="font-display text-lg leading-snug">
          New version of {rule.currentVersion ? `v${rule.currentVersion.version}` : 'this rule'}
        </h4>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          The previous version stays intact for earlier periods.
        </p>
      </div>

      <TierEditor rows={rows} onChange={setRows} />

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-cap`} className="field-label">
            Cap in rupees <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={`${uid}-cap`}
            type="number"
            min={0}
            step="0.01"
            className="input"
            value={cap}
            onChange={(event) => setCap(event.target.value)}
            placeholder="Leave blank for no cap"
          />
        </div>
        <div>
          <label htmlFor={`${uid}-from`} className="field-label">
            Effective from
          </label>
          <input
            id={`${uid}-from`}
            type="date"
            className="input"
            value={effectiveFrom}
            required
            onChange={(event) => setEffectiveFrom(event.target.value)}
          />
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary btn-sm" disabled={addVersion.isPending}>
          {addVersion.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Save version
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function TierEditor({
  rows,
  onChange,
}: {
  rows: TierDraft[];
  onChange: (rows: TierDraft[]) => void;
}) {
  const fromUnits = useMemo(() => {
    const starts: number[] = [];
    let from = 0;
    for (const row of rows) {
      starts.push(from);
      const upper = Number(row.toUnits);
      if (row.toUnits.trim() !== '' && Number.isInteger(upper) && upper > from) from = upper;
    }
    return starts;
  }, [rows]);

  function setRow(index: number, patch: Partial<TierDraft>) {
    onChange(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  }

  function addRow() {
    const lastRate = rows[rows.length - 1]?.ratePerUnitInr ?? '';
    onChange([...rows, { toUnits: '', ratePerUnitInr: lastRate }]);
  }

  function removeRow(index: number) {
    if (rows.length === 1) return;
    onChange(rows.filter((_, position) => position !== index));
  }

  return (
    <fieldset className="rounded-xl border border-line p-3">
      <legend className="field-label px-1">Rate slabs</legend>
      <div className="grid grid-cols-[3.5rem_1fr_1fr_2rem] items-center gap-2 px-1 text-[11px] uppercase tracking-[0.1em] text-muted">
        <span>From</span>
        <span>Up to</span>
        <span>Rate ₹</span>
        <span className="sr-only">Remove</span>
      </div>
      <div className="mt-1 space-y-2">
        {rows.map((row, index) => {
          const last = index === rows.length - 1;
          const start = fromUnits[index] ?? 0;
          return (
            <div key={index} className="grid grid-cols-[3.5rem_1fr_1fr_2rem] items-center gap-2">
              <span className="text-sm text-ink">{start}</span>
              {last ? (
                <span className="text-sm text-muted">No limit</span>
              ) : (
                <input
                  aria-label={`Slab ${index + 1} upper bound`}
                  type="number"
                  min={start + 1}
                  step={1}
                  className="input"
                  value={row.toUnits}
                  onChange={(event) => setRow(index, { toUnits: event.target.value })}
                  placeholder={`Above ${start}`}
                />
              )}
              <input
                aria-label={`Slab ${index + 1} rate per unit`}
                type="number"
                min={0}
                step="0.01"
                className="input"
                value={row.ratePerUnitInr}
                onChange={(event) => setRow(index, { ratePerUnitInr: event.target.value })}
                placeholder="0"
              />
              <button
                type="button"
                aria-label={`Remove slab ${index + 1}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-ink/5 hover:text-danger disabled:opacity-40"
                disabled={rows.length === 1}
                onClick={() => removeRow(index)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={addRow}
          disabled={rows.length >= MAX_INCENTIVE_TIERS}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add slab
        </button>
        <p className="text-xs text-muted">
          Up to {MAX_INCENTIVE_TIERS} slabs. Each ends where the next begins; the last has no upper
          limit.
        </p>
      </div>
    </fieldset>
  );
}
