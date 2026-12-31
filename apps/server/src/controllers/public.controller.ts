import { Controller, Get, Inject, Param, ParseIntPipe, Res } from '@nestjs/common';
import type { Response } from 'express';
import { getChallenge, listChallenges } from '@pixel/challenge-engine';
import { RULES_VERSION, USE_RESTRICTION_NOTICE } from '@pixel/shared';
import { CharactersService } from '../services/characters.service';
import { RULES_HASH, RULES_MARKDOWN } from '../services/rules';
import { GatewayService } from '../services/gateway.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { notFound } from '../common/errors';

/** Public, read-only endpoints (spectators included). */
@Controller()
export class PublicController {
  constructor(
    private readonly characters: CharactersService,
    private readonly gateways: GatewayService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('health')
  health() {
    return { ok: true, simulationMode: this.config.SIMULATION_MODE, storage: this.config.STORAGE_DRIVER, composer: this.characters.available };
  }

  @Get('rules')
  rules() {
    return { version: RULES_VERSION, hash: RULES_HASH, markdown: RULES_MARKDOWN, notice: USE_RESTRICTION_NOTICE };
  }

  @Get('challenges')
  challenges() {
    return listChallenges();
  }

  @Get('challenges/:number')
  challenge(@Param('number', ParseIntPipe) number: number) {
    let m;
    try {
      m = getChallenge(number);
    } catch {
      throw notFound('Challenge');
    }
    return {
      ...listChallenges().find((c) => c.number === number),
      brief: m.brief,
      environment: m.environment,
      objects: m.objects.map((o) => ({ id: o.id, name: o.name, description: o.description, actions: o.actions.map((a) => ({ name: a.name, description: a.description, args: a.args, roles: a.roles, maxUses: a.maxUses })) })),
      artifactFields: m.artifact.fields,
      rubric: m.rubric,
      limits: m.limits,
      roles: m.roles ?? null,
    };
  }

  @Get('characters/:id/sprite.png')
  async sprite(@Param('id') id: string, @Res() res: Response) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.send(await this.characters.file(id, 'sprite'));
  }

  @Get('characters/:id/portrait.png')
  async portrait(@Param('id') id: string, @Res() res: Response) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.send(await this.characters.file(id, 'portrait'));
  }

  @Get('characters/:id/meta')
  meta(@Param('id') id: string) {
    return this.characters.meta(id);
  }

  @Get('pricing')
  pricing() {
    return this.gateways.pricing.toJSON();
  }
}
