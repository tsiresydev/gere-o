import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { calculateMonthlyWorkedDays } from '../common/utils/monthly-worked-days';
import { UsersService } from '../users/users.service';
import { LeaveRequest, LeaveRequestDocument } from '../leaves/entities/leave-request.schema';
import { EmailService } from './email.service';
import { SentReportService } from './sent-report.service';
import {
  EmailReportData,
  EmailReportPreview,
  EmailSendResult,
} from './dto/email-dto';

const MONTH_NAMES: Record<number, string> = {
  1: 'janvier', 2: 'février', 3: 'mars', 4: 'avril', 5: 'mai', 6: 'juin',
  7: 'juillet', 8: 'août', 9: 'septembre', 10: 'octobre', 11: 'novembre', 12: 'décembre',
};

const EMAIL_TEMPLATE = `Bonjour,

Veuillez trouver ci-dessous le récapitulatif de mes jours travaillés et des congés pris pour le mois de {{MOIS}} {{ANNEE}}.

**Récapitulatif :**
- **Jours ouvrés :** {{JOURS_OUVRES}}
- **Jours fériés :** {{JOURS_FERIES}}
- **Congés pris :** {{TOTAL_CONGES}}
- **Jours travaillés :** {{JOURS_TRAVAILLES}}{{BLOC_CONGES}}

Je reste à votre disposition pour toute information complémentaire.

Cordialement,

{{NOM}}`;

@Injectable()
export class ReportService {
  private readonly logger = new Logger(ReportService.name);

  constructor(
    @InjectModel(LeaveRequest.name) private readonly requestModel: Model<LeaveRequestDocument>,
    private readonly usersService: UsersService,
    private readonly emailService: EmailService,
    private readonly sentReportService: SentReportService,
  ) {}

  async generatePreview(userId: string, year: number, month: number): Promise<EmailReportPreview> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException('Utilisateur introuvable');
    }

    const data = await this.buildReportData(user, year, month);
    const { subject, message } = this.buildEmailContent(data);
    const sender = this.resolveSender(user);

    return {
      from: sender.email,
      to: 'kevin.doste@madasoftware.com',
      cc: 'voarizara@gmail.com',
      subject,
      message,
      monthLabel: data.monthLabel,
      businessDays: data.businessDays,
      holidayDays: data.holidayDays,
      workedDays: data.workedDays,
      totalLeaveDays: data.totalLeaveDays,
      leaveDetails: data.leaveDetails,
      senderName: data.senderName,
    };
  }

  async sendReport(userId: string, dto: { year: number; month: number; to: string; cc?: string; subject: string; message: string }): Promise<EmailSendResult> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException('Utilisateur introuvable');
    }

    // Validation des destinataires
    if (!this.isValidEmail(dto.to)) {
      throw new Error('Adresse email du destinataire invalide');
    }
    if (dto.cc && !this.isValidEmail(dto.cc)) {
      throw new Error('Adresse email en copie invalide');
    }

    // Construction du HTML
    const html = this.buildHtmlContent(dto.message);

    // L'adresse d'expédition est celle du compte SMTP ; le nom reste personnel.
    const sender = this.resolveSender(user);

    // Envoi avec BCC systématique
    const bcc = this.emailService.getBcc();
    const result = await this.emailService.sendMail({
      from: sender,
      to: [{ email: dto.to }],
      cc: dto.cc ? [{ email: dto.cc }] : undefined,
      bcc: bcc ? [bcc] : undefined,
      subject: dto.subject,
      html,
    });

    if (!result.success) {
      this.logger.error(`Échec envoi rapport: ${result.error}`);
      return result;
    }

    // Archive le rapport effectivement envoyé (snapshot), sans faire échouer
    // la réponse si la persistance échoue : l'e-mail est déjà parti.
    try {
      const data = await this.buildReportData(user, dto.year, dto.month);
      const saved = await this.sentReportService.create(userId, {
        year: dto.year,
        month: dto.month,
        monthLabel: data.monthLabel,
        from: sender.email,
        to: dto.to,
        cc: dto.cc,
        bcc: bcc?.email,
        subject: dto.subject,
        message: dto.message,
        businessDays: data.businessDays,
        holidayDays: data.holidayDays,
        workedDays: data.workedDays,
        totalLeaveDays: data.totalLeaveDays,
        senderName: data.senderName,
        messageId: result.messageId,
      });
      return { ...result, id: String(saved._id) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Rapport envoyé mais non archivé: ${message}`);
      return result;
    }
  }

  async buildReportData(user: { _id: unknown; firstName: string; lastName: string; email: string }, year: number, month: number): Promise<EmailReportData> {
    const today = this.todayISO();
    const isCurrentMonth =
      year === Number(today.slice(0, 4)) && month === Number(today.slice(5, 7));

    // Jours travaillés = jours ouvrés − fériés déclarés − congés approuvés.
    // Le mois courant est arrêté à aujourd'hui, un mois passé est complet.
    const leaveRequests = await this.requestModel.find({
      userId: String(user._id),
    });
    const stats = calculateMonthlyWorkedDays(
      leaveRequests,
      year,
      month,
      isCurrentMonth ? today : `${year}-${String(month).padStart(2, '0')}-31`,
    );

    const senderName = `${user.firstName} ${user.lastName.toUpperCase()}`;

    return {
      month,
      year,
      monthLabel: `${MONTH_NAMES[month]} ${year}`,
      businessDays: stats.businessDays,
      holidayDays: stats.holidayDays,
      workedDays: stats.workedDays,
      totalLeaveDays: stats.leaveDays,
      leaveDetails: stats.leaveDetails,
      senderName,
    };
  }

  buildEmailContent(data: EmailReportData): { subject: string; message: string } {
    const subject = `Récapitulatif mensuel — ${data.monthLabel}`;
    const detailLines = data.leaveDetails
      .map((d) => {
        const dur = d.duration === 0.5 ? '0,5' : d.duration;
        const periodStr = d.period === 'morning' ? ' (matin)' : d.period === 'afternoon' ? ' (après-midi)' : '';
        return `- ${this.formatDateFr(d.date)} : ${dur} jour${d.duration > 1 ? 's' : ''}${periodStr}`;
      })
      .join('\n');

    // Aucun congé sur le mois : on n'envoie pas la section « Détail des congés ».
    const leaveBlock =
      data.totalLeaveDays > 0 && detailLines
        ? `\n\n**Détail des congés :**\n${detailLines}`
        : '';

    const message = EMAIL_TEMPLATE
      .replace(/\{\{MOIS\}\}/g, data.monthLabel.split(' ')[0])
      .replace(/\{\{ANNEE\}\}/g, String(data.year))
      .replace(/\{\{JOURS_OUVRES\}\}/g, this.formatDayCount(data.businessDays ?? 0))
      .replace(/\{\{JOURS_FERIES\}\}/g, this.formatDayCount(data.holidayDays ?? 0))
      .replace(/\{\{JOURS_TRAVAILLES\}\}/g, this.formatDayCount(data.workedDays))
      .replace(/\{\{TOTAL_CONGES\}\}/g, this.formatDayCount(data.totalLeaveDays))
      .replace(/\{\{BLOC_CONGES\}\}/g, leaveBlock)
      .replace(/\{\{NOM\}\}/g, data.senderName);

    return { subject, message };
  }

  private buildHtmlContent(text: string): string {
    return text
      .replace(/\n/g, '<br>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  }

  private formatDateFr(isoDate: string): string {
    const [year, month, day] = isoDate.split('-');
    return `${day}/${month}/${year}`;
  }

  /** Formate un nombre de jours avec la bonne terminaison : « 0 jour », « 1 jour », « 2 jours ». */
  private formatDayCount(value: number): string {
    const rounded = Math.round(value * 100) / 100;
    const formatted = String(rounded).replace('.', ',');
    return `${formatted} ${rounded > 1 ? 'jours' : 'jour'}`;
  }

  /**
   * Adresse d'expédition commune et nom de l'utilisateur connecté.
   */
  private resolveSender(user: {
    email?: string;
    firstName: string;
    lastName: string;
  }): { email: string; name: string } {
    const fallback = this.emailService.getFrom();
    return {
      email: fallback.email,
      name: `${user.firstName} ${user.lastName.toUpperCase()}`,
    };
  }

  private isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  private todayISO(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}
