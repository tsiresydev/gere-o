export const API_BASE = (process.env.EXPO_PUBLIC_API_URL || 'https://gere-o-backend.onrender.com/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, token?: string | null, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
  } catch {
    throw new Error('Connexion au serveur impossible. Vérifiez votre connexion et réessayez.');
  }
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.message;
    throw new ApiError(response.status, Array.isArray(message) ? message.join(' · ') : typeof message === 'string' ? message : `Erreur serveur (${response.status})`);
  }
  return body as T;
}

export type User = { id: string; firstName: string; lastName: string; email: string; role: string };
export type BirthdayMonth = { year: number; month: number; monthLabel: string; items: { id: string; name: string; day: number; isToday: boolean }[] };
export type Dashboard = { today: { workedMinutes: number; expectedMinutes: number; recorded: boolean }; week: { workedMinutes: number; expectedMinutes: number; balanceMinutes: number; recordedDays: number }; leaves: { availableDays: number; pendingDays: number }; trends: { daily: { date: string; workedMinutes: number }[] } };
export type WorkDay = { id: string; date: string; entryTime?: string; breakStart?: string; breakEnd?: string; exitTime?: string; workedMinutes: number; status?: 'INCOMPLETE' | 'COMPLETED' };
export type Leave = { id: string; leaveType: string; reason: string; startDate: string; endDate: string; durationDays: number; status: string; validated: boolean; durationType?: string; startDurationType?: string; endDurationType?: string };
export type LeaveMonthBalance = { month: string; openingBalance: number; accruedDays: number; takenDays: number; releasedDays: number; adjustments: number; leaveDays: number; holidayDays: number; requestCount: number; closingBalance: number };
export type LeaveBalanceHistory = { currentMonth: string; initialBalance: number; accruedDays: number; consumedDays: number; availableDays: number; months: LeaveMonthBalance[] };
