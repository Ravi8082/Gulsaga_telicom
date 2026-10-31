// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';

export interface StoredRecording {
  key: string;
  sha256: string;
}

export interface RecordingContent {
  stream: Readable;
  size: number;
}

/**
 * A recording backend. Only three operations are needed by the calls module;
 * `playbackUrl` is optional because a local disk has no way to hand the file to
 * a client directly, while object storage can.
 */
export interface RecordingDriver {
  readonly id: 'local' | 's3';
  save(
    orgId: string,
    callId: string,
    extension: string,
    data: Buffer,
    contentType: string,
  ): Promise<StoredRecording>;
  open(key: string): Promise<RecordingContent>;
  remove(key: string): Promise<void>;
  playbackUrl?(key: string, ttlSeconds: number): Promise<string>;
}

export function contentHash(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

export function recordingKey(orgId: string, callId: string, extension: string): string {
  return `${orgId}/${callId}-${randomUUID()}.${extension}`;
}
