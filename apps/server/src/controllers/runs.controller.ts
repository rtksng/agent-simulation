import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  AnnounceRequestSchema,
  ApproveBudgetRequestSchema,
  ConcurrencyRequestSchema,
  CreateRunRequestSchema,
  CustomChallengeRequestSchema,
  ExtendNegotiationRequestSchema,
  PresetSchema,
  ResetMemoryRequestSchema,
  ROUTE_TABLE,
  SpeedRequestSchema,
} from '@pixel/shared';
import { AdminGuard, roleOf } from '../common/auth';
import { parseBody } from '../common/errors';
import { APP_CONFIG, type AppConfig } from '../config';
import { RunsService } from '../services/runs.service';
import { GatewayService } from '../services/gateway.service';
import { AuditService } from '../services/audit.service';

@Controller()
export class RunsController {
  constructor(
    private readonly runs: RunsService,
    private readonly gateways: GatewayService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private role(req: Request) {
    return roleOf(req, this.config.SESSION_SECRET);
  }

  // ───────────── Runs ─────────────

  @Post('runs')
  @UseGuards(AdminGuard)
  create(@Body() body: unknown) {
    const parsed = parseBody(CreateRunRequestSchema.extend({ allowFixture: z.boolean().optional() }), body);
    const { allowFixture, ...config } = parsed;
    return this.runs.create(config, 'admin', { allowFixture });
  }

  @Get('runs')
  list() {
    return this.runs.list();
  }

  @Get('runs/:id')
  get(@Param('id') id: string) {
    return this.runs.get(id);
  }

  @Post('runs/:id/speed')
  @UseGuards(AdminGuard)
  speed(@Param('id') id: string, @Body() body: unknown) {
    return this.runs.speed(id, parseBody(SpeedRequestSchema, body).speed, 'admin');
  }

  @Post('runs/:id/concurrency')
  @UseGuards(AdminGuard)
  concurrency(@Param('id') id: string, @Body() body: unknown) {
    const b = parseBody(ConcurrencyRequestSchema, body);
    return this.runs.concurrency(id, b.executionMode, b.maxConcurrentInstances, 'admin');
  }

  @Post('runs/:id/challenges/announce')
  @UseGuards(AdminGuard)
  announce(@Param('id') id: string, @Body() body: unknown) {
    return this.runs.announce(id, parseBody(AnnounceRequestSchema, body ?? {}).challengeNumber, 'admin');
  }

  @Post('runs/:id/negotiation/extend')
  @UseGuards(AdminGuard)
  extend(@Param('id') id: string, @Body() body: unknown) {
    const b = parseBody(ExtendNegotiationRequestSchema, body);
    return this.runs.extendNegotiation(id, b.extraRounds, b.extraUsd, 'admin');
  }

  @Post('runs/:id/negotiation/proceed-unresolved')
  @UseGuards(AdminGuard)
  proceed(@Param('id') id: string, @Body() body: unknown) {
    parseBody(z.object({ confirm: z.literal(true) }), body);
    return this.runs.proceedUnresolved(id, 'admin');
  }

  @Post('runs/:id/budget/approve')
  @UseGuards(AdminGuard)
  approve(@Param('id') id: string, @Body() body: unknown) {
    const b = parseBody(ApproveBudgetRequestSchema, body);
    return this.runs.approveBudget(id, b.scope, b.newLimitUsd, 'admin');
  }

  @Post('runs/:id/memory/reset')
  @UseGuards(AdminGuard)
  reset(@Param('id') id: string, @Body() body: unknown) {
    return this.runs.resetMemory(id, parseBody(ResetMemoryRequestSchema, body ?? {}).agentIds, 'admin');
  }

  @Post('runs/:id/custom-challenges')
  @UseGuards(AdminGuard)
  custom(@Param('id') id: string, @Body() body: unknown) {
    return this.runs.addCustomChallenge(id, parseBody(CustomChallengeRequestSchema, body), 'admin');
  }

  @Get('runs/:id/estimate')
  async runEstimate(@Param('id') id: string) {
    const run = await this.runs.get(id);
    return this.runs.estimate(run.preset as 'balanced', (run.config as { challengeOrder?: number[] }).challengeOrder);
  }

  @Get('estimate')
  estimate(@Query('preset') preset?: string, @Query('challenges') challenges?: string, @Query('singleModel') singleModel?: string) {
    const p = PresetSchema.catch('balanced').parse(preset);
    const order = challenges ? challenges.split(',').map(Number).filter((n) => n >= 1 && n <= 15) : undefined;
    return this.runs.estimate(p, order, singleModel === 'true');
  }

  // ───────────── Events, replay, inspection ─────────────

  @Get('runs/:id/events')
  events(@Param('id') id: string, @Req() req: Request, @Query('fromSeq') fromSeq?: string, @Query('limit') limit?: string, @Query('types') types?: string) {
    return this.runs.events(id, Number(fromSeq ?? 1) || 1, Number(limit ?? 1000) || 1000, this.role(req), types ? types.split(',') : undefined);
  }

  @Get('runs/:id/snapshot')
  async snapshot(@Param('id') id: string, @Query('atSeq') atSeq?: string) {
    const s = await this.runs.stateAt(id, atSeq ? Number(atSeq) : undefined);
    return { seq: s.seq, state: s.state };
  }

  @Get('runs/:id/agents/:agentId')
  inspector(@Param('id') id: string, @Param('agentId') agentId: string, @Req() req: Request) {
    return this.runs.inspector(id, agentId, this.role(req));
  }

  @Get('runs/:id/conversations/private')
  @UseGuards(AdminGuard)
  privateMessages(@Param('id') id: string, @Query('agentId') agentId?: string) {
    return this.runs.privateConversations(id, agentId, 'admin');
  }

  // ───────────── Usage & analytics ─────────────

  @Get('runs/:id/usage')
  usage(@Param('id') id: string) {
    return this.runs.usage(id);
  }

  @Get('runs/:id/usage/export.csv')
  @UseGuards(AdminGuard)
  async usageCsv(@Param('id') id: string, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="usage-${id}.csv"`);
    res.send(await this.runs.usageCsv(id, 'admin'));
  }

  @Get('runs/:id/analytics')
  analytics(@Param('id') id: string) {
    return this.runs.analytics(id);
  }

  @Get('analytics/compare')
  compare(@Query('runIds') runIds = '') {
    return this.runs.compare(runIds.split(',').filter(Boolean));
  }

  @Get('runs/:id/export')
  @UseGuards(AdminGuard)
  exportRun(@Param('id') id: string) {
    return this.runs.exportRun(id, 'admin');
  }

  // ───────────── Settings & governance ─────────────

  @Get('settings/models')
  @UseGuards(AdminGuard)
  models() {
    const live = this.gateways.gateway('mock').config;
    return { models: live.models, defaultMode: this.gateways.defaultMode(), presets: ROUTE_TABLE, budgets: { tournamentUsd: this.config.TOURNAMENT_BUDGET_USD, dailyUsd: this.config.DAILY_BUDGET_USD, perRequestUsd: this.config.CLAUDE_PER_REQUEST_USD } };
  }

  @Post('settings/models/verify')
  @UseGuards(AdminGuard)
  async verify() {
    await this.audit.log('admin', 'settings.verify_models', null);
    return this.gateways.gateway('live').verifyModels({ fast: ['low'], primary: ['low', 'medium', 'high'], evaluator: ['high'] });
  }

  @Get('audit-logs')
  @UseGuards(AdminGuard)
  auditLogs(@Query('limit') limit?: string, @Query('before') before?: string) {
    return this.audit.list(Number(limit ?? 100) || 100, before);
  }

  // Declared last: Express matches routes in order, so specific POST /runs/:id/<name> routes above win.
  @Post('runs/:id/:action')
  @UseGuards(AdminGuard)
  control(@Param('id') id: string, @Param('action') action: string) {
    const a = parseBody(z.enum(['start', 'pause', 'resume', 'stop', 'step', 'emergency-stop']), action);
    return this.runs.control(id, a, 'admin');
  }
}
