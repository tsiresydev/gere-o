export interface BirthdayMonthItem {
  id: string;
  name: string;
  day: number;
  isToday: boolean;
}

export interface BirthdaysMonthResponse {
  year: number;
  month: number;
  monthLabel: string;
  items: BirthdayMonthItem[];
}
