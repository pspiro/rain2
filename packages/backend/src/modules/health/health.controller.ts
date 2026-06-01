import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOkResponse } from '@nestjs/swagger';
import { Public } from '../../auth/auth.decorators';

@ApiTags('Misc')
@Controller()
export class HealthController {
  /** Public liveness probe (smoke-tested after deploy). */
  @Public()
  @Get('health')
  @ApiOkResponse({
    schema: { type: 'object', properties: { status: { type: 'string', example: 'ok' } }, required: ['status'] },
  })
  health(): { status: string } {
    return { status: 'ok' };
  }
}
