// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/app-error';

/**
 * Recording files live on local disk in this phase. The interface is deliberately
 * small so an S3 adapter can replace the implementation at deployment without
 * touching the calls module: save, open, remove.
 */
@Injectable()
export class StorageService {
  private readonly root: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.root = path.resolve(config.recordingDir);
  }

  private resolve(key: string): string {
    const full = path.resolve(this.root, key);
    if (full !== this.root && !full.startsWith(`${this.root}${path.sep}`)) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Invalid storage key');
    }
    return full;
  }

  async save(
    orgId: string,
    callId: string,
    extension: string,
    data: Buffer,
  ): Promise<{
    key: string;
    sha256: string;
  }> {
    const key = `${orgId}/${callId}-${randomUUID()}.${extension}`;
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    try {
      await fs.writeFile(full, data, { mode: 0o600 });
    } catch {
      await fs.rm(full, { force: true }).catch(() => undefined);
      throw new AppError(500, 'INTERNAL', 'The recording could not be stored');
    }
    const sha256 = createHash('sha256').update(data).digest('hex');
    return { key, sha256 };
  }

  async open(key: string): Promise<{ stream: ReadStream; size: number }> {
    const full = this.resolve(key);
    let size: number;
    try {
      const stat = await fs.stat(full);
      if (!stat.isFile()) throw new Error('not a file');
      size = stat.size;
    } catch {
      throw new AppError(404, 'NOT_FOUND', 'The recording file is no longer available');
    }
    return { stream: createReadStream(full), size };
  }

  async remove(key: string): Promise<void> {
    const full = this.resolve(key);
    await fs.rm(full, { force: true }).catch(() => undefined);
  }
}
