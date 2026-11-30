import { BadRequestException } from '@nestjs/common';
import { Model } from 'mongoose';
import { LeaveType } from '../src/common/enums/leave-type.enum';
import { LeaveTransactionType } from '../src/common/enums/leave-transaction-type.enum';
import { LeaveBalanceDocument } from '../src/leaves/entities/leave-balance.schema';
import { LeaveRequestDocument } from '../src/leaves/entities/leave-request.schema';
import { LeaveTransactionDocument } from '../src/leaves/entities/leave-transaction.schema';
import { LeavesService } from '../src/leaves/leaves.service';
import { createFakeLeavesModels } from './helpers/fake-leave-models';

it('ajuste les conversions de férié et contrôle le solde avant toute modification', async () => {
  const fake = createFakeLeavesModels();
  const service = new LeavesService(
    { findOne: fake.findBalance, create: fake.createBalance } as unknown as Model<LeaveBalanceDocument>,
    { create: fake.createRequest, findOne: fake.findOneRequest, findByIdAndUpdate: fake.updateRequest } as unknown as Model<LeaveRequestDocument>,
    { create: fake.createTransaction } as unknown as Model<LeaveTransactionDocument>,
  );
  const userId = 'user-conversion';
  await service.initialize(userId, 2);
  const input = { leaveType: LeaveType.PAID, reason: 'Test', startDate: '2026-01-12', endDate: '2026-01-12' };
  const created = await service.create(userId, input);
  const id = String(created._id);
  await service.update(userId, id, { ...input, leaveType: LeaveType.HOLIDAY });
  expect(fake.balanceDoc(userId)).toMatchObject({ consumedDays: 0, availableDays: 2 });
  await expect(service.update(userId, id, { ...input, leaveType: LeaveType.UNPAID, endDate: '2026-01-14' })).rejects.toThrow(BadRequestException);
  expect(fake.requests[0].leaveType).toBe(LeaveType.HOLIDAY);
  expect(fake.balanceDoc(userId)).toMatchObject({ consumedDays: 0, availableDays: 2 });
  await service.update(userId, id, { ...input, leaveType: LeaveType.UNPAID, endDate: '2026-01-13' });
  expect(fake.balanceDoc(userId)).toMatchObject({ consumedDays: 2, availableDays: 0 });
  await service.remove(userId, id);
  expect(fake.balanceDoc(userId)).toMatchObject({ consumedDays: 0, availableDays: 2 });
  expect(fake.transactions.filter(t => t.type === LeaveTransactionType.LEAVE_RELEASED).map(t => t.amount)).toEqual([1, 2]);
  expect(fake.transactions.filter(t => t.type === LeaveTransactionType.LEAVE_TAKEN).map(t => t.amount)).toEqual([-1, -2]);
});
