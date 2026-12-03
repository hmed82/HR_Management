import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { Public } from '@/auth/decorators/public.decorator';

@Controller()
export class AppController {
  @Public()
  @Get()
  @ApiOperation({ summary: 'Health check' })
  @ApiOkResponse({
    description: 'Service is up. Returns a simple status payload.',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'ok' },
        service: { type: 'string', example: 'hr-management-api' },
      },
    },
  })
  health(): { status: string; service: string } {
    return { status: 'ok', service: 'hr-management-api' };
  }
}
