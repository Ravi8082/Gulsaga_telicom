// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import {
  ALL_PERMISSIONS,
  PERMISSIONS,
  PERMISSION_LABELS,
  ROLE_LABELS,
  SYSTEM_ROLES,
  permissionsForRole,
  type Permission,
  type SystemRole,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied, StateError, StateLoading } from '@/components/app/state';
import { useRoles } from '@/lib/org';
import { usePermissions, useSession } from '@/lib/session';
import { useClientLocale } from '@/lib/use-client-locale';

/** Permissions that only matter once the calling modules exist. */
const PHASE_GATED: Permission[] = [
  PERMISSIONS.LEADS_VIEW_OWN,
  PERMISSIONS.LEADS_VIEW_TEAM,
  PERMISSIONS.LEADS_VIEW_ALL,
  PERMISSIONS.LEADS_ASSIGN,
  PERMISSIONS.LEADS_EXPORT,
  PERMISSIONS.QA_REVIEW,
  PERMISSIONS.REPORTS_VIEW,
  PERMISSIONS.INTEGRATIONS_MANAGE,
  PERMISSIONS.API_KEYS_MANAGE,
  PERMISSIONS.DATA_EXPORT,
  PERMISSIONS.DATA_DELETE,
  PERMISSIONS.BILLING_MANAGE,
];

export default function RolesPage() {
  const permissions = usePermissions();
  const session = useSession();
  const roles = useRoles(permissions.has(PERMISSIONS.ROLES_MANAGE));
  const locale = useClientLocale();

  if (!permissions.has(PERMISSIONS.ROLES_MANAGE)) return <StateDenied />;

  const myRole = session.data?.activeOrganization?.roleKey;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles and permissions"
        description="Six system roles cover every Phase 1 permission. The matrix below is generated from the same table the API checks on each request."
      />

      <Panel
        title="What each role holds"
        description="A tick means the backend grants it. Hiding a button is never the control."
      >
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <caption className="sr-only">Role permission matrix</caption>
            <thead>
              <tr className="border-b border-line text-left">
                <th
                  scope="col"
                  className="px-2 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                >
                  Permission
                </th>
                {SYSTEM_ROLES.map((role) => (
                  <th key={role} scope="col" className="px-2 py-2 text-center">
                    <span className="block font-medium text-ink">
                      {ROLE_LABELS[role as SystemRole][locale === 'hi' ? 'hi' : 'en']}
                    </span>
                    {role === myRole ? (
                      <span className="mt-0.5 block text-[0.65rem] uppercase tracking-[0.1em] text-accent">
                        you
                      </span>
                    ) : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ALL_PERMISSIONS.map((permission) => (
                <tr key={permission}>
                  <th scope="row" className="px-2 py-2.5 text-left font-normal text-ink/90">
                    {PERMISSION_LABELS[permission]}
                    {PHASE_GATED.includes(permission) ? (
                      <span className="ml-2 text-[0.65rem] uppercase tracking-[0.1em] text-muted">
                        phase 2+
                      </span>
                    ) : null}
                  </th>
                  {SYSTEM_ROLES.map((role) => (
                    <td key={role} className="px-2 py-2.5 text-center">
                      {permissionsForRole(role).includes(permission) ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full bg-accent inline-block"
                          />
                          <span className="sr-only">Allowed for {role}</span>
                        </>
                      ) : (
                        <span className="text-muted/40" aria-hidden="true">
                          —
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Roles in this workspace"
        description="System roles are shared and cannot be edited. Custom roles arrive with the role editor."
      >
        {roles.isPending ? (
          <StateLoading />
        ) : roles.isError ? (
          <StateError error={roles.error} onRetry={() => void roles.refetch()} />
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {(roles.data ?? []).map((role) => (
              <li
                key={role.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-medium text-ink">{role.name}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    key <span className="text-ink">{role.key}</span> ·{' '}
                    {role.isSystem ? 'system role' : 'custom role'} · {role.permissionCount}{' '}
                    permissions
                  </p>
                </div>
                <p className="max-w-md text-xs leading-relaxed text-muted">
                  {ROLE_LABELS[role.key as SystemRole]?.description ??
                    'Custom roles are not editable yet.'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Not built yet">
        <ul className="space-y-2 text-sm leading-relaxed text-muted">
          <li>
            · Creating or editing custom roles — planned with the permission editor in Phase 3.
          </li>
          <li>
            · Ownership transfer — an owner cannot hand over the workspace from this screen yet.
          </li>
          <li>· Permission change history beyond the audit log entries written today.</li>
        </ul>
        <p className="mt-4 text-xs leading-relaxed text-muted">
          Every role change you make on the members screen is written to the audit log with the
          actor, the target and the reason you supplied.
        </p>
      </Panel>
    </div>
  );
}
