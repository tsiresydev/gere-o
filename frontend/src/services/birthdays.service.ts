import type { BirthdayMonth } from '../types/birthday';
import { api } from './api';

export const birthdaysService = {
  currentMonth(): Promise<BirthdayMonth> {
    return api<BirthdayMonth>('/birthdays/current-month');
  },
};
