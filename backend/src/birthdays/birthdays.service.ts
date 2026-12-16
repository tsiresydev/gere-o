import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ContributionMemberStatus } from '../common/enums/contribution-member-status.enum';
import { madagascarDate } from '../common/utils/madagascar-calendar';
import { FRENCH_MONTHS } from '../config/constants';
import {
  ContributionMember,
  ContributionMemberDocument,
} from '../contributions/entities/contribution-member.schema';
import { BirthdaysMonthResponse, BirthdayMonthItem } from './dto/birthdays-response.dto';

@Injectable()
export class BirthdaysService {
  constructor(
    @InjectModel(ContributionMember.name)
    private readonly members: Model<ContributionMemberDocument>,
  ) {}

  /** Anniversaires du mois courant (Madagascar) des membres actifs de la caisse, triés par jour. */
  async currentMonth(now = new Date()): Promise<BirthdaysMonthResponse> {
    const local = madagascarDate(now);
    const year = local.getUTCFullYear();
    const month = local.getUTCMonth() + 1;
    const today = local.getUTCDate();

    const members = await this.members
      .find({ status: ContributionMemberStatus.ACTIVE, birthMonth: month })
      .exec();

    const items: BirthdayMonthItem[] = members
      .filter((member) => Number.isInteger(member.birthDay))
      .sort((a, b) => (a.birthDay ?? 0) - (b.birthDay ?? 0))
      .map((member) => ({
        id: String(member._id),
        name: member.name,
        day: member.birthDay as number,
        isToday: member.birthDay === today,
      }));

    return {
      year,
      month,
      monthLabel: `${FRENCH_MONTHS[month - 1]} ${year}`,
      items,
    };
  }
}
