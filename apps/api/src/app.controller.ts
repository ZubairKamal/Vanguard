import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('meta')
@Controller()
export class AppController {
  @Get()
  @ApiOperation({ summary: 'Service info' })
  root(): { name: string; version: string } {
    return { name: 'vanguard-erp-api', version: '0.1.0' };
  }
}
