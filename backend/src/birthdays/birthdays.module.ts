import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ContributionsModule } from '../contributions/contributions.module';
import {
  ContributionMember,
  ContributionMemberSchema,
} from '../contributions/entities/contribution-member.schema';
import {
  NotificationLog,
  NotificationLogSchema,
} from '../contributions/entities/notification-log.schema';
import { BirthdayReminderController } from './birthday-reminder.controller';
import { BirthdayReminderService } from './birthday-reminder.service';
import { BirthdaysController } from './birthdays.controller';
import { BirthdaysService } from './birthdays.service';

@Module({
  imports: [
    ConfigModule,
    ContributionsModule,
    MongooseModule.forFeature([
      { name: ContributionMember.name, schema: ContributionMemberSchema },
      { name: NotificationLog.name, schema: NotificationLogSchema },
    ]),
  ],
  controllers: [BirthdaysController, BirthdayReminderController],
  providers: [BirthdaysService, BirthdayReminderService],
})
export class BirthdaysModule {}
