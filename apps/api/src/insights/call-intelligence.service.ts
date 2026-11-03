// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  type CallInsightRow,
  type CallIntelligence,
  type CallSentiment,
  type CallTranscriptRow,
  type LeadOutcome,
  type QaChecklistResult,
  type QaReviewInput,
  type QaReviewRow,
  type RecordingMimeType,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { callScopeFilter, resolveCallScope } from '../calls/call-access';
import { DbService } from '../db/db.service';
import { requireOrg } from '../leads/lead-access';
import { CallAiProviders, type CallAiOutput } from './call-ai.provider';

interface CallForAnalysis {
  id: string;
  lead_id: string;
  lead_name: string;
  duration_seconds: number;
  outcome: LeadOutcome;
  disposition: string | null;
  notes: string | null;
  recording_mime_type: RecordingMimeType | null;
  recording_size_bytes: string | null;
  recording_storage_key: string | null;
}

interface TranscriptDbRow {
  call_id: string;
  provider: string;
  language: string;
  text: string;
  created_at: Date;
  updated_at: Date;
}

interface InsightDbRow {
  call_id: string;
  provider: string;
  model: string;
  summary: string;
  suggested_disposition: string | null;
  sentiment: CallSentiment;
  score: number | null;
  created_at: Date;
  updated_at: Date;
}

interface QaDbRow {
  call_id: string;
  reviewer_user_id: string;
  reviewer_name: string;
  score: number;
  checklist: QaChecklistResult[];
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

const CALL_FOR_ANALYSIS = `
  SELECT c.id, c.lead_id, l.name AS lead_name, c.duration_seconds, c.outcome, c.disposition,
         c.notes, r.mime_type AS recording_mime_type, r.size_bytes AS recording_size_bytes,
         r.storage_key AS recording_storage_key
  FROM calls c
  JOIN leads l ON l.id = c.lead_id AND l.organization_id = c.organization_id
  LEFT JOIN call_recordings r ON r.call_id = c.id AND r.organization_id = c.organization_id`;

const TRANSCRIPT_COLUMNS =
  'call_id, provider, language, transcript AS text, created_at, updated_at';
const INSIGHT_COLUMNS = `call_id, provider, model, summary, suggested_disposition, sentiment,
  score, created_at, updated_at`;

@Injectable()
export class CallIntelligenceService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly providers: CallAiProviders,
  ) {}

  async get(auth: AuthContext, callId: string): Promise<CallIntelligence> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) =>
      this.read(client, orgId, callId, auth),
    );
  }

  async analyse(auth: AuthContext, callId: string, req?: AuthedRequest): Promise<CallIntelligence> {
    const orgId = requireOrg(auth);
    const provider = this.providers.resolve();

    const call = await this.db.withTenant(orgId, auth.userId, (client) =>
      this.readCall(client, orgId, callId, auth),
    );

    const recording =
      call.recording_mime_type && call.recording_size_bytes !== null && call.recording_storage_key
        ? {
            mimeType: call.recording_mime_type,
            sizeBytes: Number(call.recording_size_bytes),
            storageKey: call.recording_storage_key,
          }
        : null;

    if (provider.requiresRecording && !recording) {
      throw new AppError(
        422,
        'RECORDING_REQUIRED',
        'This provider needs the call recording, and none is attached to this call.',
      );
    }

    let output: CallAiOutput;
    try {
      output = await provider.analyse({
        callId: call.id,
        leadName: call.lead_name,
        durationSeconds: call.duration_seconds,
        outcome: call.outcome,
        disposition: call.disposition,
        notes: call.notes,
        language: 'en-IN',
        recording,
      });
    } catch (error) {
      // Provider credentials and response bodies can contain customer data; log a
      // fixed message and keep the cause out of the API response.
      if (error instanceof AppError) throw error;
      throw new AppError(
        502,
        'INTERNAL',
        'The analysis provider did not return a result. Try again later.',
      );
    }

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      await client.query(
        `INSERT INTO call_transcripts (
           organization_id, call_id, provider, language, transcript
         ) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (organization_id, call_id) DO UPDATE SET
           provider = EXCLUDED.provider,
           language = EXCLUDED.language,
           transcript = EXCLUDED.transcript,
           updated_at = now()`,
        [orgId, call.id, provider.name, output.language, output.transcript],
      );

      await client.query(
        `INSERT INTO call_insights (
           organization_id, call_id, provider, model, summary, suggested_disposition,
           sentiment, score
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (organization_id, call_id) DO UPDATE SET
           provider = EXCLUDED.provider,
           model = EXCLUDED.model,
           summary = EXCLUDED.summary,
           suggested_disposition = EXCLUDED.suggested_disposition,
           sentiment = EXCLUDED.sentiment,
           score = EXCLUDED.score,
           updated_at = now()`,
        [
          orgId,
          call.id,
          provider.name,
          output.model,
          output.summary,
          output.suggestedDisposition,
          output.sentiment,
          output.score,
        ],
      );

      await this.audit.record(client, orgId, {
        action: 'call.analysed',
        entityType: 'call',
        entityId: call.id,
        summary: `Call analysed with ${provider.name}`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: { provider: provider.name },
        ...auditRequestMeta(req),
      });

      return this.read(client, orgId, call.id, auth);
    });
  }

  async review(
    auth: AuthContext,
    callId: string,
    input: QaReviewInput,
    req?: AuthedRequest,
  ): Promise<CallIntelligence> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      await this.readCall(client, orgId, callId, auth);

      await client.query(
        `INSERT INTO qa_reviews (
           organization_id, call_id, reviewer_user_id, score, checklist, notes
         ) VALUES ($1,$2,$3,$4,$5::jsonb,$6)
         ON CONFLICT (organization_id, call_id) DO UPDATE SET
           reviewer_user_id = EXCLUDED.reviewer_user_id,
           score = EXCLUDED.score,
           checklist = EXCLUDED.checklist,
           notes = EXCLUDED.notes,
           updated_at = now()`,
        [
          orgId,
          callId,
          auth.userId,
          input.score,
          JSON.stringify(input.checklist),
          input.notes ?? null,
        ],
      );

      await this.audit.record(client, orgId, {
        action: 'qa.reviewed',
        entityType: 'call',
        entityId: callId,
        summary: `Call scored ${input.score}/100`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: { score: input.score },
        ...auditRequestMeta(req),
      });

      return this.read(client, orgId, callId, auth);
    });
  }

  private async read(
    client: PoolClient,
    orgId: string,
    callId: string,
    auth: AuthContext,
  ): Promise<CallIntelligence> {
    await this.readCall(client, orgId, callId, auth);

    const transcript = await client.query<TranscriptDbRow>(
      `SELECT ${TRANSCRIPT_COLUMNS} FROM call_transcripts
       WHERE organization_id = $1 AND call_id = $2`,
      [orgId, callId],
    );
    const insight = await client.query<InsightDbRow>(
      `SELECT ${INSIGHT_COLUMNS} FROM call_insights
       WHERE organization_id = $1 AND call_id = $2`,
      [orgId, callId],
    );
    const qa = await client.query<QaDbRow>(
      `SELECT q.call_id, q.reviewer_user_id, u.full_name AS reviewer_name, q.score,
              q.checklist, q.notes, q.created_at, q.updated_at
       FROM qa_reviews q
       JOIN users u ON u.id = q.reviewer_user_id
       WHERE q.organization_id = $1 AND q.call_id = $2`,
      [orgId, callId],
    );

    const transcriptRow = transcript.rows[0];
    const insightRow = insight.rows[0];
    const qaRow = qa.rows[0];

    return {
      callId,
      transcript: transcriptRow ? mapTranscript(transcriptRow) : null,
      insight: insightRow ? mapInsight(insightRow) : null,
      qaReview: qaRow ? mapQa(qaRow) : null,
      analysis: {
        configured: this.providers.configured,
        provider: this.providers.providerName,
        demo: this.providers.providerName === 'stub',
      },
    };
  }

  /** Fails closed with 404 when the call is outside the caller's scope. */
  private async readCall(
    client: PoolClient,
    orgId: string,
    callId: string,
    auth: AuthContext,
  ): Promise<CallForAnalysis> {
    const scope = callScopeFilter(auth, resolveCallScope(auth));
    const params = [...scope.params, callId];
    const result = await client.query<CallForAnalysis>(
      `${CALL_FOR_ANALYSIS}
       WHERE c.id = $${params.length} AND ${scope.where}`,
      params,
    );
    const row = result.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'That call was not found.');
    return row;
  }
}

function mapTranscript(row: TranscriptDbRow): CallTranscriptRow {
  return {
    callId: row.call_id,
    provider: row.provider,
    language: row.language,
    text: row.text,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapInsight(row: InsightDbRow): CallInsightRow {
  return {
    callId: row.call_id,
    provider: row.provider,
    model: row.model,
    summary: row.summary,
    suggestedDisposition: row.suggested_disposition,
    sentiment: row.sentiment,
    score: row.score,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapQa(row: QaDbRow): QaReviewRow {
  return {
    callId: row.call_id,
    reviewerUserId: row.reviewer_user_id,
    reviewerName: row.reviewer_name,
    score: row.score,
    checklist: Array.isArray(row.checklist) ? row.checklist : [],
    notes: row.notes,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
