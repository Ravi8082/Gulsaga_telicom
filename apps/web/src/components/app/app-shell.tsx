// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ArrowRightLeft,
  BarChart3,
  ChevronDown,
  ClipboardList,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { PERMISSIONS, ROLE_LABELS, translate, type Locale, type Permission } from '@vaani/shared';
import { BrandMark } from '@/components/brand-mark';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { useSession, useSignOut, useSwitchOrganization } from '@/lib/session';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  key: string;
  icon?: typeof LayoutDashboard;
  permission?: Permission;
  /** Every listed permission is required. */
  permissions?: Permission[];
  anyPermission?: Permission[];
  comingSoon?: boolean;
}

const LEAD_VIEWS = [
  PERMISSIONS.LEADS_VIEW_OWN,
  PERMISSIONS.LEADS_VIEW_TEAM,
  PERMISSIONS.LEADS_VIEW_ALL,
];

const WORKSPACE: NavItem[] = [
  { href: '/app', key: 'nav.myDay', icon: LayoutDashboard },
  { href: '/app/leads', key: 'nav.leads', anyPermission: LEAD_VIEWS },
  { href: '/app/pipeline', key: 'nav.pipeline', anyPermission: LEAD_VIEWS },
  { href: '/app/import', key: 'nav.importLeads', anyPermission: LEAD_VIEWS },
  { href: '/app/follow-ups', key: 'nav.followUps', anyPermission: LEAD_VIEWS },
  {
    href: '/app/campaigns',
    key: 'nav.campaigns',
    permission: PERMISSIONS.CAMPAIGNS_MANAGE,
  },
  {
    href: '/app/team',
    key: 'nav.team',
    icon: UsersRound,
    anyPermission: [PERMISSIONS.REPORTS_VIEW, PERMISSIONS.CALLS_VIEW_TEAM],
  },
  {
    href: '/app/operations',
    key: 'nav.operations',
    icon: BarChart3,
    permissions: [PERMISSIONS.REPORTS_VIEW, PERMISSIONS.CALLS_VIEW_ALL],
  },
  { href: '/app/tasks', key: 'nav.tasks', anyPermission: LEAD_VIEWS },
  {
    href: '/app/incentives',
    key: 'nav.incentives',
    permission: PERMISSIONS.INCENTIVES_VIEW,
  },
  { href: '/app', key: 'nav.conversations', comingSoon: true },
  { href: '/app', key: 'nav.quotations', comingSoon: true },
  { href: '/app', key: 'nav.performance', comingSoon: true },
  { href: '/app', key: 'nav.aiCoach', comingSoon: true },
];

const ADMIN: NavItem[] = [
  { href: '/app/members', key: 'nav.members', icon: Users, permission: PERMISSIONS.MEMBERS_VIEW },
  { href: '/app/roles', key: 'nav.roles', icon: ShieldCheck, permission: PERMISSIONS.ROLES_MANAGE },
  {
    href: '/app/audit',
    key: 'nav.audit',
    icon: ArrowRightLeft,
    permission: PERMISSIONS.AUDIT_VIEW,
  },
  {
    href: '/app/lead-forms',
    key: 'nav.leadForms',
    icon: ClipboardList,
    permission: PERMISSIONS.INTEGRATIONS_MANAGE,
  },
  { href: '/app/plan', key: 'nav.billing', permission: PERMISSIONS.BILLING_VIEW },
  { href: '/app/settings', key: 'nav.profile', icon: Settings },
];

export function AppShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const session = useSession();
  const signOut = useSignOut();
  const switchOrg = useSwitchOrganization();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isOnboarding = pathname.startsWith('/app/onboarding');

  useEffect(() => {
    if (session.error) router.replace('/login');
  }, [session.error, router]);

  useEffect(() => {
    if (!session.data) return;
    if (!session.data.activeOrganization && !isOnboarding) router.replace('/app/onboarding');
    if (session.data.activeOrganization && isOnboarding && session.data.onboardingStep === null) {
      router.replace('/app');
    }
  }, [session.data, isOnboarding, router]);

  const me = session.data;

  if (session.isPending || !me) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center gap-3 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {translate(locale, 'state.loading')}
      </div>
    );
  }

  const permissions = new Set<Permission>(me.permissions);
  const org = me.activeOrganization;
  const roleLabel = org ? ROLE_LABELS[org.roleKey] : undefined;
  const isActive = (href: string) =>
    href === '/app' ? pathname === '/app' : pathname === href || pathname.startsWith(`${href}/`);
  const visibleWorkspace = WORKSPACE.filter(
    (item) =>
      (!item.permission || permissions.has(item.permission)) &&
      (!item.permissions || item.permissions.every((permission) => permissions.has(permission))) &&
      (!item.anyPermission || item.anyPermission.some((permission) => permissions.has(permission))),
  );

  const nav = (
    <nav aria-label="Application" className="flex flex-col gap-6">
      <div>
        <p className="px-3 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-muted">
          {translate(locale, 'app.workspace')}
        </p>
        <ul className="mt-2 space-y-0.5">
          {visibleWorkspace.map((item) => {
            if (item.comingSoon) {
              return (
                <li key={item.key}>
                  <span
                    title={translate(locale, 'state.soon')}
                    className="flex cursor-default items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-muted/70"
                  >
                    <span className="truncate">{translate(locale, item.key)}</span>
                    <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[0.58rem] uppercase tracking-[0.08em]">
                      {translate(locale, 'state.soon')}
                    </span>
                  </span>
                </li>
              );
            }
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  aria-current={isActive(item.href) ? 'page' : undefined}
                  className={cn(
                    'block rounded-lg px-3 py-2 text-sm transition',
                    isActive(item.href)
                      ? 'bg-ink/5 font-medium text-ink'
                      : 'text-ink/80 hover:bg-ink/5',
                  )}
                >
                  {translate(locale, item.key)}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <p className="px-3 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-muted">
          {translate(locale, 'app.administration')}
        </p>
        <ul className="mt-2 space-y-0.5">
          {ADMIN.filter((item) => !item.permission || permissions.has(item.permission)).map(
            (item) => {
              const Icon = item.icon;
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={pathname === item.href ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition',
                      pathname === item.href
                        ? 'bg-ink/5 font-medium text-ink'
                        : 'text-ink/80 hover:bg-ink/5',
                    )}
                  >
                    {Icon ? (
                      <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                    ) : null}
                    {translate(locale, item.key)}
                  </Link>
                </li>
              );
            },
          )}
        </ul>
      </div>
    </nav>
  );

  return (
    <div className="container-page grid gap-8 py-8 lg:grid-cols-[16rem_1fr]">
      <aside className="hidden lg:block">
        <div className="sticky top-24 space-y-6">
          <div className="card-surface space-y-4 p-4">
            <div>
              <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted">
                {translate(locale, 'app.workspace')}
              </p>
              <p className="mt-1 font-display text-lg leading-snug">
                {org?.name ?? translate(locale, 'app.noOrg')}
              </p>
              {org && roleLabel ? (
                <p className="mt-1 text-xs text-muted">
                  {locale === 'hi' ? roleLabel.hi : roleLabel.en}
                </p>
              ) : null}
            </div>

            {me.organizations.length > 1 ? (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button type="button" className="btn-secondary btn-sm w-full justify-between">
                    Switch workspace
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    className="z-50 min-w-[15rem] rounded-xl border border-line bg-raised p-1 shadow-lift"
                  >
                    {me.organizations.map((item) => (
                      <DropdownMenu.Item
                        key={item.id}
                        onSelect={() => switchOrg.mutate(item.id)}
                        className={cn(
                          'cursor-pointer rounded-lg px-3 py-2 text-sm outline-none transition data-[highlighted]:bg-ink/5',
                          item.id === org?.id ? 'text-accent' : 'text-ink/85',
                        )}
                      >
                        <span className="block font-medium">{item.name}</span>
                        <span className="block text-xs text-muted">
                          {ROLE_LABELS[item.roleKey]?.en}
                        </span>
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            ) : null}

            {org && !org.setupComplete ? (
              <Link href="/app/onboarding" className="btn-primary btn-sm w-full">
                {translate(locale, 'app.continueSetup')}
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>

          {nav}

          <div className="hairline space-y-3 pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-ink">{me.user.fullName}</p>
                <p className="truncate text-[0.7rem] text-muted">{me.user.email}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <LocaleSwitcher locale={locale} />
                <ThemeToggle locale={locale} />
              </div>
            </div>
            <button
              type="button"
              onClick={() => signOut.mutateAsync().then(() => router.replace('/login'))}
              className="btn-ghost btn-sm w-full justify-start"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              {translate(locale, 'auth.signOut')}
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <div className="mb-6 flex items-center justify-between gap-3 lg:hidden">
          <BrandMark />
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setMobileOpen((open) => !open)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line text-ink"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {mobileOpen ? (
          <div className="mb-6 rounded-2xl border border-line bg-raised/80 p-4 lg:hidden">
            {nav}
            <div className="hairline mt-4 space-y-3 pt-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-ink">{me.user.fullName}</p>
                  <p className="truncate text-[0.7rem] text-muted">{me.user.email}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <LocaleSwitcher locale={locale} />
                  <ThemeToggle locale={locale} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => signOut.mutateAsync().then(() => router.replace('/login'))}
                className="btn-ghost btn-sm w-full justify-start"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                {translate(locale, 'auth.signOut')}
              </button>
            </div>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}
