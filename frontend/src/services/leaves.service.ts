import { api } from './api';
import type {
  CreateLeaveInput,
  LeaveBalance,
  LeaveBalanceHistory,
  LeaveRequest,
  InitializeBalanceInput,
  UpdateLeaveInput,
} from '../types/leave';

export const leavesService = {
  list(): Promise<LeaveRequest[]> {
    return api<LeaveRequest[]>('/leaves');
  },

  history(): Promise<LeaveRequest[]> {
    return api<LeaveRequest[]>('/leaves/history');
  },

  balance(): Promise<LeaveBalance> {
    return api<LeaveBalance>('/leaves/balance');
  },

  balanceHistory(): Promise<LeaveBalanceHistory> {
    return api<LeaveBalanceHistory>('/leaves/balance/history');
  },

  create(input: CreateLeaveInput): Promise<LeaveRequest> {
    return api<LeaveRequest>('/leaves', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  update(id: string, input: UpdateLeaveInput): Promise<LeaveRequest> {
    return api<LeaveRequest>(`/leaves/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  validate(id: string): Promise<LeaveRequest> {
    return api<LeaveRequest>(`/leaves/${id}/validate`, {
      method: 'PATCH',
    });
  },

  remove(id: string): Promise<void> {
    return api<void>(`/leaves/${id}`, { method: 'DELETE' });
  },

  initialize(input: InitializeBalanceInput): Promise<LeaveBalance> {
    return api<LeaveBalance>('/leaves/balance/init', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
};