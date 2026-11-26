import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from './common/auth/decorators';

@ApiTags('health')
@Controller()
export class AppController {
  /** Vérifie que l'API répond (utile pour l'hébergeur et le front). */
  @Public()
  @Get('health')
  health() {
    return { status: 'ok', service: 'rush-api', time: new Date().toISOString() };
  }
}
