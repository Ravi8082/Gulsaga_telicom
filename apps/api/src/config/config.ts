// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import path from 'node:path';
import { isValidTimeZone } from '@vaani/shared';
import { z } from 'zod';
import { parseCredentialKey } from '../security/credential-codec';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  webOrigin: string;
  databaseUrl: string;
  authDatabaseUrl: string;
  jwtSecret: string;
  /** Unlocks the integration credentials stored in the database. Null when unset. */
  credentialKey: Buffer | null;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  cookieDomain: string | undefined;
  cookieSecure: boolean;
  trustProxy: boolean;
  loginMaxFailures: number;
  loginLockMinutes: number;
  passwordResetTtlMinutes: number;
  emailVerificationTtlHours: number;
  mailFrom: string;
  mailboxDir: string;
  mailTransport: 'file' | 'smtp';
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassword: string;
  redisUrl: string;
  rateLimitPerMinute: number;
  retentionCron: string;
  retentionTimezone: string;
  retentionBatch: number;
  recordingDir: string;
  storageDriver: 'local' | 's3';
  s3Bucket: string;
  s3Region: string;
  s3Endpoint: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  recordingUrlTtlSeconds: number;
  fcmProjectId: string | null;
  fcmClientEmail: string | null;
  fcmPrivateKey: string | null;
  callAiProvider: 'none' | 'stub' | 'whisper';
  whisperBaseUrl: string;
  whisperApiKey: string;
  whisperModel: string;
  whisperTimeoutMs: number;
  whisperLanguage: string;
  webhookMaxAttempts: number;
  webhookBackoffSeconds: number;
  webhookBatch: number;
  webhookLeaseSeconds: number;
  webhookTimeoutMs: number;
  webhookPollSeconds: number;
  webhookAutoDrain: boolean;
}

const bool = z.enum(['true', 'false']).transform((value) => value === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  AUTH_DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  CREDENTIAL_ENCRYPTION_KEY: z.string().optional().default(''),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  COOKIE_DOMAIN: z.string().optional().default(''),
  COOKIE_SECURE: bool.default('false'),
  TRUST_PROXY: bool.default('false'),
  LOGIN_MAX_FAILURES: z.coerce.number().int().min(3).max(50).default(8),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  EMAIL_VERIFICATION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(48),
  MAIL_FROM: z.string().min(3).default('Vaani CRM <no-reply@vaani.local>'),
  MAILBOX_DIR: z.string().min(1).default('var/mailbox'),
  MAIL_TRANSPORT: z.enum(['file', 'smtp']).default('file'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(587),
  SMTP_SECURE: bool.default('false'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASSWORD: z.string().optional().default(''),
  REDIS_URL: z.string().optional().default(''),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(10_000).default(120),
  RETENTION_CRON: z
    .string()
    .regex(/^[\d*/,\-\s]+$/, 'RETENTION_CRON must be a 5-field cron pattern')
    .default('10 2 * * *'),
  RETENTION_TIMEZONE: z
    .string()
    .refine(isValidTimeZone, 'RETENTION_TIMEZONE must be an IANA zone')
    .default('Asia/Kolkata'),
  RETENTION_BATCH: z.coerce.number().int().min(1).max(1000).default(200),
  RECORDING_DIR: z.string().min(1).default('var/recordings'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_BUCKET: z.string().optional().default(''),
  S3_REGION: z.string().optional().default(''),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  RECORDING_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  FCM_PROJECT_ID: z.string().optional().default(''),
  FCM_CLIENT_EMAIL: z.string().optional().default(''),
  FCM_PRIVATE_KEY: z.string().optional().default(''),
  CALL_AI_PROVIDER: z.enum(['none', 'stub', 'whisper']).default('none'),
  WHISPER_BASE_URL: z.string().optional().default(''),
  WHISPER_API_KEY: z.string().optional().default(''),
  WHISPER_MODEL: z.string().optional().default('whisper-1'),
  WHISPER_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(600_000).default(120_000),
  WHISPER_LANGUAGE: z
    .string()
    .regex(
      /^([A-Za-z]{2,3})?$/,
      'WHISPER_LANGUAGE must be an ISO-639-1 code such as en or hi, or empty',
    )
    .default(''),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(6),
  WEBHOOK_BACKOFF_SECONDS: z.coerce.number().int().min(1).max(3600).default(30),
  WEBHOOK_BATCH: z.coerce.number().int().min(1).max(200).default(25),
  WEBHOOK_LEASE_SECONDS: z.coerce.number().int().min(10).max(3600).default(120),
  WEBHOOK_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(5000),
  WEBHOOK_POLL_SECONDS: z.coerce.number().int().min(1).max(300).default(15),
  WEBHOOK_AUTO_DRAIN: bool.default('true'),
});

export function findRepoRoot(start: string): string {
  let current = path.resolve(start);
  for (let depth = 0; depth < 6; depth += 1) {
    const pkgPath = path.join(current, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { workspaces?: unknown };
        if (pkg.workspaces) return current;
      } catch {
        // keep walking
      }
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const value = parsed.data;

  if (value.NODE_ENV === 'production') {
    if (value.JWT_SECRET.includes('dev-only')) {
      throw new Error('JWT_SECRET still contains the development placeholder');
    }
    if (
      value.CREDENTIAL_ENCRYPTION_KEY.length === 0 ||
      value.CREDENTIAL_ENCRYPTION_KEY.includes('dev-only') ||
      value.CREDENTIAL_ENCRYPTION_KEY.includes('test-only')
    ) {
      throw new Error(
        'CREDENTIAL_ENCRYPTION_KEY is required in production and must not be a placeholder; without it an outbound webhook signing secret can only be stored in the clear',
      );
    }
    if (!value.WEB_ORIGIN.startsWith('https://')) {
      throw new Error('WEB_ORIGIN must use https in production');
    }
    if (!value.COOKIE_SECURE) {
      throw new Error(
        'COOKIE_SECURE must be true in production; without it the session cookies are sent over plain HTTP',
      );
    }
    if (value.MAIL_TRANSPORT !== 'smtp') {
      throw new Error(
        'MAIL_TRANSPORT must be smtp in production; the file transport writes invitations and password resets to disk and nobody receives them',
      );
    }
    if (value.CALL_AI_PROVIDER === 'stub') {
      throw new Error(
        'CALL_AI_PROVIDER=stub is a demo provider that never processes audio; configure a real provider before running in production',
      );
    }
  }

  if (value.CALL_AI_PROVIDER === 'whisper') {
    if (value.WHISPER_BASE_URL.length === 0) {
      throw new Error(
        'CALL_AI_PROVIDER=whisper needs WHISPER_BASE_URL pointing at your transcription server',
      );
    }
    if (!/^https?:\/\//.test(value.WHISPER_BASE_URL)) {
      throw new Error('WHISPER_BASE_URL must be an http(s) URL');
    }
  }

  if (value.MAIL_TRANSPORT === 'smtp' && value.SMTP_HOST.length === 0) {
    throw new Error('MAIL_TRANSPORT=smtp needs SMTP_HOST');
  }
  if ((value.SMTP_USER.length === 0) !== (value.SMTP_PASSWORD.length === 0)) {
    throw new Error(
      'SMTP_USER and SMTP_PASSWORD must be set together; some relays need no credentials, none need half of them',
    );
  }

  const root = findRepoRoot(process.cwd());
  const mailboxDir = path.isAbsolute(value.MAILBOX_DIR)
    ? value.MAILBOX_DIR
    : path.resolve(root, value.MAILBOX_DIR);
  const recordingDir = path.isAbsolute(value.RECORDING_DIR)
    ? value.RECORDING_DIR
    : path.resolve(root, value.RECORDING_DIR);

  const fcmParts = [value.FCM_PROJECT_ID, value.FCM_CLIENT_EMAIL, value.FCM_PRIVATE_KEY];
  const fcmConfigured = fcmParts.every((part) => part.length > 0);
  if (!fcmConfigured && fcmParts.some((part) => part.length > 0)) {
    throw new Error('FCM_PROJECT_ID, FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY must be set together');
  }

  if (value.STORAGE_DRIVER === 's3') {
    const required = [
      ['S3_BUCKET', value.S3_BUCKET],
      ['S3_REGION', value.S3_REGION],
      ['S3_ACCESS_KEY_ID', value.S3_ACCESS_KEY_ID],
      ['S3_SECRET_ACCESS_KEY', value.S3_SECRET_ACCESS_KEY],
    ] as const;
    const missing = required.filter(([, v]) => v.length === 0).map(([k]) => k);
    if (missing.length > 0) {
      throw new Error(`STORAGE_DRIVER=s3 needs ${missing.join(', ')}`);
    }
    if (value.S3_ENDPOINT && !/^https?:\/\//.test(value.S3_ENDPOINT)) {
      throw new Error('S3_ENDPOINT must be an http(s) URL');
    }
  }

  // An unusable key is worse than a missing one, so this throws at boot instead of
  // letting a server come up unable to open every credential it already stored.
  const credentialKey =
    value.CREDENTIAL_ENCRYPTION_KEY.length > 0
      ? parseCredentialKey(value.CREDENTIAL_ENCRYPTION_KEY)
      : null;

  return {
    nodeEnv: value.NODE_ENV,
    port: value.API_PORT,
    webOrigin: value.WEB_ORIGIN.replace(/\/$/, ''),
    databaseUrl: value.DATABASE_URL,
    authDatabaseUrl: value.AUTH_DATABASE_URL,
    jwtSecret: value.JWT_SECRET,
    credentialKey,
    accessTtlSeconds: value.ACCESS_TOKEN_TTL_SECONDS,
    refreshTtlDays: value.REFRESH_TOKEN_TTL_DAYS,
    cookieDomain: value.COOKIE_DOMAIN ? value.COOKIE_DOMAIN : undefined,
    cookieSecure: value.COOKIE_SECURE,
    trustProxy: value.TRUST_PROXY,
    loginMaxFailures: value.LOGIN_MAX_FAILURES,
    loginLockMinutes: value.LOGIN_LOCK_MINUTES,
    passwordResetTtlMinutes: value.PASSWORD_RESET_TTL_MINUTES,
    emailVerificationTtlHours: value.EMAIL_VERIFICATION_TTL_HOURS,
    mailFrom: value.MAIL_FROM,
    mailboxDir,
    mailTransport: value.MAIL_TRANSPORT,
    smtpHost: value.SMTP_HOST,
    smtpPort: value.SMTP_PORT,
    smtpSecure: value.SMTP_SECURE,
    smtpUser: value.SMTP_USER,
    smtpPassword: value.SMTP_PASSWORD,
    redisUrl: value.REDIS_URL,
    rateLimitPerMinute: value.RATE_LIMIT_PER_MINUTE,
    retentionCron: value.RETENTION_CRON,
    retentionTimezone: value.RETENTION_TIMEZONE,
    retentionBatch: value.RETENTION_BATCH,
    recordingDir,
    storageDriver: value.STORAGE_DRIVER,
    s3Bucket: value.S3_BUCKET,
    s3Region: value.S3_REGION,
    s3Endpoint: value.S3_ENDPOINT,
    s3AccessKeyId: value.S3_ACCESS_KEY_ID,
    s3SecretAccessKey: value.S3_SECRET_ACCESS_KEY,
    recordingUrlTtlSeconds: value.RECORDING_URL_TTL_SECONDS,
    fcmProjectId: fcmConfigured ? value.FCM_PROJECT_ID : null,
    fcmClientEmail: fcmConfigured ? value.FCM_CLIENT_EMAIL : null,
    fcmPrivateKey: fcmConfigured ? value.FCM_PRIVATE_KEY.replace(/\\n/g, '\n') : null,
    callAiProvider: value.CALL_AI_PROVIDER,
    whisperBaseUrl: value.WHISPER_BASE_URL.replace(/\/$/, ''),
    whisperApiKey: value.WHISPER_API_KEY,
    whisperModel: value.WHISPER_MODEL,
    whisperTimeoutMs: value.WHISPER_TIMEOUT_MS,
    whisperLanguage: value.WHISPER_LANGUAGE.toLowerCase(),
    webhookMaxAttempts: value.WEBHOOK_MAX_ATTEMPTS,
    webhookBackoffSeconds: value.WEBHOOK_BACKOFF_SECONDS,
    webhookBatch: value.WEBHOOK_BATCH,
    webhookLeaseSeconds: value.WEBHOOK_LEASE_SECONDS,
    webhookTimeoutMs: value.WEBHOOK_TIMEOUT_MS,
    webhookPollSeconds: value.WEBHOOK_POLL_SECONDS,
    // Tests call the drain by hand; a timer would make them race and would send
    // real HTTPS requests to the example.com receivers they register.
    webhookAutoDrain: value.NODE_ENV === 'test' ? false : value.WEBHOOK_AUTO_DRAIN,
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
