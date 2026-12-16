import { ServiceUnavailableException } from '@nestjs/common';
import Holidays from 'date-holidays';

/** Date locale de Madagascar (UTC+3), représentée en UTC pour les calculs calendaires. */
export function madagascarDate(now: Date): Date {
  return new Date(now.getTime() + 3 * 60 * 60 * 1000);
}

const holidayCache = new Map<string, Set<string>>();

/** Jours fériés publics de Madagascar pour une année, plus les jours fériés déclarés dans l'application. */
export function holidayDates(year: number, extraHolidays: string[] = []): Set<string> {
  const cacheKey = `${year}|${extraHolidays.join(',')}`;
  const cached = holidayCache.get(cacheKey);
  if (cached) return cached;

  const calendar = new Holidays('MG');
  const dates = new Set([
    ...calendar
      .getHolidays(year)
      .filter((holiday) => holiday.type === 'public')
      .map((holiday) => holiday.date.slice(0, 10)),
    ...extraHolidays,
  ]);
  holidayCache.set(cacheKey, dates);
  return dates;
}

/** Un jour ouvrable : ni week-end, ni jour férié malgache. `date` est interprétée en jours UTC. */
export function isWorkingDay(date: Date, extraHolidays: string[] = []): boolean {
  const day = date.getUTCDay();
  if (day === 0 || day === 6) return false;
  return !holidayDates(date.getUTCFullYear(), extraHolidays).has(date.toISOString().slice(0, 10));
}

/** Premier jour ouvrable (1 à 31) d'un mois, en excluant week-ends et jours fériés. */
export function firstWorkingDay(year: number, month: number, extraHolidays: string[] = []): number {
  for (let day = 1; day <= 31; day += 1) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1) break;
    if (isWorkingDay(date, extraHolidays)) return day;
  }
  throw new Error('Aucun jour ouvrable trouvé');
}

/** Premier jour ouvrable à partir de `date` (inclusivement). */
export function nextWorkingDay(date: Date, extraHolidays: string[] = []): Date {
  let cursor = new Date(date.getTime());
  while (!isWorkingDay(cursor, extraHolidays)) {
    cursor = new Date(cursor.getTime() + 86_400_000);
  }
  return cursor;
}

/** Dernier jour ouvrable strictement avant `date`. */
export function previousWorkingDay(date: Date, extraHolidays: string[] = []): Date {
  let cursor = new Date(date.getTime() - 86_400_000);
  while (!isWorkingDay(cursor, extraHolidays)) {
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  return cursor;
}

/** Valide une liste de jours fériés déclarés (format AAAA-MM-JJ). */
export function validateExtraHolidays(days: string[]): void {
  for (const day of days) {
    const date = new Date(`${day}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
      throw new ServiceUnavailableException('Date invalide dans REMINDER_EXTRA_HOLIDAYS');
    }
  }
}
