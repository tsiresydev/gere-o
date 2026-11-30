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

export interface MonthlyWorkedDaysResult {
  /** Jours ouvrés (lundi–vendredi) de la période, week-ends exclus. */
  businessDays: number;
  /** Jours déclarés « Férié » dans l'application. */
  holidayDays: number;
  /** Congés payés/non payés approuvés. */
  leaveDays: number;
  /** Jours ouvrés − fériés − congés. */
  workedDays: number;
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

/**
 * Calcule les jours travaillés d'un mois : jours ouvrés − jours fériés déclarés − congés approuvés.
 * Le mois courant est arrêté à `upToISO` ; un mois passé est compté jusqu'à sa fin.
 */
export function calculateMonthlyWorkedDays(
  requests: MonthlyLeaveLike[],
  year: number,
  month: number,
  upToISO: string,
): MonthlyWorkedDaysResult {
  const monthStart = `${year}-${pad(month)}-01`;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEnd = `${year}-${pad(month)}-${pad(daysInMonth)}`;
  const end = DATE_PATTERN.test(upToISO) && upToISO < monthEnd ? upToISO : monthEnd;

  const empty: MonthlyWorkedDaysResult = {
    businessDays: 0,
    holidayDays: 0,
    leaveDays: 0,
    workedDays: 0,
    leaveDetails: [],
    holidayDetails: [],
  };
  if (end < monthStart) return empty;

  let businessDays = 0;
  for (
    const cursor = new Date(`${monthStart}T00:00:00.000Z`);
    toISO(cursor) <= end;
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  ) {
    if (!isWeekend(cursor)) businessDays += 1;
  }

  let holidayDays = 0;
  let leaveDays = 0;
  const leaveDetails: MonthlyDayDetail[] = [];
  const holidayDetails: MonthlyDayDetail[] = [];

  for (const request of requests) {
    if (request.status !== LeaveStatus.APPROVED || request.validated === false) continue;
    if (!DATE_PATTERN.test(request.startDate) || !DATE_PATTERN.test(request.endDate)) continue;

    if (request.endDate < monthStart || request.startDate > end) continue;

    const overlapStart = request.startDate > monthStart ? request.startDate : monthStart;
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

  holidayDays = round2(holidayDays);
  leaveDays = round2(leaveDays);
  leaveDetails.sort((a, b) => a.date.localeCompare(b.date));
  holidayDetails.sort((a, b) => a.date.localeCompare(b.date));

  return {
    businessDays,
    holidayDays,
    leaveDays,
    workedDays: Math.max(0, round2(businessDays - holidayDays - leaveDays)),
    leaveDetails,
    holidayDetails,
  };
}
