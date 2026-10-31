// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiErrorBody } from '@vaani/shared';
import { isAppError } from './app-error';
import { JsonLogger } from './logger.service';

interface PgError {
  code?: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: JsonLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request & { requestId?: string }>();
    const requestId = request.requestId;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL';
    let message = 'Something went wrong. Try again.';
    let details: Record<string, string[]> | undefined;

    if (isAppError(exception)) {
      status = exception.status;
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const record = body as { message?: unknown; error?: unknown };
        message = Array.isArray(record.message)
          ? 'Please check the highlighted fields'
          : typeof record.message === 'string'
            ? record.message
            : message;
      }
      code = status === 429 ? 'RATE_LIMITED' : status === 401 ? 'UNAUTHORIZED' : code;
      if (status === 429) message = 'Too many attempts. Try again in a moment.';
    } else if (
      exception &&
      typeof exception === 'object' &&
      'type' in exception &&
      typeof (exception as { status?: unknown }).status === 'number'
    ) {
      // body-parser rejects a malformed or oversized request body with a plain
      // error carrying a status, not a Nest HttpException.
      const bodyError = exception as { type?: unknown; status: number };
      if (bodyError.status >= 400 && bodyError.status < 500) {
        status = bodyError.status;
        if (bodyError.type === 'entity.too.large') {
          code = 'PAYLOAD_TOO_LARGE';
          message = 'That upload is larger than the 25 MB limit.';
        } else {
          code = 'INVALID_REQUEST';
          message = 'The request body could not be read.';
        }
      }
    } else if (exception && typeof exception === 'object' && 'code' in exception) {
      const pgError = exception as PgError;
      if (pgError.code === '23505') {
        status = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message = 'That value is already in use.';
      } else if (pgError.code === '42501') {
        status = HttpStatus.FORBIDDEN;
        code = 'FORBIDDEN';
        message = 'You do not have access to this area.';
      }
    }

    if (status >= 500) {
      this.logger.error({
        event: 'request.failed',
        requestId,
        path: request.path,
        method: request.method,
        errorName: exception instanceof Error ? exception.name : 'UnknownError',
        errorMessage: exception instanceof Error ? exception.message : String(exception),
      });
    }

    const body: ApiErrorBody = {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        ...(requestId ? { requestId } : {}),
      },
    };
    response.status(status).json(body);
  }
}
