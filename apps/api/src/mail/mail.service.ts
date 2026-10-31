// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { JsonLogger } from '../common/logger.service';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  purpose: 'email_verification' | 'password_reset' | 'invitation';
}

interface StoredMail extends MailMessage {
  id: string;
  from: string;
  createdAt: string;
}

/**
 * Phase 1 uses a file transport: messages are written to the local mailbox
 * directory and can be opened from the dev mailbox page. SMTP delivery is not
 * implemented yet and is marked as pending in the Phase 1 report.
 */
@Injectable()
export class MailService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly logger: JsonLogger,
  ) {
    fs.mkdirSync(this.config.mailboxDir, { recursive: true });
  }

  async send(message: MailMessage): Promise<void> {
    if (this.config.nodeEnv === 'production') {
      this.logger.error({
        event: 'mail.transport_missing',
        purpose: message.purpose,
        detail: 'No production mail transport is configured',
      });
      return;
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
  }

  /** Development-only view used by the local mailbox page. */
  listRecent(
    limit = 25,
  ): Array<Pick<StoredMail, 'id' | 'to' | 'subject' | 'text' | 'createdAt' | 'purpose'>> {
    if (this.config.nodeEnv === 'production') return [];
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
