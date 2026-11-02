// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import path from 'node:path';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { JsonLogger } from '../common/logger.service';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  purpose: 'email_verification' | 'password_reset' | 'invitation' | 'follow_up';
}

/** The transport's answer. A follow-up is only marked sent when this says it left. */
export interface MailDelivery {
  ok: boolean;
  ref: string | null;
  errorCode?: string;
}

interface StoredMail extends MailMessage {
  id: string;
  from: string;
  createdAt: string;
}

/**
 * Two transports. `file` writes the message into the local mailbox directory, which the dev mailbox
 * page reads; that is how the tests and a laptop run. `smtp` hands it to a real relay and is required
 * in production, where the file transport would leave invitations and resets sitting on the server's
 * disk while the person waiting for them gets nothing.
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly transport: Transporter | null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly logger: JsonLogger,
  ) {
    if (config.mailTransport === 'file') {
      fs.mkdirSync(config.mailboxDir, { recursive: true });
      this.transport = null;
      return;
    }
    this.transport = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      // A production relay must encrypt the hop even when it is an internal one: the
      // message body carries single-use reset and invitation links.
      requireTLS: config.nodeEnv === 'production',
      auth:
        config.smtpUser.length > 0
          ? { user: config.smtpUser, pass: config.smtpPassword }
          : undefined,
    });
  }

  /** Proves the relay is reachable and the credentials work before the API accepts traffic. */
  async onModuleInit(): Promise<void> {
    if (!this.transport) return;
    try {
      await this.transport.verify();
      this.logger.log({
        event: 'mail.transport_ready',
        host: this.config.smtpHost,
        port: this.config.smtpPort,
        secure: this.config.smtpSecure,
      });
    } catch (error) {
      const code = smtpErrorCode(error);
      this.logger.error({ event: 'mail.transport_failed', host: this.config.smtpHost, code });
      throw new Error(`SMTP transport failed its startup check (${code})`);
    }
  }

  async send(message: MailMessage): Promise<MailDelivery> {
    if (this.transport) {
      try {
        const info = await this.transport.sendMail({
          from: this.config.mailFrom,
          to: message.to,
          subject: message.subject,
          text: message.text,
        });
        this.logger.log({ event: 'mail.sent', mailId: info.messageId, purpose: message.purpose });
        return { ok: true, ref: info.messageId };
      } catch (error) {
        const code = smtpErrorCode(error);
        this.logger.error({
          event: 'mail.send_failed',
          purpose: message.purpose,
          code,
        });
        return { ok: false, ref: null, errorCode: code };
      }
    }

    const stored: StoredMail = {
      id: randomUUID(),
      from: this.config.mailFrom,
      createdAt: new Date().toISOString(),
      ...message,
    };
    const file = path.join(this.config.mailboxDir, `${Date.now()}-${stored.id}.json`);
    fs.writeFileSync(file, JSON.stringify(stored, null, 2), { encoding: 'utf8', mode: 0o600 });
    this.logger.log({ event: 'mail.queued', mailId: stored.id, purpose: message.purpose });
    return { ok: true, ref: stored.id };
  }

  /** Development-only view used by the local mailbox page. */
  listRecent(
    limit = 25,
  ): Array<Pick<StoredMail, 'id' | 'to' | 'subject' | 'text' | 'createdAt' | 'purpose'>> {
    if (this.config.mailTransport !== 'file') return [];
    let files: string[] = [];
    try {
      files = fs
        .readdirSync(this.config.mailboxDir)
        .filter((name) => name.endsWith('.json'))
        .sort()
        .slice(-limit)
        .reverse();
    } catch {
      return [];
    }
    return files.flatMap((name) => {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(path.join(this.config.mailboxDir, name), 'utf8'),
        ) as StoredMail;
        return [
          {
            id: parsed.id,
            to: parsed.to,
            subject: parsed.subject,
            text: parsed.text,
            createdAt: parsed.createdAt,
            purpose: parsed.purpose,
          },
        ];
      } catch {
        return [];
      }
    });
  }
}

/** Nodemailer's error codes are short and safe; the message can quote the server banner. */
function smtpErrorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code.length > 0 ? code : 'UNKNOWN';
}
