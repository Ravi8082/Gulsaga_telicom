// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { hash as hashPassword } from '@node-rs/argon2';
import type { AcceptInvitationInput, InvitationPreview, SystemRole } from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { AuthService, type AuthResult } from '../auth/auth.service';
import { ARGON2_OPTIONS } from '../auth/auth.constants';

interface InvitationLookup {
  id: string;
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  organization_status: string;
  email: string;
  role_id: string;
  role_key: string;
  role_name: string;
  team_id: string | null;
  invited_by: string;
  inviter_name: string;
  expires_at: Date;
  accepted_at: Date | null;
  revoked_at: Date | null;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function invitationState(row: InvitationLookup): 'pending' | 'accepted' | 'revoked' | 'expired' {
  if (row.accepted_at) return 'accepted';
  if (row.revoked_at) return 'revoked';
  if (row.expires_at.getTime() <= Date.now()) return 'expired';
  return 'pending';
}

@Injectable()
export class InvitationService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly authService: AuthService,
  ) {}

  private async lookup(token: string): Promise<InvitationLookup | null> {
    const result = await this.db.identityQuery<InvitationLookup>(
      `SELECT i.id, i.organization_id, o.name AS organization_name, o.slug::text AS organization_slug,
              o.status AS organization_status, i.email::text AS email,
              i.role_id, r.key AS role_key, r.name AS role_name, i.team_id, i.invited_by,
              COALESCE(u.full_name, 'A teammate') AS inviter_name,
              i.expires_at, i.accepted_at, i.revoked_at
       FROM invitations i
       JOIN organizations o ON o.id = i.organization_id
       JOIN roles r ON r.id = i.role_id
       LEFT JOIN users u ON u.id = i.invited_by
       WHERE i.token_hash = $1`,
      [sha256Hex(token)],
    );
    return result.rows[0] ?? null;
  }

  async preview(token: string): Promise<InvitationPreview> {
    const row = await this.lookup(token);
    if (!row || invitationState(row) !== 'pending' || row.organization_status !== 'active') {
      throw new AppError(
        400,
        'TOKEN_INVALID',
        'This invitation is no longer valid. Ask an admin to send a new one.',
      );
    }
    return {
      organizationName: row.organization_name,
      organizationSlug: row.organization_slug,
      roleKey: row.role_key as SystemRole,
      roleName: row.role_name,
      email: row.email,
      inviterName: row.inviter_name,
      expiresAt: row.expires_at.toISOString(),
    };
  }

  async accept(
    input: AcceptInvitationInput,
    req: AuthedRequest,
  ): Promise<{ result: AuthResult; organizationName: string }> {
    const invitation = await this.lookup(input.token);
    if (
      !invitation ||
      invitationState(invitation) !== 'pending' ||
      invitation.organization_status !== 'active'
    ) {
      throw new AppError(
        400,
        'TOKEN_INVALID',
        'This invitation is no longer valid. Ask an admin to send a new one.',
      );
    }

    const userId = await this.resolveUser(invitation, input, req);

    await this.db.withTenant(invitation.organization_id, userId, async (client) => {
      const locked = await client.query<{
        id: string;
        expires_at: Date;
        accepted_at: Date | null;
        revoked_at: Date | null;
      }>(
        `SELECT id, expires_at, accepted_at, revoked_at FROM invitations
         WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [invitation.id, invitation.organization_id],
      );
      const row = locked.rows[0];
      if (!row || row.accepted_at || row.revoked_at || row.expires_at.getTime() <= Date.now()) {
        throw new AppError(400, 'TOKEN_INVALID', 'This invitation is no longer valid');
      }

      const existing = await client.query(
        'SELECT 1 FROM organization_members WHERE organization_id = $1 AND user_id = $2',
        [invitation.organization_id, userId],
      );
      if (existing.rows.length > 0) {
        throw new AppError(409, 'ALREADY_MEMBER', 'You are already on this team');
      }

      await client.query(
        `INSERT INTO organization_members (
           organization_id, user_id, role_id, team_id, status, invited_by, joined_at
         ) VALUES ($1,$2,$3,$4,'active',$5,now())`,
        [
          invitation.organization_id,
          userId,
          invitation.role_id,
          invitation.team_id,
          invitation.invited_by,
        ],
      );
      await client.query(
        'UPDATE invitations SET accepted_at = now(), accepted_by = $1 WHERE id = $2',
        [userId, invitation.id],
      );
      await this.audit.record(client, invitation.organization_id, {
        action: 'member.joined',
        entityType: 'member',
        entityId: invitation.id,
        summary: `Joined the organization as ${invitation.role_name}`,
        actorUserId: userId,
        actorEmail: invitation.email,
        ...auditRequestMeta(req),
      });
    });

    const result = await this.authService.startSessionForUser(
      userId,
      invitation.organization_id,
      req,
    );
    return { result, organizationName: invitation.organization_name };
  }

  private async resolveUser(
    invitation: InvitationLookup,
    input: AcceptInvitationInput,
    req: AuthedRequest,
  ): Promise<string> {
    if (req.auth) {
      if (req.auth.email.toLowerCase() !== invitation.email.toLowerCase()) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'This invitation was sent to a different email address. Sign in with that address.',
        );
      }
      return req.auth.userId;
    }

    const existing = await this.db.identityQuery<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [invitation.email],
    );
    if (existing.rows.length > 0) {
      throw new AppError(
        409,
        'REQUIRE_SIGN_IN',
        'An account already uses this email. Sign in first, then open the invitation again.',
      );
    }

    if (!input.fullName || !input.password) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Create your account to accept', {
        ...(input.fullName ? {} : { fullName: ['Enter your name'] }),
        ...(input.password ? {} : { password: ['Choose a password'] }),
      });
    }

    const passwordHash = await hashPassword(input.password, ARGON2_OPTIONS);
    try {
      const inserted = await this.db.identityQuery<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name, email_verified_at)
         VALUES ($1,$2,$3, now()) RETURNING id`,
        [invitation.email, passwordHash, input.fullName],
      );
      const created = inserted.rows[0];
      if (!created) throw new AppError(500, 'INTERNAL', 'Could not create the account');
      return created.id;
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
        throw new AppError(
          409,
          'REQUIRE_SIGN_IN',
          'An account already uses this email. Sign in first, then open the invitation again.',
        );
      }
      throw error;
    }
  }
}
