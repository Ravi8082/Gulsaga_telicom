// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash as hashPassword, verify as verifyPassword } from '@node-rs/argon2';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  API_KEY_SCOPES,
  API_KEY_TOKEN_PREFIX,
  firstIncompleteStep,
  isSetupComplete,
  normalizeOnboardingProgress,
  permissionsForApiScopes,
  type ApiKeyScope,
  type AuthResponse,
  type ChangePasswordInput,
  type Locale,
  type LoginInput,
  type MeResponse,
  type OrganizationSummary,
  type Permission,
  type RegisterInput,
  type SessionUser,
  type SystemRole,
  type UpdateProfileInput,
} from '@vaani/shared';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/app-error';
import type { AccessTokenPayload, AuthContext, AuthedRequest } from '../common/auth.types';
import { ACCESS_COOKIE, REFRESH_COOKIE, type AuthTokens } from '../common/cookies';
import { JsonLogger } from '../common/logger.service';
import { DbService } from '../db/db.service';
import { MailService } from '../mail/mail.service';
import { AuditService } from '../audit/audit.service';
import { ARGON2_OPTIONS, JWT_AUDIENCE, JWT_ISSUER } from './auth.constants';

interface UserAuthRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  email_verified_at: Date | null;
  locale: string;
  timezone: string;
  status: string;
  failed_login_count: number;
  locked_until: Date | null;
  last_login_at: Date | null;
}

interface SessionJoinRow {
  id: string;
  user_id: string;
  active_organization_id: string | null;
  expires_at: Date;
  revoked_at: Date | null;
  email: string;
  full_name: string;
  locale: string;
  timezone: string;
  status: string;
  email_verified_at: Date | null;
}

interface OrgListRow {
  id: string;
  name: string;
  slug: string;
  role_key: string;
  business_type: string;
  team_size: string;
  onboarding_progress: unknown;
}

interface SessionInsertRow {
  id: string;
}

interface ApiKeyLookupRow {
  key_id: string;
  org_id: string;
  key_user_id: string;
  key_scopes: string[];
}

export interface AuthTokensAndSession {
  tokens: AuthTokens;
  sessionId: string;
  userId: string;
  orgId: string | null;
}

export interface AuthResult {
  auth: AuthResponse;
  tokens: AuthTokens;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

function initialsOf(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

@Injectable()
export class AuthService {
  private readonly dummyHash: Promise<string> = hashPassword(
    randomBytes(16).toString('hex'),
    ARGON2_OPTIONS,
  );

  constructor(
    private readonly db: DbService,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly logger: JsonLogger,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ---------------------------------------------------------------- sessions

  async resolveSession(req: AuthedRequest): Promise<AuthContext | null> {
    const header = req.header('authorization') ?? '';
    const bearer = /^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? null;
    if (bearer?.startsWith(API_KEY_TOKEN_PREFIX)) return this.resolveApiKey(bearer, req);
    const cookieToken = req.cookies?.[ACCESS_COOKIE] as string | undefined;
    const accessToken = bearer ?? cookieToken;
    if (!accessToken) return null;
    req.authMethod = bearer ? 'bearer' : 'cookie';

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(accessToken, {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
    } catch {
      return null;
    }
    if (!payload.sid || !payload.sub) return null;

    const result = await this.db.identityQuery<SessionJoinRow>(
      `SELECT s.id, s.user_id, s.active_organization_id, s.expires_at, s.revoked_at,
              u.email, u.full_name, u.locale, u.timezone, u.status, u.email_verified_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = $1`,
      [payload.sid],
    );
    const session = result.rows[0];
    if (!session) return null;
    if (session.revoked_at || session.expires_at.getTime() <= Date.now()) return null;
    if (session.user_id !== payload.sub || session.status !== 'active') return null;

    let orgId = session.active_organization_id;
    let roleKey: string | null = null;
    let permissions: Permission[] = [];

    if (orgId) {
      const access = await this.db.withTenant(orgId, session.user_id, async (client) => {
        const rows = await client.query<{ role_key: string; permission_key: string | null }>(
          `SELECT r.key AS role_key, rp.permission_key
           FROM organization_members m
           JOIN roles r ON r.id = m.role_id
           LEFT JOIN role_permissions rp ON rp.role_id = r.id
           WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active'`,
          [session.user_id, orgId],
        );
        if (rows.rowCount === 0) return null;
        const first = rows.rows[0];
        if (!first) return null;
        return {
          roleKey: first.role_key,
          permissions: rows.rows
            .map((row) => row.permission_key)
            .filter((value): value is string => typeof value === 'string') as Permission[],
        };
      });
      if (access) {
        roleKey = access.roleKey;
        permissions = access.permissions;
      } else {
        orgId = null;
      }
    }

    return {
      sessionId: session.id,
      userId: session.user_id,
      email: session.email,
      fullName: session.full_name,
      emailVerified: session.email_verified_at !== null,
      locale: session.locale === 'hi' ? 'hi' : 'en',
      timezone: session.timezone,
      orgId,
      roleKey,
      permissions,
    };
  }

  async me(auth: AuthContext): Promise<MeResponse> {
    return this.buildMe(auth.userId, auth.sessionId, auth.orgId);
  }

  /**
   * Tenant keys authenticate as their creator but carry only the scopes written
   * on the key. The lookup runs before any organization context exists, so it
   * goes through the SECURITY DEFINER helper in migration 0021.
   */
  private async resolveApiKey(token: string, req: AuthedRequest): Promise<AuthContext | null> {
    const lookup = await this.db.withTenant(null, null, async (client) => {
      const rows = await client.query<ApiKeyLookupRow>(
        'SELECT key_id, org_id, key_user_id, key_scopes FROM auth_resolve_api_key($1)',
        [sha256Hex(token)],
      );
      const row = rows.rows[0] ?? null;
      // Written every time the resolver runs; the function itself keeps it to
      // one update per minute so a busy integration is not a write per call.
      if (row) await client.query('SELECT auth_touch_api_key($1)', [row.key_id]);
      return row;
    });
    if (!lookup) return null;

    const result = await this.db.identityQuery<{
      email: string;
      full_name: string;
      locale: string;
      timezone: string;
      email_verified_at: Date | null;
      status: string;
    }>(
      `SELECT email, full_name, locale, timezone, email_verified_at, status
       FROM users WHERE id = $1`,
      [lookup.key_user_id],
    );
    const user = result.rows[0];
    if (!user || user.status !== 'active') return null;
    const scopes = lookup.key_scopes.filter(isApiKeyScope);
    if (scopes.length === 0) return null;

    req.authMethod = 'bearer';
    req.apiKeyId = lookup.key_id;

    return {
      sessionId: `api-key:${lookup.key_id}`,
      userId: lookup.key_user_id,
      email: user.email,
      fullName: user.full_name,
      emailVerified: user.email_verified_at !== null,
      locale: user.locale === 'hi' ? 'hi' : 'en',
      timezone: user.timezone,
      orgId: lookup.org_id,
      roleKey: null,
      permissions: permissionsForApiScopes(scopes),
      apiScopes: scopes,
      apiKeyId: lookup.key_id,
    };
  }

  private async createSession(
    client: PoolClient,
    userId: string,
    orgId: string | null,
    req: AuthedRequest,
    familyId?: string,
    rotatedFrom?: string,
  ): Promise<AuthTokensAndSession> {
    const refreshToken = randomToken();
    const csrfToken = randomToken();
    const refreshExpiresAt = new Date(Date.now() + this.config.refreshTtlDays * 86_400_000);
    const userAgent = (req.header('user-agent') ?? '').slice(0, 300) || null;
    const ip = req.ip ?? req.socket?.remoteAddress ?? '';
    const ipHash = ip ? sha256Hex(ip) : null;

    const inserted = await client.query<SessionInsertRow>(
      `INSERT INTO sessions (
         user_id, active_organization_id, refresh_token_hash, family_id, rotated_from,
         user_agent, ip_hash, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id`,
      [
        userId,
        orgId,
        sha256Hex(refreshToken),
        familyId ?? randomUUID(),
        rotatedFrom ?? null,
        userAgent,
        ipHash,
        refreshExpiresAt,
      ],
    );
    const row = inserted.rows[0];
    if (!row) throw new AppError(500, 'INTERNAL', 'Could not start a session');

    const accessToken = await this.jwt.signAsync(
      { sub: userId, sid: row.id, org: orgId },
      {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        expiresIn: this.config.accessTtlSeconds,
      },
    );

    return {
      sessionId: row.id,
      userId,
      orgId,
      tokens: { accessToken, refreshToken, csrfToken, refreshExpiresAt },
    };
  }

  // ----------------------------------------------------------------- accounts

  async register(input: RegisterInput): Promise<{ message: string }> {
    const existing = await this.findUserByEmail(input.email);
    if (existing) {
      if (!existing.email_verified_at && existing.status === 'active') {
        const token = await this.db.withIdentity((client) =>
          this.issueEmailToken(client, existing.id),
        );
        await this.sendVerificationEmail(existing.email, existing.full_name, token);
      }
      return { message: 'Check your inbox for the next step.' };
    }

    const passwordHash = await hashPassword(input.password, ARGON2_OPTIONS);
    const token = await this.db.withIdentity(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name)
         VALUES ($1, $2, $3) RETURNING id`,
        [input.email, passwordHash, input.fullName],
      );
      const userId = inserted.rows[0]?.id;
      if (!userId) throw new AppError(500, 'INTERNAL', 'Could not create the account');
      return this.issueEmailToken(client, userId);
    });
    await this.sendVerificationEmail(input.email, input.fullName, token);
    return { message: 'Check your inbox for the next step.' };
  }

  async verifyEmail(token: string, req: AuthedRequest): Promise<AuthResult> {
    const tokenHash = sha256Hex(token);
    const outcome = await this.db.withIdentity(async (client) => {
      const found = await client.query<{
        id: string;
        user_id: string;
        expires_at: Date;
        used_at: Date | null;
        email: string;
        full_name: string;
        status: string;
      }>(
        `SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email, u.full_name, u.status
         FROM auth_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1 AND t.purpose = 'email_verification'
         FOR UPDATE`,
        [tokenHash],
      );
      const row = found.rows[0];
      if (
        !row ||
        row.used_at ||
        row.expires_at.getTime() <= Date.now() ||
        row.status !== 'active'
      ) {
        throw new AppError(
          400,
          'TOKEN_INVALID',
          'This verification link is invalid or has expired. Request a new one.',
        );
      }
      await client.query('UPDATE auth_tokens SET used_at = now() WHERE id = $1', [row.id]);
      await client.query(
        'UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1',
        [row.user_id],
      );
      const orgs = await client.query<{ id: string }>(
        'SELECT id FROM auth_list_user_organizations($1) LIMIT 1',
        [row.user_id],
      );
      const orgId = orgs.rows[0]?.id ?? null;
      const session = await this.createSession(client, row.user_id, orgId, req);
      return { ...session, email: row.email };
    });

    await this.auditForOrg(
      outcome.orgId,
      outcome.userId,
      outcome.email,
      'auth.email_verified',
      'user',
      outcome.userId,
      'Email address verified',
      req,
    );
    const me = await this.buildMe(outcome.userId, outcome.sessionId, outcome.orgId);
    return { tokens: outcome.tokens, auth: { ...me, csrfToken: outcome.tokens.csrfToken } };
  }

  async resendVerification(email: string): Promise<{ message: string }> {
    const user = await this.findUserByEmail(email);
    if (user && !user.email_verified_at && user.status === 'active') {
      const token = await this.db.withIdentity((client) => this.issueEmailToken(client, user.id));
      await this.sendVerificationEmail(user.email, user.full_name, token);
    }
    return { message: 'If that address needs verification, a new link is on its way.' };
  }

  async login(input: LoginInput, req: AuthedRequest): Promise<AuthResult> {
    const user = await this.findUserByEmail(input.email);
    if (!user) {
      await verifyPassword(await this.dummyHash, input.password).catch(() => false);
      throw new AppError(401, 'UNAUTHORIZED', 'Email or password is incorrect');
    }
    if (user.locked_until && user.locked_until.getTime() > Date.now()) {
      throw new AppError(429, 'LOCKED', 'Too many attempts. Try again later.');
    }
    if (user.status !== 'active') {
      throw new AppError(
        403,
        'ACCOUNT_SUSPENDED',
        'This account is suspended. Contact your organization admin.',
      );
    }

    const valid = await verifyPassword(user.password_hash, input.password).catch(() => false);
    if (!valid) {
      await this.registerFailedLogin(user.id);
      throw new AppError(401, 'UNAUTHORIZED', 'Email or password is incorrect');
    }
    if (!user.email_verified_at) {
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email before signing in');
    }

    await this.db.identityQuery(
      `UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now()
       WHERE id = $1`,
      [user.id],
    );

    const orgs = await this.getOrganizations(user.id);
    const lastOrg = await this.db.identityQuery<{ active_organization_id: string | null }>(
      `SELECT active_organization_id FROM sessions
       WHERE user_id = $1 AND revoked_at IS NULL
       ORDER BY last_used_at DESC LIMIT 1`,
      [user.id],
    );
    const previous = lastOrg.rows[0]?.active_organization_id ?? null;
    const orgId =
      previous && orgs.some((org) => org.id === previous) ? previous : (orgs[0]?.id ?? null);

    const session = await this.db.withIdentity((client) =>
      this.createSession(client, user.id, orgId, req),
    );
    await this.auditForOrg(
      orgId,
      user.id,
      user.email,
      'auth.login',
      'session',
      session.sessionId,
      'Signed in',
      req,
    );

    const me = await this.buildMe(user.id, session.sessionId, orgId);
    return { tokens: session.tokens, auth: { ...me, csrfToken: session.tokens.csrfToken } };
  }

  async startSessionForUser(
    userId: string,
    orgId: string | null,
    req: AuthedRequest,
  ): Promise<AuthResult> {
    const session = await this.db.withIdentity((client) =>
      this.createSession(client, userId, orgId, req),
    );
    const me = await this.buildMe(userId, session.sessionId, orgId);
    return { tokens: session.tokens, auth: { ...me, csrfToken: session.tokens.csrfToken } };
  }

  async refresh(req: AuthedRequest): Promise<AuthResult> {
    const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    return this.refreshWithToken(refreshToken ?? null, req);
  }

  /** Shared by the cookie flow and the Android app, which sends the token in the body. */
  async refreshWithToken(refreshToken: string | null, req: AuthedRequest): Promise<AuthResult> {
    if (!refreshToken) throw new AppError(401, 'UNAUTHORIZED', 'Session expired. Sign in again.');

    const tokenHash = sha256Hex(refreshToken);
    const outcome = await this.db.withIdentity(async (client) => {
      const found = await client.query<SessionJoinRow & { family_id: string }>(
        `SELECT s.id, s.user_id, s.active_organization_id, s.expires_at, s.revoked_at,
                s.family_id, u.email, u.full_name, u.locale, u.timezone, u.status, u.email_verified_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.refresh_token_hash = $1
         FOR UPDATE`,
        [tokenHash],
      );
      const row = found.rows[0];
      if (!row) return { kind: 'invalid' as const };
      if (row.revoked_at) {
        await client.query(
          `UPDATE sessions SET revoked_at = now(), revoked_reason = 'reuse_detected'
           WHERE family_id = $1 AND revoked_at IS NULL`,
          [row.family_id],
        );
        return { kind: 'reuse' as const };
      }
      if (row.expires_at.getTime() <= Date.now() || row.status !== 'active') {
        await client.query(
          "UPDATE sessions SET revoked_at = now(), revoked_reason = 'expired' WHERE id = $1",
          [row.id],
        );
        return { kind: 'expired' as const };
      }
      await client.query(
        "UPDATE sessions SET revoked_at = now(), revoked_reason = 'rotated' WHERE id = $1",
        [row.id],
      );
      const session = await this.createSession(
        client,
        row.user_id,
        row.active_organization_id,
        req,
        row.family_id,
        row.id,
      );
      return { kind: 'ok' as const, ...session };
    });

    if (outcome.kind !== 'ok') {
      if (outcome.kind === 'reuse') {
        this.logger.warn({ event: 'auth.refresh_reuse_detected' });
      }
      throw new AppError(401, 'UNAUTHORIZED', 'Session expired. Sign in again.');
    }

    const me = await this.buildMe(outcome.userId, outcome.sessionId, outcome.orgId);
    return { tokens: outcome.tokens, auth: { ...me, csrfToken: outcome.tokens.csrfToken } };
  }

  async logout(req: AuthedRequest): Promise<void> {
    const accessToken = req.cookies?.[ACCESS_COOKIE] as string | undefined;
    let sessionId: string | null = null;
    if (accessToken) {
      try {
        const payload = await this.jwt.verifyAsync<AccessTokenPayload>(accessToken, {
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
          ignoreExpiration: true,
        });
        sessionId = payload.sid ?? null;
      } catch {
        sessionId = null;
      }
    }
    const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    const refreshHash = refreshToken ? sha256Hex(refreshToken) : null;

    await this.db.identityQuery(
      `UPDATE sessions SET revoked_at = now(), revoked_reason = 'logout'
       WHERE revoked_at IS NULL AND (
         ($1::uuid IS NOT NULL AND family_id = (SELECT family_id FROM sessions WHERE id = $1::uuid))
         OR ($2::text IS NOT NULL AND refresh_token_hash = $2::text)
       )`,
      [sessionId, refreshHash],
    );
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.db.identityQuery(
      `UPDATE sessions SET revoked_at = now(), revoked_reason = 'logout'
       WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId],
    );
  }

  /** Used when an Android client still holds a refresh token but its access token is gone. */
  async revokeRefreshToken(refreshToken: string): Promise<void> {
    await this.db.identityQuery(
      `UPDATE sessions SET revoked_at = now(), revoked_reason = 'logout'
       WHERE refresh_token_hash = $1 AND revoked_at IS NULL`,
      [sha256Hex(refreshToken)],
    );
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await this.findUserByEmail(email);
    if (user && user.status === 'active') {
      const token = await this.db.withIdentity(async (client) => {
        await client.query(
          "UPDATE auth_tokens SET used_at = now() WHERE user_id = $1 AND purpose = 'password_reset' AND used_at IS NULL",
          [user.id],
        );
        const fresh = randomToken();
        await client.query(
          `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
           VALUES ($1, 'password_reset', $2, now() + make_interval(mins => $3))`,
          [user.id, sha256Hex(fresh), this.config.passwordResetTtlMinutes],
        );
        return fresh;
      });
      const link = `${this.config.webOrigin}/reset-password?token=${encodeURIComponent(token)}`;
      await this.mail.send({
        to: user.email,
        subject: 'Reset your Vaani CRM password',
        purpose: 'password_reset',
        text: `Hi ${user.full_name},\n\nUse this link to choose a new password. It expires in ${this.config.passwordResetTtlMinutes} minutes and works once:\n\n${link}\n\nIf you did not ask for this, you can ignore the email.`,
      });
    }
    return { message: 'If an account exists for that address, a reset link is on its way.' };
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const tokenHash = sha256Hex(token);
    const passwordHash = await hashPassword(password, ARGON2_OPTIONS);
    await this.db.withIdentity(async (client) => {
      const found = await client.query<{
        id: string;
        user_id: string;
        expires_at: Date;
        used_at: Date | null;
        status: string;
      }>(
        `SELECT t.id, t.user_id, t.expires_at, t.used_at, u.status
         FROM auth_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1 AND t.purpose = 'password_reset'
         FOR UPDATE`,
        [tokenHash],
      );
      const row = found.rows[0];
      if (
        !row ||
        row.used_at ||
        row.expires_at.getTime() <= Date.now() ||
        row.status !== 'active'
      ) {
        throw new AppError(
          400,
          'TOKEN_INVALID',
          'This reset link is invalid or has expired. Request a new one.',
        );
      }
      await client.query('UPDATE auth_tokens SET used_at = now() WHERE id = $1', [row.id]);
      await client.query(
        'UPDATE users SET password_hash = $1, failed_login_count = 0, locked_until = NULL WHERE id = $2',
        [passwordHash, row.user_id],
      );
      await client.query(
        `UPDATE sessions SET revoked_at = now(), revoked_reason = 'password_reset'
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [row.user_id],
      );
    });
  }

  async changePassword(auth: AuthContext, input: ChangePasswordInput): Promise<void> {
    const user = await this.findUserById(auth.userId);
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Sign in to continue');
    const valid = await verifyPassword(user.password_hash, input.currentPassword).catch(
      () => false,
    );
    if (!valid) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Current password is incorrect', {
        currentPassword: ['Current password is incorrect'],
      });
    }
    const nextHash = await hashPassword(input.newPassword, ARGON2_OPTIONS);
    await this.db.withIdentity(async (client) => {
      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
        nextHash,
        auth.userId,
      ]);
      await client.query(
        `UPDATE sessions SET revoked_at = now(), revoked_reason = 'password_changed'
         WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
        [auth.userId, auth.sessionId],
      );
    });
    if (auth.orgId) {
      await this.auditForOrg(
        auth.orgId,
        auth.userId,
        auth.email,
        'auth.password_changed',
        'user',
        auth.userId,
        'Password changed; other sessions were signed out',
        null,
      );
    }
  }

  async updateProfile(auth: AuthContext, input: UpdateProfileInput): Promise<MeResponse> {
    if (!auth.orgId)
      throw new AppError(403, 'NO_ACTIVE_ORG', 'Create or join an organization first');
    await this.db.withTenant(auth.orgId, auth.userId, async (client) => {
      await client.query(
        'UPDATE users SET full_name = $1, locale = $2, timezone = $3 WHERE id = $4',
        [input.fullName, input.locale, input.timezone, auth.userId],
      );
      await this.audit.record(client, auth.orgId as string, {
        action: 'user.profile_updated',
        entityType: 'user',
        entityId: auth.userId,
        summary: 'Profile settings updated',
        actorUserId: auth.userId,
        actorEmail: auth.email,
      });
    });
    return this.buildMe(auth.userId, auth.sessionId, auth.orgId);
  }

  async switchOrganization(auth: AuthContext, orgId: string): Promise<MeResponse> {
    const membership = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const rows = await client.query<{ role_key: string }>(
        `SELECT r.key AS role_key FROM organization_members m
         JOIN roles r ON r.id = m.role_id
         WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active'`,
        [auth.userId, orgId],
      );
      return rows.rows[0] ?? null;
    });
    if (!membership) {
      throw new AppError(403, 'FORBIDDEN', 'You are not an active member of that organization');
    }
    await this.db.identityQuery('UPDATE sessions SET active_organization_id = $1 WHERE id = $2', [
      orgId,
      auth.sessionId,
    ]);
    return this.buildMe(auth.userId, auth.sessionId, orgId);
  }

  // ----------------------------------------------------------------- helpers

  private async buildMe(
    userId: string,
    sessionId: string,
    preferredOrgId: string | null,
  ): Promise<MeResponse> {
    const user = await this.findUserById(userId);
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Sign in to continue');
    const organizations = await this.getOrganizations(userId);

    const activeId =
      preferredOrgId && organizations.some((org) => org.id === preferredOrgId)
        ? preferredOrgId
        : (organizations[0]?.id ?? null);

    if (activeId !== preferredOrgId) {
      await this.db.identityQuery('UPDATE sessions SET active_organization_id = $1 WHERE id = $2', [
        activeId,
        sessionId,
      ]);
    }

    const active = organizations.find((org) => org.id === activeId) ?? null;
    const permissions = activeId ? await this.permissionsFor(userId, activeId) : [];
    const progress = active ? normalizeOnboardingProgress(active.onboarding_progress) : null;

    const sessionUser: SessionUser = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      emailVerified: user.email_verified_at !== null,
      locale: user.locale === 'hi' ? 'hi' : 'en',
      timezone: user.timezone,
      avatarInitials: initialsOf(user.full_name),
    };

    return {
      user: sessionUser,
      organizations: organizations.map(mapOrganization),
      activeOrganization: active ? mapOrganization(active) : null,
      permissions,
      onboardingStep: active && progress ? firstIncompleteStep(progress) : null,
    };
  }

  private async permissionsFor(userId: string, orgId: string): Promise<Permission[]> {
    return this.db.withTenant(orgId, userId, async (client) => {
      const rows = await client.query<{ permission_key: string }>(
        `SELECT rp.permission_key
         FROM organization_members m
         JOIN role_permissions rp ON rp.role_id = m.role_id
         WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active'`,
        [userId, orgId],
      );
      return rows.rows.map((row) => row.permission_key as Permission);
    });
  }

  private async getOrganizations(userId: string): Promise<OrgListRow[]> {
    const result = await this.db.identityQuery<OrgListRow>(
      'SELECT * FROM auth_list_user_organizations($1)',
      [userId],
    );
    return result.rows;
  }

  private async findUserByEmail(email: string): Promise<UserAuthRow | null> {
    const result = await this.db.identityQuery<UserAuthRow>(
      `SELECT id, email, password_hash, full_name, email_verified_at, locale, timezone,
              status, failed_login_count, locked_until, last_login_at
       FROM users WHERE email = $1`,
      [email],
    );
    return result.rows[0] ?? null;
  }

  private async findUserById(userId: string): Promise<UserAuthRow | null> {
    const result = await this.db.identityQuery<UserAuthRow>(
      `SELECT id, email, password_hash, full_name, email_verified_at, locale, timezone,
              status, failed_login_count, locked_until, last_login_at
       FROM users WHERE id = $1`,
      [userId],
    );
    return result.rows[0] ?? null;
  }

  private async registerFailedLogin(userId: string): Promise<void> {
    await this.db.identityQuery(
      `UPDATE users SET
         failed_login_count = failed_login_count + 1,
         locked_until = CASE
           WHEN failed_login_count + 1 >= $2 THEN now() + make_interval(mins => $3::int)
           ELSE locked_until
         END
       WHERE id = $1`,
      [userId, this.config.loginMaxFailures, this.config.loginLockMinutes],
    );
  }

  private async issueEmailToken(client: PoolClient, userId: string): Promise<string> {
    await client.query(
      "UPDATE auth_tokens SET used_at = now() WHERE user_id = $1 AND purpose = 'email_verification' AND used_at IS NULL",
      [userId],
    );
    const token = randomToken();
    await client.query(
      `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'email_verification', $2, now() + make_interval(hours => $3::int))`,
      [userId, sha256Hex(token), this.config.emailVerificationTtlHours],
    );
    return token;
  }

  private async sendVerificationEmail(to: string, name: string, token: string): Promise<void> {
    const link = `${this.config.webOrigin}/verify-email?token=${encodeURIComponent(token)}`;
    await this.mail.send({
      to,
      subject: 'Verify your Vaani CRM email',
      purpose: 'email_verification',
      text: `Hi ${name},\n\nConfirm your email address to finish setting up Vaani CRM:\n\n${link}\n\nThis link expires in ${this.config.emailVerificationTtlHours} hours and works once.`,
    });
  }

  private async auditForOrg(
    orgId: string | null,
    userId: string | null,
    email: string | null,
    action: string,
    entityType: string,
    entityId: string | null,
    summary: string,
    req: AuthedRequest | null,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    if (!orgId) return;
    const ip = req?.ip ?? '';
    try {
      await this.db.withTenant(orgId, userId, (client) =>
        this.audit.record(client, orgId, {
          action,
          entityType,
          entityId,
          summary,
          actorUserId: userId,
          actorEmail: email,
          metadata,
          ipHash: ip ? sha256Hex(ip) : null,
          requestId: req?.requestId ?? null,
        }),
      );
    } catch (error) {
      this.logger.warn({
        event: 'audit.write_failed',
        action,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function isApiKeyScope(value: string): value is ApiKeyScope {
  return (API_KEY_SCOPES as readonly string[]).includes(value);
}

function mapOrganization(row: OrgListRow): OrganizationSummary {
  const progress = normalizeOnboardingProgress(row.onboarding_progress);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    roleKey: row.role_key as SystemRole,
    businessType: row.business_type,
    teamSize: row.team_size,
    onboardingCompletedSteps: progress.completed,
    onboardingSkippedSteps: progress.skipped,
    setupComplete: isSetupComplete(progress),
  };
}
