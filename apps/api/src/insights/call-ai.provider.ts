// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Logger, Inject, Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import {
  MAX_CALL_DISPOSITION_LENGTH,
  RECORDING_MAX_BYTES,
  type CallSentiment,
  type LeadOutcome,
  type RecordingMimeType,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { StorageService } from '../storage/storage.service';

export interface CallAiContext {
  callId: string;
  leadName: string;
  durationSeconds: number;
  outcome: LeadOutcome;
  disposition: string | null;
  notes: string | null;
  language: string;
  recording: { mimeType: RecordingMimeType; sizeBytes: number; storageKey: string } | null;
}

export interface CallAiOutput {
  transcript: string;
  summary: string;
  suggestedDisposition: string | null;
  sentiment: CallSentiment;
  score: number | null;
  model: string;
  language: string;
}

/**
 * Seam for speech-to-text and summarisation. A real implementation must read the
 * recording through StorageService and return verbatim speech; it must never
 * invent content when audio is missing.
 */
export interface CallAiProvider {
  readonly name: string;
  readonly requiresRecording: boolean;
  analyse(context: CallAiContext): Promise<CallAiOutput>;
}

const POSITIVE: LeadOutcome[] = ['connected', 'interested', 'callback'];
const NEGATIVE: LeadOutcome[] = ['not_interested', 'wrong_number'];

/** The recorded outcome is agent-entered metadata, not a reading of tone. */
function sentimentFor(outcome: LeadOutcome): CallSentiment {
  if (POSITIVE.includes(outcome)) return 'positive';
  if (NEGATIVE.includes(outcome)) return 'negative';
  return 'neutral';
}

/**
 * Demo provider. It does not touch audio and says so in the transcript, so a
 * surfaced result can never be mistaken for real recognition. The config refuses
 * this provider in production.
 */
class StubCallAiProvider implements CallAiProvider {
  readonly name = 'stub';
  readonly requiresRecording = false;

  async analyse(context: CallAiContext): Promise<CallAiOutput> {
    const notes = context.notes?.trim() ?? '';
    const disposition = context.disposition?.trim() ?? null;
    const transcript = [
      '[Demo transcript — no audio was processed]',
      `Call with ${context.leadName}; ${context.durationSeconds}s; outcome ${context.outcome}.`,
      notes ? `Agent notes: ${notes}` : 'No agent notes were recorded.',
    ]
      .join('\n')
      .slice(0, 50_000);

    const summaryParts = [
      `Outcome recorded as ${context.outcome.replace(/_/g, ' ')}.`,
      disposition ? `Disposition: ${disposition}.` : null,
      notes || 'No agent notes were recorded.',
    ].filter((part): part is string => Boolean(part));

    return {
      transcript,
      summary: summaryParts.join(' ').slice(0, 2000),
      suggestedDisposition: disposition?.slice(0, MAX_CALL_DISPOSITION_LENGTH) ?? null,
      sentiment: sentimentFor(context.outcome),
      score: null,
      model: 'stub-v1',
      language: context.language,
    };
  }
}

/**
 * Condenses a verbatim transcript by keeping whole leading sentences. It only
 * ever repeats words the recogniser produced, so a summary can never describe
 * something that was not said.
 */
export function extractiveSummary(transcript: string, limit = 600): string {
  const clean = transcript.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;

  const sentences = clean.match(/[^.!?।]+[.!?।]+/g) ?? [];
  let kept = '';
  for (const sentence of sentences) {
    const next = `${kept} ${sentence}`.trim();
    if (next.length > limit) break;
    kept = next;
  }
  if (kept.length === 0) kept = clean.slice(0, limit).trimEnd();
  return `${kept} …`;
}

async function readAll(stream: Readable, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > limit) {
      stream.destroy();
      throw new AppError(502, 'INTERNAL', 'The recording is too large to transcribe.');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * Self-hosted speech-to-text. It speaks the OpenAI-compatible
 * `POST /v1/audio/transcriptions` contract (faster-whisper-server, Speaches,
 * or any shim exposing that route), so the audio never leaves infrastructure
 * the operator controls.
 *
 * Whisper transcribes; it does not summarise, classify or suggest. The summary
 * is extractive, the suggested disposition is left empty rather than echoing the
 * agent's own entry, and sentiment is derived from the recorded outcome.
 */
class WhisperCallAiProvider implements CallAiProvider {
  readonly name = 'whisper';
  readonly requiresRecording = true;
  private readonly logger = new Logger(WhisperCallAiProvider.name);

  constructor(
    private readonly config: AppConfig,
    private readonly storage: StorageService,
  ) {}

  async analyse(context: CallAiContext): Promise<CallAiOutput> {
    const transcript = await this.transcribe(context);
    const language = this.config.whisperLanguage || 'auto';

    return {
      transcript,
      summary: extractiveSummary(transcript).slice(0, 2000),
      suggestedDisposition: null,
      sentiment: sentimentFor(context.outcome),
      score: null,
      model: this.config.whisperModel,
      language,
    };
  }

  private async transcribe(context: CallAiContext): Promise<string> {
    const recording = context.recording;
    if (!recording) {
      throw new AppError(
        422,
        'RECORDING_REQUIRED',
        'This provider needs the call recording, and none is attached to this call.',
      );
    }

    const audio = await this.readAudio(recording.storageKey);
    const form = new FormData();
    const extension = recording.mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'audio';
    form.append('file', new Blob([audio], { type: recording.mimeType }), `call.${extension}`);
    form.append('model', this.config.whisperModel);
    form.append('response_format', 'json');
    if (this.config.whisperLanguage) form.append('language', this.config.whisperLanguage);

    const headers: Record<string, string> = {};
    if (this.config.whisperApiKey) headers.authorization = `Bearer ${this.config.whisperApiKey}`;

    let response: Response;
    try {
      response = await fetch(`${this.config.whisperBaseUrl}/v1/audio/transcriptions`, {
        method: 'POST',
        headers,
        body: form,
        signal: AbortSignal.timeout(this.config.whisperTimeoutMs),
      });
    } catch (error) {
      // A fetch rejection message can contain the endpoint address; log the class only.
      this.logger.error({
        event: 'ai.transcribe_unreachable',
        model: this.config.whisperModel,
        error: error instanceof Error ? error.name : 'UnknownError',
      });
      throw new AppError(
        502,
        'INTERNAL',
        'The transcription service could not be reached. Try again later.',
      );
    }

    if (!response.ok) {
      this.logger.error({
        event: 'ai.transcribe_rejected',
        model: this.config.whisperModel,
        status: response.status,
      });
      throw new AppError(
        502,
        'INTERNAL',
        'The transcription service refused the recording. Try again later.',
      );
    }

    let text: unknown;
    try {
      const body = (await response.json()) as { text?: unknown };
      text = body.text;
    } catch {
      text = null;
    }
    if (typeof text !== 'string' || text.trim().length === 0) {
      this.logger.error({ event: 'ai.transcribe_empty', model: this.config.whisperModel });
      throw new AppError(
        502,
        'INTERNAL',
        'The transcription service did not return a transcript. Try again later.',
      );
    }

    return text.trim().slice(0, 50_000);
  }

  private async readAudio(storageKey: string): Promise<Buffer> {
    try {
      const content = await this.storage.open(storageKey);
      return await readAll(content.stream, RECORDING_MAX_BYTES);
    } catch (error) {
      if (error instanceof AppError) throw error;
      this.logger.error({
        event: 'ai.recording_unreadable',
        error: error instanceof Error ? error.name : 'UnknownError',
      });
      throw new AppError(
        502,
        'INTERNAL',
        'The recording could not be read for transcription. Try again later.',
      );
    }
  }
}

@Injectable()
export class CallAiProviders {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly storage: StorageService,
  ) {}

  get configured(): boolean {
    return this.select() !== null;
  }

  get providerName(): string | null {
    return this.select()?.name ?? null;
  }

  resolve(): CallAiProvider {
    const provider = this.select();
    if (!provider) {
      throw new AppError(
        503,
        'PROVIDER_NOT_CONFIGURED',
        'Call analysis is not configured. Set CALL_AI_PROVIDER once a transcription provider account is ready; nothing is generated without one.',
      );
    }
    return provider;
  }

  private select(): CallAiProvider | null {
    if (this.config.callAiProvider === 'whisper') {
      return new WhisperCallAiProvider(this.config, this.storage);
    }
    if (this.config.callAiProvider === 'stub') return new StubCallAiProvider();
    return null;
  }
}
