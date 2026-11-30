import { LeaveStatus } from '../src/common/enums/leave-status.enum';
import { LeaveType } from '../src/common/enums/leave-type.enum';
import { calculateMonthlyAbsences, countPointedDays } from '../src/common/utils/monthly-worked-days';

const request = (overrides: Partial<Parameters<typeof calculateMonthlyAbsences>[0][number]> = {}) => ({
  startDate: '2026-11-10',
  endDate: '2026-11-10',
  leaveType: LeaveType.PAID,
  status: LeaveStatus.APPROVED,
  validated: true,
  durationType: 'FULL_DAY',
  ...overrides,
});

describe('calcul des jours travaillés', () => {
  it('ne compte que les jours pointés COMPLETED en semaine et dans la période', () => {
    const pointed = countPointedDays(
      [
        { date: '2026-11-10', status: 'COMPLETED' },
        { date: '2026-11-12', status: 'PENDING' },
        { date: '2026-11-14', status: 'COMPLETED' }, // samedi
        { date: '2026-11-30', status: 'COMPLETED' }, // après la date limite
      ],
      2026,
      11,
      '2026-11-15',
    );

    expect(pointed).toBe(1);
  });

  it('soustrait les congés approuvés et les jours fériés déclarés', () => {
    const absences = calculateMonthlyAbsences(
      [
        request(),
        request({ leaveType: LeaveType.HOLIDAY, startDate: '2026-11-11', endDate: '2026-11-11' }),
        request({ startDate: '2026-11-12', endDate: '2026-11-12', startDurationType: 'HALF_DAY_MORNING' }),
        request({ startDate: '2026-11-14', endDate: '2026-11-14' }), // week-end ignoré
        request({ startDate: '2026-12-01', endDate: '2026-12-01' }), // hors période
        request({ status: LeaveStatus.PENDING, startDate: '2026-11-13', endDate: '2026-11-13' }),
      ],
      2026,
      11,
      '2026-11-30',
    );

    expect(absences.leaveDays).toBe(1.5);
    expect(absences.holidayDays).toBe(1);
    expect(absences.totalDays).toBe(2.5);
    expect(absences.leaveDetails).toEqual([
      { date: '2026-11-10', duration: 1, period: 'full' },
      { date: '2026-11-12', duration: 0.5, period: 'morning' },
    ]);
    expect(absences.holidayDetails).toEqual([
      { date: '2026-11-11', duration: 1, period: 'full' },
    ]);
  });

  it('ignore les congés postérieurs à la date limite du mois courant', () => {
    const absences = calculateMonthlyAbsences(
      [request({ startDate: '2026-11-20', endDate: '2026-11-20' })],
      2026,
      11,
      '2026-11-15',
    );

    expect(absences.totalDays).toBe(0);
  });
});
