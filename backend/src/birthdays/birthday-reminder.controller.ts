import { Controller, Headers, Post, Query, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import { Public } from '../common/decorators/public.decorator';
import { BirthdayReminderService } from './birthday-reminder.service';

@Controller('scheduled')
export class BirthdayReminderController {
  constructor(
    private readonly reminders: BirthdayReminderService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('birthday-reminders')
  run(@Headers('authorization') authorization?: string, @Query('force') force?: string) {
    this.authenticate(authorization);
    return this.reminders.run(new Date(), { force: force === 'true' });
  }

  private authenticate(authorization?: string): void {
    const secret = this.config.get<string>('reminderTriggerSecret');
    if (!secret || secret.length < 32) {
      throw new ServiceUnavailableException('Déclencheur de rappel non configuré');
    }
    const provided = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
    const expectedBytes = Buffer.from(secret);
    const providedBytes = Buffer.from(provided);
    if (expectedBytes.length !== providedBytes.length || !timingSafeEqual(expectedBytes, providedBytes)) {
      throw new UnauthorizedException('Accès non autorisé');
    }
  }
}
