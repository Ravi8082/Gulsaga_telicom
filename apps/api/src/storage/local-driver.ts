// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../common/app-error';
import {
  contentHash,
  recordingKey,
  type RecordingContent,
  type RecordingDriver,
  type StoredRecording,
} from './recording-driver';

/**
 * Recordings on the local filesystem. Fine for one process and for development;
 * a multi-replica deployment must use the S3 driver, because a file written to
 * one replica is not readable from another.
 */
export class LocalDriver implements RecordingDriver {
  readonly id = 'local' as const;

  constructor(private readonly root: string) {}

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
  ): Promise<StoredRecording> {
    const key = recordingKey(orgId, callId, extension);
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    try {
      await fs.writeFile(full, data, { mode: 0o600 });
    } catch {
      await fs.rm(full, { force: true }).catch(() => undefined);
      throw new AppError(500, 'INTERNAL', 'The recording could not be stored');
    }
    return { key, sha256: contentHash(data) };
  }

  async open(key: string): Promise<RecordingContent> {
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
    let full: string;
    try {
      full = this.resolve(key);
    } catch {
      return;
    }
    await fs.rm(full, { force: true }).catch(() => undefined);
  }
}
