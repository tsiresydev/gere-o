import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ContributionMemberStatus } from '../common/enums/contribution-member-status.enum';
import { NotificationEvent } from '../common/enums/notification-event.enum';
import { NotificationStatus } from '../common/enums/notification-status.enum';
import {
  firstWorkingDay,
  madagascarDate,
  nextWorkingDay,
  previousWorkingDay,
  validateExtraHolidays,
} from '../common/utils/madagascar-calendar';
import { FRENCH_MONTHS } from '../config/constants';
import {
  ContributionMember,
  ContributionMemberDocument,
} from '../contributions/entities/contribution-member.schema';
import {
  NotificationLog,
  NotificationLogDocument,
} from '../contributions/entities/notification-log.schema';
import { NotificationsService } from '../contributions/notifications.service';

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const DAY_MS = 86_400_000;

export interface BirthdayRunResult {
  monthly: { eligible: number; sent: number };
  weekly: { eligible: number; sent: number };
  jourJ: { eligible: number; sent: number };
  skipped: string | null;
}

/**
 * Date d'anniversaire dans une année donnée.
 * Un 29 février est célébré le 28 février les années non bissextiles.
 */
export function birthdayDateInYear(year: number, month: number, day: number): Date {
  if (month === 2 && day === 29) {
    const probe = new Date(Date.UTC(year, 1, 29));
    return probe.getUTCMonth() === 1 ? probe : new Date(Date.UTC(year, 1, 28));
  }
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Date d'envoi du rappel « une semaine avant » : anniversaire − 7 jours,
 * reportée au premier jour ouvrable suivant si elle tombe un week-end ou un jour férié.
 * Si ce report dépasserait l'anniversaire, on recule au dernier jour ouvrable avant lui.
 */
export function weeklyReminderDate(
  year: number,
  month: number,
  day: number,
  extraHolidays: string[] = [],
): { birthday: Date; reminder: Date } {
  const birthday = birthdayDateInYear(year, month, day);
  let reminder = nextWorkingDay(new Date(birthday.getTime() - 7 * DAY_MS), extraHolidays);
  if (reminder.getTime() > birthday.getTime()) {
    reminder = previousWorkingDay(birthday, extraHolidays);
  }
  return { birthday, reminder };
}

type MemberWithBirthday = ContributionMemberDocument & { birthDay: number; birthMonth: number };

@Injectable()
export class BirthdayReminderService {
  constructor(
    @InjectModel(ContributionMember.name)
    private readonly members: Model<ContributionMemberDocument>,
    @InjectModel(NotificationLog.name)
    private readonly logs: Model<NotificationLogDocument>,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Envoie les rappels d'anniversaire de la caisse :
   * - mensuel : le premier jour ouvrable du mois à partir de 10 h (Madagascar), récapitulatif du mois ;
   * - hebdomadaire : le jour ouvrable correspondant à « anniversaire − 7 jours », pour chaque membre ;
   * - jour J : le jour même de l'anniversaire (même week-end ou jour férié), souhaits + rappel du goûter.
   * Destinataires : le ou les membres fêtés en « À », tous les autres membres actifs en copie cachée.
   * Chaque envoi est idempotent (clé unique dans le journal) et relancé en cas d'échec.
   */
  async run(now = new Date(), options: { force?: boolean } = {}): Promise<BirthdayRunResult> {
    const local = madagascarDate(now);
    const year = local.getUTCFullYear();
    const month = local.getUTCMonth() + 1;
    const today = local.toISOString().slice(0, 10);
    const hourOk = local.getUTCHours() >= 10;
    const extra = (this.config.get<string>('reminderExtraHolidays') ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    validateExtraHolidays(extra);

    const result: BirthdayRunResult = {
      monthly: { eligible: 0, sent: 0 },
      weekly: { eligible: 0, sent: 0 },
      jourJ: { eligible: 0, sent: 0 },
      skipped: null,
    };
    let failed = 0;

    const active = await this.members.find({ status: ContributionMemberStatus.ACTIVE }).exec();
    if (!active.length) {
      result.skipped = 'Aucun membre actif';
      return result;
    }
    const recipients = [...new Set(active.map((member) => member.email.trim().toLowerCase()))];
    const birthdayMembers = active.filter(
      (member) => Number.isInteger(member.birthDay) && Number.isInteger(member.birthMonth),
    ) as MemberWithBirthday[];

    await this.logs.collection.createIndex({ idempotencyKey: 1 }, { unique: true, sparse: true });

    // --- Rappel mensuel : premier jour ouvrable du mois, 10 h Madagascar ---
    const monthBirthdays = birthdayMembers
      .filter((member) => member.birthMonth === month)
      .sort((a, b) => a.birthDay - b.birthDay);
    const monthlyDue =
      monthBirthdays.length > 0 &&
      (options.force || (hourOk && local.getUTCDate() === firstWorkingDay(year, month, extra)));
    if (monthlyDue) {
      result.monthly.eligible = monthBirthdays.length;
      const key = `anniversaire-mensuel:${year}-${String(month).padStart(2, '0')}`;
      const subject = `Anniversaires de ${FRENCH_MONTHS[month - 1]} ${year}`;
      const html = this.buildMonthlyHtml(monthBirthdays, year, month);
      // Destinataires principaux : les membres fêtés ce mois-ci ; tous les autres en copie cachée.
      const celebrated = [
        ...new Set(monthBirthdays.map((member) => member.email.trim().toLowerCase())),
      ];
      const outcome = await this.deliver(
        key,
        NotificationEvent.RAPPEL_ANNIVERSAIRE_MENSUEL,
        subject,
        html,
        celebrated,
        recipients.filter((email) => !celebrated.includes(email)),
      );
      if (outcome.sent) result.monthly.sent = 1;
      else if (!outcome.skipped || outcome.skipped === 'Nombre maximum de tentatives atteint') failed += 1;
    }

    // --- Rappel « une semaine avant » : jour ouvrable J-7 ---
    if (hourOk || options.force) {
      for (const member of birthdayMembers) {
        // L'anniversaire de cette année et celui de l'année suivante couvrent le passage d'années.
        for (const birthdayYear of [year, year + 1]) {
          const { birthday, reminder } = weeklyReminderDate(
            birthdayYear,
            member.birthMonth,
            member.birthDay,
            extra,
          );
          if (reminder.toISOString().slice(0, 10) !== today) continue;

          result.weekly.eligible += 1;
          const key = `anniversaire-semaine:${String(member._id)}:${birthdayYear}`;
          const subject = `Anniversaire de ${member.name} — ${this.formatBirthdayLabel(birthday)}`;
          const html = this.buildWeeklyHtml(member, birthday, local);
          // Destinataire principal : le membre fêté ; tous les autres en copie cachée.
          const celebrated = member.email.trim().toLowerCase();
          const outcome = await this.deliver(
            key,
            NotificationEvent.RAPPEL_ANNIVERSAIRE_SEMAINE,
            subject,
            html,
            [celebrated],
            recipients.filter((email) => email !== celebrated),
          );
          if (outcome.sent) result.weekly.sent += 1;
          else if (!outcome.skipped || outcome.skipped === 'Nombre maximum de tentatives atteint') failed += 1;
        }
      }
    }

    // --- Rappel jour J : anniversaire aujourd'hui (envoi le jour même, même week-end ou jour férié) ---
    if (hourOk || options.force) {
      for (const member of birthdayMembers) {
        // Anniversaire de cette année et de l'année suivante : couvre le passage d'années et le 29 février.
        for (const birthdayYear of [year, year + 1]) {
          const birthday = birthdayDateInYear(birthdayYear, member.birthMonth, member.birthDay);
          if (birthday.toISOString().slice(0, 10) !== today) continue;

          result.jourJ.eligible += 1;
          const key = `anniversaire-jour:${String(member._id)}:${birthdayYear}`;
          const subject = `Joyeux anniversaire ${member.name} !`;
          const html = this.buildDayHtml(member);
          // Destinataire principal : le membre fêté ; tous les autres en copie cachée.
          const celebrated = member.email.trim().toLowerCase();
          const outcome = await this.deliver(
            key,
            NotificationEvent.RAPPEL_ANNIVERSAIRE_JOUR,
            subject,
            html,
            [celebrated],
            recipients.filter((email) => email !== celebrated),
          );
          if (outcome.sent) result.jourJ.sent += 1;
          else if (!outcome.skipped || outcome.skipped === 'Nombre maximum de tentatives atteint') failed += 1;
        }
      }
    }

    if (failed > 0) {
      throw new ServiceUnavailableException(
        `${failed} rappel(s) d'anniversaire non envoyé(s) ; consulter le journal des notifications`,
      );
    }
    if (!result.monthly.eligible && !result.weekly.eligible && !result.jourJ.eligible) {
      result.skipped = 'Hors créneau de rappel d’anniversaire';
    }
    return result;
  }

  /** Crée (ou met à jour si non envoyée) la notification puis la distribue. */
  private async deliver(
    key: string,
    eventType: NotificationEvent,
    subject: string,
    html: string,
    to: string[],
    bcc: string[],
  ): Promise<{ sent: boolean; skipped?: string }> {
    // Le ou les membres fêtés en « À », tous les autres en copie cachée : aucune adresse exposée entre participants.
    const recipientValue = { to, cc: [], bcc };

    try {
      await this.logs
        .updateOne(
          { idempotencyKey: key },
          {
            $setOnInsert: {
              idempotencyKey: key,
              eventType,
              referenceId: key,
              recipients: recipientValue,
              subject,
              html,
              status: NotificationStatus.PENDING,
              attempts: 0,
            },
          },
          { upsert: true },
        )
        .exec();
    } catch (error) {
      if (!(typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000)) {
        throw error;
      }
    }
    await this.logs
      .updateOne(
        { idempotencyKey: key, status: { $in: [NotificationStatus.PENDING, NotificationStatus.FAILED] } },
        { $set: { subject, html, recipients: recipientValue } },
      )
      .exec();

    const log = await this.logs.findOne({ idempotencyKey: key }).exec();
    if (!log) throw new Error('Notification de rappel introuvable');
    return this.notifications.dispatch(log._id.toString());
  }

  private buildMonthlyHtml(
    birthdays: MemberWithBirthday[],
    year: number,
    month: number,
  ): string {
    const items = birthdays
      .map(
        (member) =>
          `<li><strong>${member.birthDay} ${FRENCH_MONTHS[month - 1]}</strong> — ${escapeHtml(
            member.name,
          )}</li>`,
      )
      .join('');
    return `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a"><p>Bonjour à toutes et à tous,</p><p>Voici les anniversaires de ${FRENCH_MONTHS[month - 1]} ${year} :</p><ul>${items}</ul><p>Bonne fête à toutes et à tous !</p><p>Cordialement,<br>Équipe de gestion de la caisse commune.</p></div>`;
  }

  private buildWeeklyHtml(member: MemberWithBirthday, birthday: Date, local: Date): string {
    const todayUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    const daysUntil = Math.round((birthday.getTime() - todayUtc) / DAY_MS);
    const phrase =
      daysUntil <= 0
        ? 'aujourd’hui'
        : daysUntil === 7
          ? 'dans une semaine'
          : `dans ${daysUntil} jour${daysUntil > 1 ? 's' : ''}`;
    return `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a"><p>Bonjour à toutes et à tous,</p><p>L’anniversaire de <strong>${escapeHtml(
      member.name,
    )}</strong> aura lieu le <strong>${this.formatBirthdayLabel(birthday)}</strong>, ${phrase}.</p><p>N’hésitez pas à lui souhaiter un joyeux anniversaire !</p><p>Cordialement,<br>Équipe de gestion de la caisse commune.</p></div>`;
  }

  private buildDayHtml(member: MemberWithBirthday): string {
    return `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a"><p>Bonjour à toutes et à tous,</p><p>Aujourd’hui, nous fêtons l’anniversaire de <strong>${escapeHtml(
      member.name,
    )}</strong> — <strong>joyeux anniversaire !</strong> 🎂</p><p>${escapeHtml(
      member.name,
    )}, n’oublie pas le goûter pour célébrer avec toute l’équipe !</p><p>Cordialement,<br>Équipe de gestion de la caisse commune.</p></div>`;
  }

  private formatBirthdayLabel(date: Date): string {
    return `${date.getUTCDate()} ${FRENCH_MONTHS[date.getUTCMonth()].toLowerCase()}`;
  }
}
