import { WorkDayStatus } from '../enums/work-day-status.enum';
import { LeaveStatus } from '../enums/leave-status.enum';
import { LeaveType } from '../enums/leave-type.enum';

export interface MonthlyDayDetail {
  date: string;
  duration: number;
  period: 'morning' | 'afternoon' | 'full';
}

export interface MonthlyLeaveLike {
  startDate: string;
  endDate: string;
  leaveType: LeaveType | string;
  status: LeaveStatus | string;
  validated?: boolean;
  durationType?: string;
  startDurationType?: string;
  endDurationType?: string;
}

export interface WorkDayLike {
  date: string;
  status: string;
}

export interface MonthlyAbsencesResult {
  /** Congés payés/non payés approuvés. */
  leaveDays: number;
  /** Jours déclarés « Férié » dans l'application. */
  holidayDays: number;
  /** Congés + fériés à déduire des pointages. */
  totalDays: number;
  leaveDetails: MonthlyDayDetail[];
  holidayDetails: MonthlyDayDetail[];
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HALF_DAYS = ['HALF_DAY_MORNING', 'HALF_DAY_AFTERNOON'];

const round2 = (value: number): number => Math.round(value * 100) / 100;
const pad = (value: number): string => String(value).padStart(2, '0');
const toISO = (date: Date): string => date.toISOString().slice(0, 10);
const isWeekend = (date: Date): boolean => date.getUTCDay() === 0 || date.getUTCDay() === 6;
const isHalfDay = (type?: string): boolean => Boolean(type && HALF_DAYS.includes(type));

function periodEnd(year: number, month: number, upToISO: string): { start: string; end: string } {
  const start = `${year}-${pad(month)}-01`;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEnd = `${year}-${pad(month)}-${pad(daysInMonth)}`;
  return { start, end: DATE_PATTERN.test(upToISO) && upToISO < monthEnd ? upToISO : monthEnd };
}

function durationFor(request: MonthlyLeaveLike, date: string): { duration: number; period: MonthlyDayDetail['period'] } {
  const singleDay = request.startDate === request.endDate;
  const halfStart = isHalfDay(request.startDurationType ?? request.durationType);
  const halfEnd = isHalfDay(request.endDurationType ?? request.durationType);

  if (singleDay && (halfStart || halfEnd)) {
    const halfType = isHalfDay(request.startDurationType)
      ? request.startDurationType
      : isHalfDay(request.endDurationType)
        ? request.endDurationType
        : request.durationType;
    return {
      duration: 0.5,
      period: halfType === 'HALF_DAY_MORNING' ? 'morning' : 'afternoon',
    };
  }

  if (date === request.startDate && halfStart) {
    return {
      duration: 0.5,
      period: request.startDurationType === 'HALF_DAY_MORNING' ? 'morning' : 'afternoon',
    };
  }

  if (date === request.endDate && halfEnd) {
    return {
      duration: 0.5,
      period: request.endDurationType === 'HALF_DAY_MORNING' ? 'morning' : 'afternoon',
    };
  }

  return { duration: 1, period: 'full' };
}

/** Nombre de jours pointés COMPLETED, en semaine, dans la période demandée. */
export function countPointedDays(
  days: WorkDayLike[],
  year: number,
  month: number,
  upToISO: string,
): number {
  const { start, end } = periodEnd(year, month, upToISO);
  return days.filter((day) => {
    if (day.status !== WorkDayStatus.COMPLETED) return false;
    if (!DATE_PATTERN.test(day.date) || day.date < start || day.date > end) return false;
    return !isWeekend(new Date(`${day.date}T00:00:00.000Z`));
  }).length;
}

/** Congés approuvés et jours fériés déclarés dans l'application sur la période. */
export function calculateMonthlyAbsences(
  requests: MonthlyLeaveLike[],
  year: number,
  month: number,
  upToISO: string,
): MonthlyAbsencesResult {
  const { start, end } = periodEnd(year, month, upToISO);
  let leaveDays = 0;
  let holidayDays = 0;
  const leaveDetails: MonthlyDayDetail[] = [];
  const holidayDetails: MonthlyDayDetail[] = [];

  for (const request of requests) {
    if (request.status !== LeaveStatus.APPROVED || request.validated === false) continue;
    if (!DATE_PATTERN.test(request.startDate) || !DATE_PATTERN.test(request.endDate)) continue;
    if (request.endDate < start || request.startDate > end) continue;

    const overlapStart = request.startDate > start ? request.startDate : start;
    const overlapEnd = request.endDate < end ? request.endDate : end;

    for (
      const cursor = new Date(`${overlapStart}T00:00:00.000Z`);
      toISO(cursor) <= overlapEnd;
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    ) {
      if (isWeekend(cursor)) continue;
      const date = toISO(cursor);
      const detail: MonthlyDayDetail = { date, ...durationFor(request, date) };

      if (request.leaveType === LeaveType.HOLIDAY) {
        holidayDays += detail.duration;
        holidayDetails.push(detail);
      } else {
        leaveDays += detail.duration;
        leaveDetails.push(detail);
      }
    }
  }

  leaveDays = round2(leaveDays);
  holidayDays = round2(holidayDays);
  leaveDetails.sort((a, b) => a.date.localeCompare(b.date));
  holidayDetails.sort((a, b) => a.date.localeCompare(b.date));

  return {
    leaveDays,
    holidayDays,
    totalDays: round2(leaveDays + holidayDays),
    leaveDetails,
    holidayDetails,
  };
}
