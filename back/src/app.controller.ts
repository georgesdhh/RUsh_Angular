import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { Public } from './common/auth/decorators';
import type { EnvironmentVariables } from './config/env.validation';

@ApiTags('health')
@Controller()
export class AppController {
  constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

  /** Vérifie que l'API répond (utile pour l'hébergeur et le front). */
  @Public()
  @Get('health')
  health() {
    return { status: 'ok', service: 'rush-api', time: new Date().toISOString() };
  }

  /** Réglages publics utiles au front (ex. : affluence simulée → bandeau « mode démo »). */
  @Public()
  @Get('config')
  publicConfig() {
    return { crowdSimulation: this.config.get('CROWD_SIMULATION', { infer: true }) };
  }
}
