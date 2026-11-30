import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { LeaveDurationType } from '../common/enums/leave-duration-type.enum';
import { LeaveStatus } from '../common/enums/leave-status.enum';
import { LeaveTransactionType } from '../common/enums/leave-transaction-type.enum';
import { LeaveType } from '../common/enums/leave-type.enum';
import {
  DEFAULT_LEAVE_INITIAL_BALANCE,
  LEAVE_MONTHLY_ACCRUAL,
} from '../config/constants';
import { CreateLeaveRequestDto } from './dto/create-leave-request.dto';
import { UpdateLeaveRequestDto } from './dto/update-leave-request.dto';
import {
  LeaveBalanceHistoryDto,
  LeaveMonthBalanceDto,
} from './dto/leave-response.dto';
import {
  LeaveBalance,
  LeaveBalanceDocument,
} from './entities/leave-balance.schema';
import {
  LeaveRequest,
  LeaveRequestDocument,
} from './entities/leave-request.schema';
import {
  LeaveTransaction,
  LeaveTransactionDocument,
} from './entities/leave-transaction.schema';

const round2 = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

@Injectable()
export class LeavesService {
  constructor(
    @InjectModel(LeaveBalance.name)
    private readonly balanceModel: Model<LeaveBalanceDocument>,
    @InjectModel(LeaveRequest.name)
    private readonly requestModel: Model<LeaveRequestDocument>,
    @InjectModel(LeaveTransaction.name)
    private readonly transactionModel: Model<LeaveTransactionDocument>,
  ) {}

  async create(userId: string, dto: CreateLeaveRequestDto): Promise<LeaveRequestDocument> {
    this.assertValidRequest(dto);
    const startDurationType = dto.startDurationType ?? LeaveDurationType.FULL_DAY;
    const endDurationType = dto.endDurationType ?? LeaveDurationType.FULL_DAY;
    const durationDays = this.computeDurationDays(dto.startDate, dto.endDate, startDurationType, endDurationType);

    const isHoliday = dto.leaveType === LeaveType.HOLIDAY;

    if (!isHoliday) {
      const balance = await this.ensureBalance(userId);
      if (balance.availableDays < durationDays - 1e-9) {
        throw new BadRequestException('Solde de congés insuffisant');
      }
    }

    const request = await this.requestModel.create({
      userId,
      leaveType: dto.leaveType,
      reason: dto.reason,
      startDate: dto.startDate,
      endDate: dto.endDate,
      durationType: startDurationType,
      startDurationType,
      endDurationType,
      durationDays,
      status: LeaveStatus.APPROVED,
    });

    if (!isHoliday) {
      const balance = await this.ensureBalance(userId);
      balance.consumedDays = round2(balance.consumedDays + durationDays);
      balance.availableDays = this.recomputeAvailable(balance);
      await balance.save();

      await this.transactionModel.create({
        userId,
        type: LeaveTransactionType.LEAVE_TAKEN,
        amount: -durationDays,
        reason: dto.reason,
        referenceId: String(request._id),
        date: this.today(),
      });
    } else {
      // For holidays, just record a transaction for history tracking without affecting balance
      await this.transactionModel.create({
        userId,
        type: LeaveTransactionType.LEAVE_TAKEN,
        amount: 0,
        reason: `[Férié] ${dto.reason}`,
        referenceId: String(request._id),
        date: this.today(),
      });
    }

    return request;
  }

  async update(userId: string, id: string, dto: UpdateLeaveRequestDto): Promise<LeaveRequestDocument> {
    const request = await this.findById(id);

    if (String(request.userId) !== userId) {
      throw new NotFoundException('Demande de congé introuvable');
    }

    if (request.validated === true) {
      throw new ConflictException('Impossible de modifier une demande validée');
    }

    if (request.status === LeaveStatus.CANCELLED) {
      throw new ConflictException('Impossible de modifier une demande annulée');
    }

    const wasHoliday = request.leaveType === LeaveType.HOLIDAY;
    const isHoliday = dto.leaveType === LeaveType.HOLIDAY;

    const startDurationType = dto.startDurationType ?? LeaveDurationType.FULL_DAY;
    const endDurationType = dto.endDurationType ?? LeaveDurationType.FULL_DAY;
    const newDurationDays = this.computeDurationDays(dto.startDate, dto.endDate, startDurationType, endDurationType);
    const delta = round2((isHoliday ? 0 : newDurationDays) - (wasHoliday ? 0 : request.durationDays));

    if (delta > 0) {
      const balance = await this.ensureBalance(userId);
      if (balance.availableDays < delta - 1e-9) {
        throw new BadRequestException('Solde de congés insuffisant');
      }
    }

    const updated = await this.requestModel.findByIdAndUpdate(
      String(request._id),
      {
        leaveType: dto.leaveType,
        reason: dto.reason,
        startDate: dto.startDate,
        endDate: dto.endDate,
        durationType: startDurationType,
        startDurationType,
        endDurationType,
        durationDays: newDurationDays,
      },
      { new: true },
    );

    if (!updated) {
      throw new NotFoundException('Demande de congé introuvable');
    }

    if (delta !== 0) {
      const balance = await this.ensureBalance(userId);
      balance.consumedDays = round2(balance.consumedDays + delta);
      balance.availableDays = this.recomputeAvailable(balance);
      await balance.save();

      await this.transactionModel.create({
        userId,
        type: delta < 0 ? LeaveTransactionType.LEAVE_RELEASED : LeaveTransactionType.LEAVE_TAKEN,
        amount: -delta,
        reason: dto.reason ?? request.reason,
        referenceId: String(request._id),
        date: this.today(),
      });
    } else if (isHoliday) {
      // For holidays, just record a transaction for history tracking
      await this.transactionModel.create({
        userId,
        type: LeaveTransactionType.LEAVE_TAKEN,
        amount: 0,
        reason: `[Férié] ${dto.reason ?? request.reason}`,
        referenceId: String(request._id),
        date: this.today(),
      });
    }

    return updated;
  }

  async findAll(userId: string): Promise<LeaveRequestDocument[]> {
    return await this.requestModel.find({ userId }).sort({ createdAt: -1 });
  }

  async findOne(userId: string, id: string): Promise<LeaveRequestDocument> {
    const request = await this.findById(id);

    if (String(request.userId) !== userId) {
      throw new NotFoundException('Demande de congé introuvable');
    }

    return request;
  }

  async remove(userId: string, id: string): Promise<void> {
    const request = await this.findById(id);

    if (String(request.userId) !== userId) {
      throw new NotFoundException('Demande de congé introuvable');
    }

    if (request.status === LeaveStatus.CANCELLED) {
      throw new ConflictException('Demande déjà annulée');
    }

    const isHoliday = request.leaveType === LeaveType.HOLIDAY;

    if (request.status === LeaveStatus.APPROVED && !isHoliday) {
      const balance = await this.ensureBalance(userId);
      balance.consumedDays = round2(balance.consumedDays - request.durationDays);
      balance.availableDays = this.recomputeAvailable(balance);
      await balance.save();

      await this.transactionModel.create({
        userId,
        type: LeaveTransactionType.LEAVE_RELEASED,
        amount: request.durationDays,
        reason: 'Annulation de la demande',
        referenceId: String(request._id),
        date: this.today(),
      });
    } else if (isHoliday) {
      // For holidays, just record a transaction for history tracking
      await this.transactionModel.create({
        userId,
        type: LeaveTransactionType.LEAVE_TAKEN,
        amount: 0,
        reason: `[Férié] Annulation: ${request.reason}`,
        referenceId: String(request._id),
        date: this.today(),
      });
    }

    await this.requestModel.findByIdAndUpdate(String(request._id), {
      status: LeaveStatus.CANCELLED,
    });
  }

  async validate(userId: string, id: string): Promise<LeaveRequestDocument> {
    const request = await this.findById(id);

    if (String(request.userId) !== userId) {
      throw new NotFoundException('Demande de congé introuvable');
    }

    if (request.validated === true) {
      throw new ConflictException('Demande déjà validée');
    }

    if (request.status === LeaveStatus.CANCELLED) {
      throw new ConflictException('Impossible de valider une demande annulée');
    }

    request.validated = true;
    request.validatedAt = new Date();
    await request.save();

    await this.transactionModel.create({
      userId,
      type: LeaveTransactionType.DECISION,
      amount: 0,
      reason: 'Demande validée définitivement',
      referenceId: String(request._id),
      date: this.today(),
    });

    return request;
  }

  async balance(userId: string): Promise<LeaveBalanceDocument> {
    return await this.ensureBalance(userId);
  }

  async balanceHistory(userId: string): Promise<LeaveBalanceHistoryDto> {
    const balance = await this.ensureBalance(userId);
    const requests = await this.findAll(userId);
    const currentMonth = this.currentMonth();

    // L'historique est calé sur les champs affichés dans « Mon solde ».
    const accrualCount = Math.max(
      0,
      Math.round(balance.accruedDays / LEAVE_MONTHLY_ACCRUAL),
    );
    const firstAccrualMonth =
      accrualCount > 0
        ? this.shiftMonth(balance.lastAccrualMonth, -(accrualCount - 1))
        : '';

    let startMonth = currentMonth;
    const initialMonth = firstAccrualMonth
      ? this.shiftMonth(firstAccrualMonth, -1)
      : '';
    if (initialMonth && initialMonth < startMonth) {
      startMonth = initialMonth;
    }
    for (const request of requests) {
      const month = String(request.startDate).slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(month) && month < startMonth) {
        startMonth = month;
      }
    }

    const byMonth = new Map<string, LeaveMonthBalanceDto>();
    const rawTaken = new Map<string, number>();
    const monthRow = (month: string): LeaveMonthBalanceDto => {
      const existing = byMonth.get(month);
      if (existing) {
        return existing;
      }
      const created: LeaveMonthBalanceDto = {
        month,
        openingBalance: 0,
        accruedDays: 0,
        takenDays: 0,
        releasedDays: 0,
        adjustments: 0,
        leaveDays: 0,
        holidayDays: 0,
        requestCount: 0,
        closingBalance: 0,
      };
      byMonth.set(month, created);
      return created;
    };

    for (const request of requests) {
      if (
        request.status === LeaveStatus.CANCELLED ||
        request.status === LeaveStatus.REJECTED
      ) {
        continue;
      }
      const start = String(request.startDate).slice(0, 7);
      const end = String(request.endDate).slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(start) || !/^\d{4}-\d{2}$/.test(end)) {
        continue;
      }

      const isHoliday = request.leaveType === LeaveType.HOLIDAY;
      let month = start;
      while (month <= end) {
        const days = this.daysForMonth(request, month);
        if (days > 0) {
          const row = monthRow(month);
          row.leaveDays = round2(row.leaveDays + days);
          if (isHoliday) {
            row.holidayDays = round2(row.holidayDays + days);
          } else {
            rawTaken.set(month, round2((rawTaken.get(month) ?? 0) + days));
          }
          row.requestCount += 1;
        }
        month = this.nextMonth(month);
      }
    }

    const months: LeaveMonthBalanceDto[] = [];
    let cursor = startMonth;
    while (cursor <= currentMonth) {
      months.push(monthRow(cursor));
      cursor = this.nextMonth(cursor);
    }

    if (months.length > 0) {
      months[0].adjustments = round2(balance.initialBalance);
    }

    let remainingAccrual = round2(Math.max(0, balance.accruedDays));
    for (const row of months) {
      if (
        !firstAccrualMonth ||
        row.month < firstAccrualMonth ||
        row.month > balance.lastAccrualMonth ||
        remainingAccrual <= 0
      ) {
        continue;
      }
      const amount = round2(Math.min(LEAVE_MONTHLY_ACCRUAL, remainingAccrual));
      row.accruedDays = amount;
      remainingAccrual = round2(remainingAccrual - amount);
    }

    const consumed = round2(Math.max(0, balance.consumedDays));
    const totalRaw = [...rawTaken.values()].reduce(
      (sum, value) => round2(sum + value),
      0,
    );
    const lastTakenIndex = months.reduce(
      (last, row, index) => ((rawTaken.get(row.month) ?? 0) > 0 ? index : last),
      -1,
    );
    let allocated = 0;
    for (let index = 0; index < months.length; index++) {
      const row = months[index];
      if (totalRaw > 0) {
        row.takenDays =
          index === lastTakenIndex
            ? round2(Math.max(0, consumed - allocated))
            : round2((consumed * (rawTaken.get(row.month) ?? 0)) / totalRaw);
      } else if (consumed > 0 && index === months.length - 1) {
        row.takenDays = consumed;
      }
      allocated = round2(allocated + row.takenDays);
    }

    let runningBalance = 0;
    for (const row of months) {
      row.openingBalance = runningBalance;
      row.closingBalance = round2(
        runningBalance +
          row.adjustments +
          row.accruedDays -
          row.takenDays +
          row.releasedDays,
      );
      runningBalance = row.closingBalance;
    }

    // Le dernier mois doit toujours correspondre à « Jours disponibles ».
    const last = months[months.length - 1];
    if (last) {
      const delta = round2(balance.availableDays - last.closingBalance);
      if (Math.abs(delta) >= 0.005) {
        last.adjustments = round2(last.adjustments + delta);
        last.closingBalance = round2(last.closingBalance + delta);
      }
    }

    return {
      currentMonth,
      initialBalance: round2(balance.initialBalance),
      accruedDays: round2(balance.accruedDays),
      consumedDays: round2(balance.consumedDays),
      availableDays: round2(balance.availableDays),
      months,
    };
  }

  async initialize(userId: string, initialDays: number): Promise<LeaveBalanceDocument> {
    const existing = await this.balanceModel.findOne({ userId });
    if (existing) {
      const previousInitial = existing.initialBalance;
      const delta = initialDays - previousInitial;
      existing.initialBalance = initialDays;
      existing.availableDays = this.recomputeAvailable(existing);
      await existing.save();

      await this.transactionModel.create({
        userId,
        type: LeaveTransactionType.INIT,
        amount: delta,
        reason: `Ajustement solde initial (${previousInitial} → ${initialDays})`,
        date: this.today(),
      });

      return existing;
    }

    const balance = await this.balanceModel.create({
      userId,
      initialBalance: initialDays,
      accruedDays: 0,
      consumedDays: 0,
      pendingDays: 0,
      availableDays: initialDays,
      lastAccrualMonth: this.currentMonth(),
    });

    await this.transactionModel.create({
      userId,
      type: LeaveTransactionType.INIT,
      amount: initialDays,
      reason: 'Solde initial',
      date: this.today(),
    });

    return balance;
  }

  private async ensureBalance(userId: string): Promise<LeaveBalanceDocument> {
    let balance = await this.balanceModel.findOne({ userId });

    if (!balance) {
      balance = await this.balanceModel.create({
        userId,
        initialBalance: DEFAULT_LEAVE_INITIAL_BALANCE,
        accruedDays: 0,
        consumedDays: 0,
        pendingDays: 0,
        availableDays: DEFAULT_LEAVE_INITIAL_BALANCE,
        lastAccrualMonth: this.currentMonth(),
      });

      await this.transactionModel.create({
        userId,
        type: LeaveTransactionType.INIT,
        amount: DEFAULT_LEAVE_INITIAL_BALANCE,
        reason: 'Solde initial',
        date: this.today(),
      });
    }

    await this.accrueUpTo(balance);
    return balance;
  }

  private async accrueUpTo(balance: LeaveBalanceDocument): Promise<void> {
    let month = this.nextMonth(balance.lastAccrualMonth);
    const current = this.currentMonth();
    let changed = false;

    while (month <= current) {
      balance.accruedDays = round2(balance.accruedDays + LEAVE_MONTHLY_ACCRUAL);
      balance.lastAccrualMonth = month;
      balance.availableDays = this.recomputeAvailable(balance);
      await this.transactionModel.create({
        userId: String(balance.userId),
        type: LeaveTransactionType.ACCRUAL,
        amount: LEAVE_MONTHLY_ACCRUAL,
        reason: `Acquisition ${month}`,
        date: `${month}-01`,
      });
      changed = true;
      month = this.nextMonth(month);
    }

    if (changed) {
      await balance.save();
    }
  }

  private recomputeAvailable(balance: LeaveBalanceDocument): number {
    return round2(
      balance.initialBalance +
        balance.accruedDays -
        balance.consumedDays -
        balance.pendingDays,
    );
  }

  private assertValidRequest(dto: CreateLeaveRequestDto): void {
    if (dto.endDate < dto.startDate) {
      throw new BadRequestException(
        'La date de fin doit être postérieure ou égale à la date de début',
      );
    }
  }

  private computeDurationDays(
    startDate: string,
    endDate: string,
    startDurationType: LeaveDurationType = LeaveDurationType.FULL_DAY,
    endDurationType: LeaveDurationType = LeaveDurationType.FULL_DAY,
  ): number {
    // Si startDate = endDate, on ne compte qu'une seule demi-journée ou journée complète
    if (startDate === endDate) {
      // Si l'une des deux est une demi-journée, c'est 0.5 jour
      if (
        startDurationType === LeaveDurationType.HALF_DAY_MORNING ||
        startDurationType === LeaveDurationType.HALF_DAY_AFTERNOON ||
        endDurationType === LeaveDurationType.HALF_DAY_MORNING ||
        endDurationType === LeaveDurationType.HALF_DAY_AFTERNOON
      ) {
        return 0.5;
      }
      // Sinon c'est une journée complète
      return 1;
    }

    // Période multi-jours
    let total = 0;

    // Jour de début (vérifier si c'est un week-end)
    const startDay = this.getDayOfWeek(startDate);
    if (startDay === 0 || startDay === 6) {
      // Week-end, pas de congé compté pour le début
      // Mais on compte les jours intermédiaires normalement
    } else if (
      startDurationType === LeaveDurationType.HALF_DAY_MORNING ||
      startDurationType === LeaveDurationType.HALF_DAY_AFTERNOON
    ) {
      total += 0.5;
    } else {
      total += 1;
    }

    // Jour de fin (vérifier si c'est un week-end)
    const endDay = this.getDayOfWeek(endDate);
    if (endDay === 0 || endDay === 6) {
      // Week-end, pas de congé compté pour la fin
    } else if (
      endDurationType === LeaveDurationType.HALF_DAY_MORNING ||
      endDurationType === LeaveDurationType.HALF_DAY_AFTERNOON
    ) {
      total += 0.5;
    } else {
      total += 1;
    }

    // Jours intermédiaires (exclusifs)
    if (this.isDateAfter(startDate, endDate)) {
      // startDate < endDate, on compte les jours entre exclusifs
      total += this.countBusinessDaysExclusive(startDate, endDate);
    }

    if (total === 0) {
      throw new BadRequestException('Aucun jour ouvré dans cette période');
    }

    return total;
  }

  private isDateAfter(date1: string, date2: string): boolean {
    const d1 = new Date(date1);
    const d2 = new Date(date2);
    return d1 < d2;
  }

  private getDayOfWeek(dateStr: string): number {
    const date = new Date(`${dateStr}T00:00:00.000Z`);
    return date.getUTCDay();
  }

  private countBusinessDaysExclusive(start: string, end: string): number {
    // Compte les jours ouvrés entre start (exclusif) et end (exclusif)
    let count = 0;
    const current = new Date(`${start}T00:00:00.000Z`);
    current.setUTCDate(current.getUTCDate() + 1); // Commencer au jour après start
    const last = new Date(`${end}T00:00:00.000Z`);
    last.setUTCDate(last.getUTCDate() - 1); // Finir au jour avant end

    while (current <= last) {
      const day = current.getUTCDay();
      if (day !== 0 && day !== 6) {
        count++;
      }
      current.setUTCDate(current.getUTCDate() + 1);
    }

    return count;
  }

  private countBusinessDays(start: string, end: string): number {
    let count = 0;
    const current = new Date(`${start}T00:00:00.000Z`);
    const last = new Date(`${end}T00:00:00.000Z`);

    while (current <= last) {
      const day = current.getUTCDay();
      if (day !== 0 && day !== 6) {
        count++;
      }
      current.setUTCDate(current.getUTCDate() + 1);
    }

    if (count === 0) {
      throw new BadRequestException('Aucun jour ouvré dans cette période');
    }

    return count;
  }

  private async findById(id: string): Promise<LeaveRequestDocument> {
    if (!isValidObjectId(id)) {
      throw new NotFoundException('Demande de congé introuvable');
    }

    const request = await this.requestModel.findOne({ _id: id });
    if (!request) {
      throw new NotFoundException('Demande de congé introuvable');
    }

    return request;
  }

  private daysForMonth(request: LeaveRequestDocument, month: string): number {
    const periodStart = String(request.startDate).slice(0, 10);
    const periodEnd = String(request.endDate).slice(0, 10);
    const monthStart = `${month}-01`;
    const monthEnd = `${month}-${String(this.lastDayOfMonth(month)).padStart(2, '0')}`;
    const from = periodStart > monthStart ? periodStart : monthStart;
    const to = periodEnd < monthEnd ? periodEnd : monthEnd;

    if (from > to) {
      return 0;
    }

    const startHalf = this.isHalfDay(request.startDurationType ?? request.durationType);
    const endHalf = this.isHalfDay(request.endDurationType);

    if (periodStart === periodEnd) {
      if (startHalf || endHalf) {
        return 0.5;
      }
      return this.getDayOfWeek(periodStart) === 0 || this.getDayOfWeek(periodStart) === 6 ? 0 : 1;
    }

    let days = this.countBusinessDaysInclusive(from, to);
    if (from === periodStart && startHalf && this.getDayOfWeek(from) !== 0 && this.getDayOfWeek(from) !== 6) {
      days = round2(days - 0.5);
    }
    if (to === periodEnd && endHalf && this.getDayOfWeek(to) !== 0 && this.getDayOfWeek(to) !== 6) {
      days = round2(days - 0.5);
    }
    return Math.max(0, round2(days));
  }

  private countBusinessDaysInclusive(start: string, end: string): number {
    let count = 0;
    const current = new Date(`${start}T00:00:00.000Z`);
    const last = new Date(`${end}T00:00:00.000Z`);
    while (current <= last) {
      const day = current.getUTCDay();
      if (day !== 0 && day !== 6) {
        count++;
      }
      current.setUTCDate(current.getUTCDate() + 1);
    }
    return count;
  }

  private lastDayOfMonth(month: string): number {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  }

  private isHalfDay(duration?: LeaveDurationType): boolean {
    return (
      duration === LeaveDurationType.HALF_DAY_MORNING ||
      duration === LeaveDurationType.HALF_DAY_AFTERNOON
    );
  }

  private currentMonth(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  private nextMonth(month: string): string {
    return this.shiftMonth(month, 1);
  }

  private shiftMonth(month: string, offset: number): string {
    const [year, monthNumber] = month.split('-').map(Number);
    const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  private today(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}
