import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { EmailSendResult } from './dto/email-dto';

interface EmailRecipient {
  email: string;
  name?: string;
}

interface SendMailOptions {
  from: EmailRecipient;
  to: EmailRecipient[];
  cc?: EmailRecipient[];
  bcc?: EmailRecipient[];
  subject: string;
  html: string;
}

const formatRecipient = ({ email, name }: EmailRecipient): string =>
  name ? `${name} <${email}>` : email;

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly provider: 'smtp' | 'brevo';
  private readonly transporter: Transporter | null;
  private readonly brevoApiKey: string;
  private readonly from: EmailRecipient;
  private readonly bcc: EmailRecipient | null;

  constructor(private readonly configService: ConfigService) {
    this.provider = this.resolveProvider(configService.get<string>('emailProvider'));
    const smtpFrom = configService.get<string>('smtpFrom') ?? 'tsiresy.madasoftware@gmail.com';
    const bccEmail = configService.get<string | null>('emailReportBcc');

    this.from = { email: smtpFrom };
    this.bcc = bccEmail ? { email: bccEmail } : null;
    this.brevoApiKey = configService.get<string>('brevoApiKey') ?? '';

    if (this.provider === 'brevo') {
      this.transporter = null;
      if (!this.brevoApiKey) {
        this.logger.warn('EMAIL_PROVIDER=brevo mais BREVO_API_KEY est manquant.');
      }
      return;
    }

    const smtpHost = configService.get<string>('smtpHost') ?? 'smtp.gmail.com';
    const smtpPort = configService.get<number>('smtpPort') ?? 587;
    const smtpUser = configService.get<string>('smtpUser') ?? '';
    const smtpPassword = configService.get<string>('smtpPassword') ?? '';

    this.transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPassword,
      },
    });
  }

  private resolveProvider(value?: string): 'smtp' | 'brevo' {
    return value?.toLowerCase() === 'brevo' ? 'brevo' : 'smtp';
  }

  getFrom(): EmailRecipient {
    return this.from;
  }

  getBcc(): EmailRecipient | null {
    return this.bcc;
  }

  private uniqueRecipients(recipients: EmailRecipient[]): EmailRecipient[] {
    const seen = new Set<string>();
    return recipients.filter((recipient) => {
      const key = recipient.email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  isConfigured(): boolean {
    if (this.provider === 'brevo') return this.brevoApiKey.length > 0;
    return !!this.transporter;
  }

  async sendMail(options: SendMailOptions): Promise<EmailSendResult> {
    try {
      const to = this.uniqueRecipients(options.to ?? []);
      const cc = this.uniqueRecipients(
        (options.cc ?? []).filter(
          (recipient) =>
            !to.some((item) => item.email.toLowerCase() === recipient.email.toLowerCase()),
        ),
      );
      const bcc = this.uniqueRecipients(
        (options.bcc ?? []).filter(
          (recipient) =>
            !to.some((item) => item.email.toLowerCase() === recipient.email.toLowerCase()) &&
            !cc.some((item) => item.email.toLowerCase() === recipient.email.toLowerCase()),
        ),
      );

      if (this.provider === 'brevo') {
        return await this.sendWithBrevo({ ...options, to, cc, bcc });
      }

      return await this.sendWithSmtp({ ...options, to, cc, bcc });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Échec envoi email: ${message}`);
      return { success: false, error: message };
    }
  }

  private async sendWithSmtp(options: SendMailOptions): Promise<EmailSendResult> {
    if (!this.transporter) {
      return { success: false, error: 'Transport SMTP non configuré.' };
    }

    const info = await this.transporter.sendMail({
      from: formatRecipient({ email: this.from.email, name: options.from.name }),
      to: options.to.length > 0 ? options.to.map(formatRecipient).join(', ') : undefined,
      cc: options.cc && options.cc.length > 0 ? options.cc.map(formatRecipient).join(', ') : undefined,
      bcc: options.bcc && options.bcc.length > 0 ? options.bcc.map(formatRecipient).join(', ') : undefined,
      subject: options.subject,
      html: options.html,
    });

    this.logger.log(`Email envoyé: ${info.messageId}`);
    return { success: true, messageId: info.messageId };
  }

  private async sendWithBrevo(options: SendMailOptions): Promise<EmailSendResult> {
    if (!this.brevoApiKey) {
      return { success: false, error: 'BREVO_API_KEY manquant.' };
    }

    const payload: Record<string, unknown> = {
      sender: { email: this.from.email, name: options.from.name },
      to: options.to.map((recipient) => ({ email: recipient.email, name: recipient.name })),
      subject: options.subject,
      htmlContent: options.html,
    };

    if (options.cc && options.cc.length > 0) {
      payload.cc = options.cc.map((recipient) => ({ email: recipient.email, name: recipient.name }));
    }
    if (options.bcc && options.bcc.length > 0) {
      payload.bcc = options.bcc.map((recipient) => ({ email: recipient.email, name: recipient.name }));
    }

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': this.brevoApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });

    const body = (await response.json().catch(() => null)) as
      | { messageId?: string; message?: string; code?: string }
      | null;

    if (!response.ok) {
      const message = body?.message || body?.code || `Erreur Brevo HTTP ${response.status}`;
      this.logger.error(`Échec envoi email Brevo: ${message}`);
      return { success: false, error: message };
    }

    const messageId = body?.messageId;
    this.logger.log(`Email envoyé via Brevo: ${messageId ?? 'sans messageId'}`);
    return { success: true, messageId };
  }
}
