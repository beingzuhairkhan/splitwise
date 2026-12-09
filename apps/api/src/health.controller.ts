import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/auth.decorators';

@Controller('health')
export class HealthController {
  @Get()
  @Public()
  health() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }
}
