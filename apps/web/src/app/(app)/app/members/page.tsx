// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import {
  ASSIGNABLE_ROLES,
  PERMISSIONS,
  ROLE_LABELS,
  type InvitationRow,
  type MemberRow,
  type SystemRole,
} from '@vaani/shared';
import { Panel, PageHeader } from '@/components/app/panel';
import { StateDenied, StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import {
  useInviteMember,
  useInvitations,
  useMembers,
  useRevokeInvitation,
  useUpdateMember,
} from '@/lib/org';
import { usePermissions } from '@/lib/session';
import { useClientLocale } from '@/lib/use-client-locale';

const showMailboxHint = (process.env.NEXT_PUBLIC_NODE_ENV ?? 'development') !== 'production';
const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1').replace(
  /\/$/,
  '',
);

export default function MembersPage() {
  const permissions = usePermissions();
  const canView = permissions.has(PERMISSIONS.MEMBERS_VIEW);
  const members = useMembers(canView);
  const update = useUpdateMember();
  const [confirm, setConfirm] = useState<{
    member: MemberRow;
    next: 'active' | 'suspended';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!canView) return <StateDenied />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        description="Everyone who can open this workspace, the role they hold and whether their seat is active. Roles decide scope; row-level security enforces it."
      />

      <Panel
        title="People"
        description={
          members.data
            ? `${members.data.length} account${members.data.length === 1 ? '' : 's'} with access.`
            : undefined
        }
      >
        {members.isPending ? (
          <StateLoading />
        ) : members.isError ? (
          <StateError error={members.error} onRetry={() => void members.refetch()} />
        ) : members.data.length === 0 ? (
          <StateEmpty title="Only you so far" body="Invite the rest of the team below." />
        ) : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm">
              <caption className="sr-only">Workspace members</caption>
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Name
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Role
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Team
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Joined
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {members.data.map((member) => (
                  <tr key={member.memberId}>
                    <td className="px-2 py-3">
                      <p className="font-medium text-ink">{member.fullName}</p>
                      <p className="text-xs text-muted">{member.email}</p>
                    </td>
                    <td className="px-2 py-3">
                      {permissions.has(PERMISSIONS.MEMBERS_MANAGE) ? (
                        <select
                          className="select max-w-[11rem] py-1.5 text-xs"
                          value={member.roleKey}
                          aria-label={`Role for ${member.fullName}`}
                          disabled={update.isPending}
                          onChange={(event) => {
                            setError(null);
                            update.mutate({
                              memberId: member.memberId,
                              roleKey: event.target.value,
                            });
                          }}
                        >
                          {(isAssignable(member.roleKey)
                            ? ASSIGNABLE_ROLES
                            : ([member.roleKey, ...ASSIGNABLE_ROLES] as SystemRole[])
                          )
                            .filter((role, index, all) => all.indexOf(role) === index)
                            .map((role) => (
                              <option key={role} value={role}>
                                {ROLE_LABELS[role]?.en ?? role}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <span>{ROLE_LABELS[member.roleKey]?.en ?? member.roleKey}</span>
                      )}
                    </td>
                    <td className="px-2 py-3 text-muted">{member.teamName ?? '—'}</td>
                    <td className="px-2 py-3">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs ${
                          member.status === 'active'
                            ? 'border-accent/40 bg-accent/10 text-accent-strong'
                            : 'border-line text-muted'
                        }`}
                      >
                        {member.status}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-muted">
                      {member.joinedAt ? new Date(member.joinedAt).toLocaleDateString() : '—'}
                    </td>
                    <td className="px-2 py-3 text-right">
                      {permissions.has(PERMISSIONS.MEMBERS_MANAGE) &&
                      member.status !== 'invited' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setReason('');
                            setError(null);
                            setConfirm({
                              member,
                              next: member.status === 'active' ? 'suspended' : 'active',
                            });
                          }}
                          className="btn-secondary btn-sm"
                        >
                          {member.status === 'active' ? 'Suspend seat' : 'Restore seat'}
                        </button>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {update.isError ? <FieldError error={update.error} /> : null}
        {error ? <FieldError error={error} /> : null}

        {confirm ? (
          <div className="mt-5 rounded-xl border border-line bg-paper/60 p-4">
            <p className="text-sm font-medium text-ink">
              {confirm.next === 'suspended'
                ? `Suspend ${confirm.member.fullName}'s seat?`
                : `Restore ${confirm.member.fullName}'s seat?`}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Suspension keeps the record and the audit trail; the account can no longer open this
              workspace. Their leads stay assigned until you reassign them (Phase 2).
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1">
                <label htmlFor="status-reason" className="field-label">
                  Reason (written to the audit log)
                </label>
                <input
                  id="status-reason"
                  className="input"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Left the sales floor"
                />
              </div>
              <button
                type="button"
                disabled={update.isPending || reason.trim().length < 3}
                onClick={() => {
                  update.mutate(
                    {
                      memberId: confirm.member.memberId,
                      status: confirm.next,
                      reason: reason.trim(),
                    },
                    { onSuccess: () => setConfirm(null) },
                  );
                }}
                className="btn-primary btn-sm"
              >
                {update.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                Confirm
              </button>
              <button type="button" onClick={() => setConfirm(null)} className="btn-ghost btn-sm">
                Cancel
              </button>
            </div>
            {reason.length > 0 && reason.trim().length < 3 ? (
              <p className="field-error">Give at least three characters.</p>
            ) : null}
          </div>
        ) : null}
      </Panel>

      <Invitations />

      <p className="text-xs leading-relaxed text-muted">
        Removing a person from the organization entirely is not built yet — suspension is the Phase
        1 control, and hard deletion is a DPDP-governed flow planned with data export in Phase 7.
      </p>
    </div>
  );
}

function isAssignable(role: string): boolean {
  return (ASSIGNABLE_ROLES as readonly string[]).includes(role);
}

function FieldError({ error }: { error: unknown }) {
  return (
    <p role="alert" className="mt-4 text-sm text-danger">
      {error instanceof ApiError ? error.message : 'That change could not be saved.'}
    </p>
  );
}

function Invitations() {
  const permissions = usePermissions();
  const canInvite = permissions.has(PERMISSIONS.MEMBERS_INVITE);
  const invitations = useInvitations(canInvite);
  const invite = useInviteMember();
  const revoke = useRevokeInvitation();
  const locale = useClientLocale();
  const [email, setEmail] = useState('');
  const [roleKey, setRoleKey] = useState<string>('agent');
  const [teamName, setTeamName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (!canInvite) return null;

  async function send(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSentTo(null);
    try {
      const row = await invite.mutateAsync({
        email,
        roleKey,
        teamName: teamName.trim().length > 0 ? teamName.trim() : undefined,
      });
      setSentTo(row.email);
      setEmail('');
      setTeamName('');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The invitation could not be sent.');
    }
  }

  const pending = (invitations.data ?? []).filter((row: InvitationRow) => row.status === 'pending');

  return (
    <Panel
      title="Invitations"
      description="Invitations are single-use tokens bound to one email and one role. They expire on their own."
    >
      <form
        onSubmit={send}
        className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem_minmax(0,1fr)_auto]"
      >
        <div>
          <label htmlFor="inv-email" className="field-label">
            Work email
          </label>
          <input
            id="inv-email"
            type="email"
            className="input"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="agent@company.in"
            required
          />
        </div>
        <div>
          <label htmlFor="inv-role" className="field-label">
            Role
          </label>
          <select
            id="inv-role"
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
        </div>
        <div>
          <label htmlFor="inv-team" className="field-label">
            Team (optional)
          </label>
          <input
            id="inv-team"
            className="input"
            value={teamName}
            onChange={(event) => setTeamName(event.target.value)}
            placeholder="Mumbai outbound"
          />
        </div>
        <div className="flex items-end">
          <button type="submit" disabled={invite.isPending} className="btn-primary btn-sm">
            {invite.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            Send invite
          </button>
        </div>
      </form>

      <p className="mt-3 text-xs leading-relaxed text-muted">
        {ROLE_LABELS[roleKey as SystemRole]?.description}
      </p>

      {sentTo ? (
        <p
          role="status"
          className="mt-4 rounded-xl border border-accent/30 bg-accent/5 px-4 py-3 text-sm text-accent-strong"
        >
          Invitation recorded for {sentTo}.
          {showMailboxHint ? (
            <>
              {' '}
              Local development: read it in the file mailbox at{' '}
              <a href={`${API_BASE}/public/dev-mailbox`} className="link-quiet break-all">
                {API_BASE}/public/dev-mailbox
              </a>{' '}
              and open the link it contains.
            </>
          ) : null}
        </p>
      ) : null}
      {error ? <FieldError error={error} /> : null}

      <div className="mt-5">
        <h3 className="text-sm font-semibold text-ink">Open invitations</h3>
        {invitations.isPending ? (
          <StateLoading />
        ) : invitations.isError ? (
          <StateError error={invitations.error} onRetry={() => void invitations.refetch()} />
        ) : pending.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nothing pending right now.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
            {pending.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink">{row.email}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {ROLE_LABELS[row.roleKey]?.en ?? row.roleKey} · invited by {row.invitedByName} ·
                    expires {new Date(row.expiresAt).toLocaleDateString()}
                  </p>
                  {row.inviteUrl ? (
                    <a href={row.inviteUrl} className="link-quiet mt-1 block break-all text-xs">
                      {row.inviteUrl}
                    </a>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => revoke.mutate(row.id)}
                    disabled={revoke.isPending}
                    className="btn-ghost btn-sm"
                  >
                    Revoke
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
