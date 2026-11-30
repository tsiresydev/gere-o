import { LeaveStatus } from '../src/common/enums/leave-status.enum';
import { LeaveType } from '../src/common/enums/leave-type.enum';
import { calculateMonthlyWorkedDays } from '../src/common/utils/monthly-worked-days';

const request = (overrides: Partial<Parameters<typeof calculateMonthlyWorkedDays>[0][number]> = {}) => ({
  startDate: '2026-11-10',
  endDate: '2026-11-10',
  leaveType: LeaveType.PAID,
  status: LeaveStatus.APPROVED,
  validated: true,
  durationType: 'FULL_DAY',
  ...overrides,
});

describe('calculateMonthlyWorkedDays', () => {
  it('soustrait les jours fériés déclarés et les congés approuvés des jours ouvrés', () => {
    const result = calculateMonthlyWorkedDays(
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

    expect(result.businessDays).toBe(21);
    expect(result.holidayDays).toBe(1);
    expect(result.leaveDays).toBe(1.5);
    expect(result.workedDays).toBe(18.5);
    expect(result.leaveDetails).toEqual([
      { date: '2026-11-10', duration: 1, period: 'full' },
      { date: '2026-11-12', duration: 0.5, period: 'morning' },
    ]);
    expect(result.holidayDetails).toEqual([
      { date: '2026-11-11', duration: 1, period: 'full' },
    ]);
  });

  it('arrête le mois courant à la date fournie', () => {
    const result = calculateMonthlyWorkedDays([], 2026, 11, '2026-11-15');

    expect(result.businessDays).toBe(10);
    expect(result.workedDays).toBe(10);
  });
});
