// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { describe, expect, it } from 'vitest';
import type { ZodTypeAny } from 'zod';
import {
  acceptInvitationSchema,
  contactMessageSchema,
  createOrganizationSchema,
  demoRequestSchema,
  emailSchema,
  fullNameSchema,
  inviteMemberSchema,
  isValidTimeZone,
  passwordSchema,
  paginationSchema,
  pipelineStagesSchema,
  registerSchema,
  retentionUpdateSchema,
  slugSchema,
  timeZoneSchema,
  updateMemberStatusSchema,
  workingHoursSchema,
} from './schemas';

function firstIssue(value: unknown, schema: ZodTypeAny): string {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected the schema to reject this value');
  return result.error.issues[0]?.message ?? '';
}

describe('registerSchema', () => {
  it('accepts a normalised email and trimmed name', () => {
    const parsed = registerSchema.safeParse({
      fullName: '  Riya Sharma ',
      email: 'Riya.Sharma@NorthLine.In',
      password: 'Monsoon@2026',
      acceptTerms: true,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.email).toBe('riya.sharma@northline.in');
    expect(parsed.data.fullName).toBe('Riya Sharma');
  });

  it('refuses an unaccepted terms box rather than creating a half-agreed account', () => {
    expect(
      firstIssue(
        {
          fullName: 'Riya',
          email: 'riya@northline.in',
          password: 'Monsoon@2026',
          acceptTerms: false,
        },
        registerSchema,
      ),
    ).toMatch(/accept the terms/i);
  });
});

describe('passwordSchema', () => {
  it('needs twelve characters plus a letter and a number', () => {
    expect(passwordSchema.safeParse('short1').success).toBe(false);
    expect(passwordSchema.safeParse('allalphabetshere').success).toBe(false);
    expect(passwordSchema.safeParse('Monsoon@2026').success).toBe(true);
  });

  it('blocks the usual leaked-password list', () => {
    expect(firstIssue('password1234', passwordSchema)).toMatch(/too common/i);
  });
});

describe('name and email shapes', () => {
  it('allows the punctuation Indian businesses actually use', () => {
    expect(fullNameSchema.safeParse("Nalini O'Brien-Rao").success).toBe(true);
    expect(fullNameSchema.safeParse('Riya2').success).toBe(false);
    expect(fullNameSchema.safeParse('रिया शर्मा').success).toBe(true);
    expect(emailSchema.safeParse('riya@northline').success).toBe(false);
  });
});

describe('slug and organization names', () => {
  it('keeps the address lowercase, hyphenated and stable', () => {
    expect(slugSchema.safeParse('northline-estates').success).toBe(true);
    expect(slugSchema.safeParse('Northline Estates').success).toBe(false);
    expect(slugSchema.safeParse('-northline').success).toBe(false);
    expect(createOrganizationSchema.safeParse({ name: 'Northline Estates' }).success).toBe(false);
  });

  it('builds a workspace with defaults for timezone', () => {
    const parsed = createOrganizationSchema.safeParse({
      name: 'Northline Estates',
      businessType: 'real_estate',
      teamSize: '6_20',
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.timezone).toBe('Asia/Kolkata');
    expect(parsed.data.slug).toBeUndefined();
  });

  it('rejects an unknown business type instead of storing free text', () => {
    const result = createOrganizationSchema.safeParse({
      name: 'Northline',
      businessType: 'astrology',
      teamSize: '6_20',
    });
    expect(result.success).toBe(false);
  });
});

describe('time zones and working hours', () => {
  it('only accepts IANA names the Intl API understands', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Delhi')).toBe(false);
    expect(timeZoneSchema.safeParse('Delhi').success).toBe(false);
  });

  it('needs one day and an end after the start', () => {
    expect(workingHoursSchema.safeParse({ days: [], start: '09:00', end: '18:00' }).success).toBe(
      false,
    );
    expect(
      workingHoursSchema.safeParse({ days: [1, 1], start: '09:00', end: '18:00' }).success,
    ).toBe(false);
    const bad = workingHoursSchema.safeParse({ days: [1], start: '18:00', end: '09:00' });
    expect(bad.success).toBe(false);
    if (bad.success) return;
    expect(bad.error.issues[0]?.path).toEqual(['end']);
    expect(workingHoursSchema.safeParse({ days: [1], start: '9:00', end: '18:00' }).success).toBe(
      false,
    );
  });
});

describe('pipeline stages', () => {
  it('holds between two and eight unique stages', () => {
    expect(pipelineStagesSchema.safeParse(['New']).success).toBe(false);
    expect(
      pipelineStagesSchema.safeParse(Array.from({ length: 9 }, (_, i) => `S${i}`)).success,
    ).toBe(false);
    expect(pipelineStagesSchema.safeParse(['New', 'new']).success).toBe(false);
    const parsed = pipelineStagesSchema.safeParse([' New ', 'Site visit booked']);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toEqual(['New', 'Site visit booked']);
  });
});

describe('invitations', () => {
  it('will not invite an owner', () => {
    expect(inviteMemberSchema.safeParse({ email: 'a@b.co', roleKey: 'owner' }).success).toBe(false);
    expect(inviteMemberSchema.safeParse({ email: 'a@b.co.in', roleKey: 'agent' }).success).toBe(
      true,
    );
  });

  it('needs a real token length, so a truncated link fails here', () => {
    expect(acceptInvitationSchema.safeParse({ token: 'abc' }).success).toBe(false);
  });

  it('requires a reason long enough to be useful in the audit log', () => {
    expect(updateMemberStatusSchema.safeParse({ status: 'suspended', reason: 'ab' }).success).toBe(
      false,
    );
    expect(
      updateMemberStatusSchema.safeParse({ status: 'suspended', reason: 'Left the floor' }).success,
    ).toBe(true);
  });
});

describe('retention and pagination', () => {
  it('coerces the settings form strings into numbers', () => {
    const parsed = retentionUpdateSchema.safeParse({
      recordingDays: '45',
      transcriptDays: 365,
      messageDays: 730,
      leadDays: null,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.recordingDays).toBe(45);
    expect(parsed.data.leadDays).toBeNull();
  });

  it('refuses a closed-lead window shorter than thirty days', () => {
    expect(
      retentionUpdateSchema.safeParse({
        recordingDays: 45,
        transcriptDays: 365,
        messageDays: 730,
        leadDays: 10,
      }).success,
    ).toBe(false);
  });

  it('defaults paging and caps it at a hundred rows', () => {
    expect(paginationSchema.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(paginationSchema.safeParse({ pageSize: 500 }).success).toBe(false);
  });
});

describe('public forms', () => {
  it('closes the demo request only with consent', () => {
    const base = {
      fullName: 'Priya Nair',
      workEmail: 'priya@nair.in',
      company: 'Nair Estates',
      teamSize: '6_20',
      interest: 'real_estate',
    };
    expect(demoRequestSchema.safeParse({ ...base, consent: false }).success).toBe(false);
    expect(demoRequestSchema.safeParse({ ...base, consent: true }).success).toBe(true);
  });

  it('treats a filled honeypot as spam', () => {
    expect(
      contactMessageSchema.safeParse({
        fullName: 'Priya Nair',
        email: 'priya@nair.in',
        topic: 'sales',
        message: 'We need a pilot for twelve seats.',
        consent: true,
        website: 'http://spam.example',
      }).success,
    ).toBe(false);
  });

  it('needs ten characters of message so an empty box is not stored', () => {
    expect(
      contactMessageSchema.safeParse({
        fullName: 'Priya Nair',
        email: 'priya@nair.in',
        topic: 'sales',
        message: 'help',
        consent: true,
      }).success,
    ).toBe(false);
  });
});
