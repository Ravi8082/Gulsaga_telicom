// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  createTaskSchema,
  taskListQuerySchema,
  updateTaskSchema,
  type CreateTaskInput,
  type TaskListQuery,
  type TaskRow,
  type UpdateTaskInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequireApiScopes } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { TasksService } from './tasks.service';

/**
 * Every signed-in member may keep their own tasks; the service decides which
 * rows they can see and whether they may assign work to somebody else.
 */
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @RequireApiScopes('tasks:read')
  list(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Query(new ZodValidationPipe(taskListQuerySchema)) query: TaskListQuery,
  ): Promise<TaskRow[]> {
    return this.tasks.list(auth, query);
  }

  @Post()
  @HttpCode(201)
  @RequireApiScopes('tasks:write')
  create(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createTaskSchema)) body: CreateTaskInput,
    @Req() req: AuthedRequest,
  ): Promise<TaskRow> {
    return this.tasks.create(auth, body, req);
  }

  @Patch(':id')
  @RequireApiScopes('tasks:write')
  update(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) taskId: string,
    @Body(new ZodValidationPipe(updateTaskSchema)) body: UpdateTaskInput,
    @Req() req: AuthedRequest,
  ): Promise<TaskRow> {
    return this.tasks.update(auth, taskId, body, req);
  }
}
