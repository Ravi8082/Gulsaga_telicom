// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_CALL_DISPOSITION_LENGTH,
  type CallSentiment,
  type LeadOutcome,
  type RecordingMimeType,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import { APP_CONFIG, type AppConfig } from '../config/config';

export interface CallAiContext {
  callId: string;
  leadName: string;
  durationSeconds: number;
  outcome: LeadOutcome;
  disposition: string | null;
  notes: string | null;
  language: string;
  recording: { mimeType: RecordingMimeType; sizeBytes: number } | null;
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
      sentiment: POSITIVE.includes(context.outcome)
        ? 'positive'
        : NEGATIVE.includes(context.outcome)
          ? 'negative'
          : 'neutral',
      score: null,
      model: 'stub-v1',
      language: context.language,
    };
  }
}

@Injectable()
export class CallAiProviders {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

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
    if (this.config.callAiProvider === 'stub') return new StubCallAiProvider();
    return null;
  }
}
