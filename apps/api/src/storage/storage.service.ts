// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { LocalDriver } from './local-driver';
import { S3Driver } from './s3-driver';
import type { RecordingContent, RecordingDriver, StoredRecording } from './recording-driver';

/**
 * Recording storage behind one small interface so the calls module never learns
 * where a file lives. Selected by STORAGE_DRIVER: local disk for development,
 * S3 or an S3-compatible bucket (Cloudflare R2) for deployment.
 */
@Injectable()
export class StorageService {
  private readonly driver: RecordingDriver;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.driver =
      config.storageDriver === 's3'
        ? new S3Driver({
            bucket: config.s3Bucket,
            region: config.s3Region,
            endpoint: config.s3Endpoint,
            accessKeyId: config.s3AccessKeyId,
            secretAccessKey: config.s3SecretAccessKey,
          })
        : new LocalDriver(config.recordingDir);
  }

  get driverId(): 'local' | 's3' {
    return this.driver.id;
  }

  save(
    orgId: string,
    callId: string,
    extension: string,
    data: Buffer,
    contentType: string,
  ): Promise<StoredRecording> {
    return this.driver.save(orgId, callId, extension, data, contentType);
  }

  open(key: string): Promise<RecordingContent> {
    return this.driver.open(key);
  }

  remove(key: string): Promise<void> {
    return this.driver.remove(key);
  }

  /**
   * A short-lived link the client can fetch itself. Only object storage can do
   * this; on local disk the API keeps streaming the file.
   */
  playbackUrl(key: string): Promise<string | null> {
    if (!this.driver.playbackUrl) return Promise.resolve(null);
    return this.driver.playbackUrl(key, this.config.recordingUrlTtlSeconds);
  }
}
