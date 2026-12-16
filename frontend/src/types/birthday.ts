export interface BirthdayMonthItem {
  id: string;
  name: string;
  day: number;
  isToday: boolean;
}

export interface BirthdayMonth {
  year: number;
  month: number;
  monthLabel: string;
  items: BirthdayMonthItem[];
}
