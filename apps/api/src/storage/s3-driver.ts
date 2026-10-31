// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  type GetObjectOutput,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'node:stream';
import { AppError } from '../common/app-error';
import { contentHash, recordingKey, type RecordingDriver } from './recording-driver';

export interface S3DriverOptions {
  bucket: string;
  region: string;
  /** S3-compatible endpoint such as Cloudflare R2. Path style is forced when set. */
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

/**
 * Object storage for recordings. Any replica can read any upload, and playback
 * can be handed to the client as a short-lived signed URL instead of streaming
 * the file through Node.
 */
export class S3Driver implements RecordingDriver {
  readonly id = 's3' as const;
  private readonly bucket: string;
  private readonly client: S3Client;

  constructor(options: S3DriverOptions) {
    this.bucket = options.bucket;
    this.client = new S3Client({
      region: options.region,
      ...(options.endpoint ? { endpoint: options.endpoint, forcePathStyle: true } : {}),
      ...(options.accessKeyId && options.secretAccessKey
        ? {
            credentials: {
              accessKeyId: options.accessKeyId,
              secretAccessKey: options.secretAccessKey,
            },
          }
        : {}),
    });
  }

  async save(orgId: string, callId: string, extension: string, data: Buffer, contentType: string) {
    const key = recordingKey(orgId, callId, extension);
    const sha256 = contentHash(data);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: data,
          ContentType: contentType,
          Metadata: { 'vaani-sha256': sha256 },
        }),
      );
    } catch {
      throw new AppError(500, 'INTERNAL', 'The recording could not be stored');
    }
    return { key, sha256 };
  }

  async open(key: string) {
    let found: GetObjectOutput;
    try {
      found = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch {
      throw new AppError(404, 'NOT_FOUND', 'The recording file is no longer available');
    }
    const body = found.Body;
    if (!body) throw new AppError(404, 'NOT_FOUND', 'The recording file is no longer available');
    return { stream: body as Readable, size: found.ContentLength ?? 0 };
  }

  async remove(key: string): Promise<void> {
    await this.client
      .send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
      .catch(() => undefined);
  }

  /** Signed only by the SDK; no network call, so expiry and key escaping are local. */
  async playbackUrl(key: string, ttlSeconds: number): Promise<string> {
    try {
      return await getSignedUrl(
        this.client,
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        { expiresIn: ttlSeconds },
      );
    } catch {
      throw new AppError(500, 'INTERNAL', 'The recording link could not be issued');
    }
  }
}
