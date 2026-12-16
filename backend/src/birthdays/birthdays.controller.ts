import { Controller, Get } from '@nestjs/common';
import { BirthdaysService } from './birthdays.service';
import { BirthdaysMonthResponse } from './dto/birthdays-response.dto';

@Controller('birthdays')
export class BirthdaysController {
  constructor(private readonly birthdays: BirthdaysService) {}

  @Get('current-month')
  async currentMonth(): Promise<BirthdaysMonthResponse> {
    return await this.birthdays.currentMonth();
  }
}
