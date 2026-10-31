// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PipelineStageRow, PipelineSummary, StageCategory } from '@vaani/shared';
import type { AuthContext } from '../common/auth.types';
import { DbService } from '../db/db.service';
import { requireOrg } from '../leads/lead-access';

interface PipelineJoinRow {
  id: string;
  name: string;
  is_default: boolean;
  stage_id: string | null;
  stage_key: string | null;
  stage_name: string | null;
  position: number | null;
  category: string | null;
}

@Injectable()
export class PipelinesService {
  constructor(private readonly db: DbService) {}

  async list(auth: AuthContext): Promise<PipelineSummary[]> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<PipelineJoinRow>(
        `SELECT p.id, p.name, p.is_default,
                s.id AS stage_id, s.key AS stage_key, s.name AS stage_name,
                s.position, s.category
         FROM pipelines p
         LEFT JOIN pipeline_stages s ON s.pipeline_id = p.id
         WHERE p.organization_id = $1
         ORDER BY p.is_default DESC, p.created_at, s.position`,
        [orgId],
      );

      const pipelines = new Map<string, PipelineSummary>();
      for (const row of result.rows) {
        let pipeline = pipelines.get(row.id);
        if (!pipeline) {
          pipeline = { id: row.id, name: row.name, isDefault: row.is_default, stages: [] };
          pipelines.set(row.id, pipeline);
        }
        if (row.stage_id && row.stage_key && row.stage_name && row.position !== null) {
          const stage: PipelineStageRow = {
            id: row.stage_id,
            key: row.stage_key,
            name: row.stage_name,
            position: row.position,
            category: row.category as StageCategory,
          };
          pipeline.stages.push(stage);
        }
      }
      return [...pipelines.values()];
    });
  }
}
