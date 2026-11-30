import { Model } from 'mongoose';
import { LeaveStatus } from '../src/common/enums/leave-status.enum';
import { LeaveTransactionType } from '../src/common/enums/leave-transaction-type.enum';
import { LeaveType } from '../src/common/enums/leave-type.enum';
import { LEAVE_MONTHLY_ACCRUAL } from '../src/config/constants';
import { LeaveBalanceDocument } from '../src/leaves/entities/leave-balance.schema';
import { LeaveRequestDocument } from '../src/leaves/entities/leave-request.schema';
import { LeaveTransactionDocument } from '../src/leaves/entities/leave-transaction.schema';
import { LeavesService } from '../src/leaves/leaves.service';
import { createFakeLeavesModels } from './helpers/fake-leave-models';

const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const previousMonth = (month: string) => {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, number - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};

const firstMonday = (month: string) => {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, number - 1, 1));
  while (date.getUTCDay() !== 1) {
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return date.toISOString().slice(0, 10);
};

it('restitue le solde et les congés mois par mois', async () => {
  const fake = createFakeLeavesModels();
  const service = new LeavesService(
    { findOne: fake.findBalance, create: fake.createBalance } as unknown as Model<LeaveBalanceDocument>,
    {
      create: fake.createRequest,
      find: fake.findRequests,
    } as unknown as Model<LeaveRequestDocument>,
    {
      create: fake.createTransaction,
      find: fake.findTransactions,
    } as unknown as Model<LeaveTransactionDocument>,
  );

  const userId = 'user-history';
  const month = currentMonth();
  const before = previousMonth(month);
  const day = firstMonday(month);

  await fake.createBalance({
    userId,
    initialBalance: 2,
    accruedDays: 0,
    consumedDays: 1,
    pendingDays: 0,
    availableDays: 3.08,
    lastAccrualMonth: before,
  });
  await fake.createTransaction({
    userId,
    type: LeaveTransactionType.INIT,
    amount: 2,
    date: `${before}-01`,
  });
  await fake.createRequest({
    userId,
    leaveType: LeaveType.PAID,
    reason: 'Vacances',
    startDate: day,
    endDate: day,
    durationType: 'FULL_DAY',
    durationDays: 1,
    status: LeaveStatus.APPROVED,
    startDurationType: 'FULL_DAY',
    endDurationType: 'FULL_DAY',
  });
  const history = await service.balanceHistory(userId);
  const previous = history.months.find((item) => item.month === before);
  const last = history.months[history.months.length - 1];

  expect(history.currentMonth).toBe(month);
  expect(history).toMatchObject({ initialBalance: 2, consumedDays: 1, availableDays: 3.08 });
  expect(previous).toMatchObject({
    openingBalance: 2,
    closingBalance: 2,
    takenDays: 0,
    accruedDays: 0,
  });
  expect(last.month).toBe(month);
  expect(last.accruedDays).toBeCloseTo(LEAVE_MONTHLY_ACCRUAL);
  expect(last.takenDays).toBe(1);
  expect(last.leaveDays).toBe(1);
  expect(last.requestCount).toBe(1);
  expect(last.closingBalance).toBeCloseTo(2 + LEAVE_MONTHLY_ACCRUAL - 1);
  expect(last.closingBalance).toBeCloseTo(fake.balanceDoc(userId)!.availableDays);
  expect(history.months[0].openingBalance).toBe(history.initialBalance);
  expect(history.months[0].closingBalance).toBe(history.initialBalance);
  expect(history.months.map((item) => item.month)).toEqual(
    [...history.months.map((item) => item.month)].sort(),
  );
});
