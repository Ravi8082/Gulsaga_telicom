// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import cors from 'cors';
import type { RequestHandler } from 'express';
import type { AppConfig } from '../config/config';

/** The prefix the embeddable lead-form controller is mounted on. */
export const EMBEDDABLE_FORM_PREFIX = '/api/v1/public/lead-forms/';

/**
 * Two CORS policies on one server. The app's own pages get the exact web origin
 * with cookies. The embeddable lead-form endpoint is called from customer
 * websites, carries no cookie or session, and is the one path deliberately open
 * to any origin.
 */
export function apiCors(config: AppConfig): RequestHandler {
  const webCors = cors({
    origin: config.webOrigin,
    credentials: true,
    exposedHeaders: ['x-request-id'],
  });
  const embeddableCors = cors({
    origin: true,
    credentials: false,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['content-type'],
    maxAge: 600,
  });
  return (req, res, next) => {
    const policy = req.path.startsWith(EMBEDDABLE_FORM_PREFIX) ? embeddableCors : webCors;
    policy(req, res, next);
  };
}
