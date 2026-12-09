import { BadRequestException, Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser, type AuthPrincipal } from '../common/decorators';
import { AssistantService } from './assistant.service';

const MAX_QUESTION = 500;

/**
 * Read-only assistant. POST /assistant/ask never writes anything; the service
 * only runs fixed, company-scoped, permission-checked reads. There is no
 * endpoint here that can mutate data.
 */
@Controller('assistant')
export class AssistantController {
  constructor(private readonly service: AssistantService) {}

  @Get('capabilities')
  capabilities() {
    return this.service.capabilities();
  }

  @Post('ask')
  ask(@CurrentUser() user: AuthPrincipal, @Body() body: { question?: unknown }) {
    const question = body?.question;
    if (typeof question !== 'string' || !question.trim()) {
      throw new BadRequestException('question is required');
    }
    if (question.length > MAX_QUESTION) {
      throw new BadRequestException(`question must be at most ${MAX_QUESTION} characters`);
    }
    return this.service.ask(user, question);
  }
}
