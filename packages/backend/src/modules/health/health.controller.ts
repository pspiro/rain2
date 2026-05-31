import { Controller, Get } from '@nestjs/common';
import { Public } from '../../auth/auth.decorators';

@Controller()
export class HealthController {
  /** Public liveness probe (smoke-tested after deploy). */
  @Public()
  @Get('health')
  health(): { status: string } {
    return { status: 'ok' };
  }
}
