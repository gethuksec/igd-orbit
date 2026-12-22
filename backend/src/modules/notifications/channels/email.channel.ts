import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../../../shared/services/prisma.service';
import type { NotificationJobData } from '../notifications.types';

@Injectable()
export class EmailChannel {
  private readonly logger = new Logger(EmailChannel.name);
  private transporter: any = null;
  private smtp: any = {};
  private appBaseUrl = 'http://localhost:5173';

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly configService?: ConfigService,
  ) {
    this.initialize();
  }

  private getNotificationsConfig(): any {
    const get = (this.configService as any)?.get;
    if (typeof get !== 'function') return {};
    return get.call(this.configService, 'notifications') ?? {};
  }

  private resolveBaseUrl(raw: string): string {
    const first = String(raw || 'http://localhost:5173')
      .split(',')
      .map((origin) => origin.trim())
      .find(Boolean);
    const fallback = (first || 'http://localhost:5173').replace(/\/+$/, '');
    try {
      return new URL(fallback).origin;
    } catch {
      return fallback;
    }
  }

  private initialize(): void {
    const config = this.getNotificationsConfig() ?? {};
    const smtp =
      config.smtp ??
      {
        host: process.env.SMTP_HOST || '',
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465',
        user: process.env.SMTP_USER || '',
        pass: process.env.SMTP_PASS || '',
        from: process.env.SMTP_FROM || 'ORBIT <no-reply@igdponsel.com>',
      };
    this.smtp = smtp;
    this.appBaseUrl = this.resolveBaseUrl(
      config.appBaseUrl || process.env.FRONTEND_URL || 'http://localhost:5173',
    );

    if (!smtp.host) {
      this.transporter = null;
      return;
    }

    try {
      this.transporter = nodemailer.createTransport({
        host: smtp.host,
        port: Number(smtp.port) || 587,
        secure: Boolean(smtp.secure),
        ...(smtp.user
          ? { auth: { user: smtp.user, pass: smtp.pass || '' } }
          : {}),
      });
    } catch (error: any) {
      this.transporter = null;
      this.logger.warn(
        `SMTP transporter initialization failed: ${error?.message ?? error}`,
      );
    }
  }

  private normalizeData(
    input: NotificationJobData | string,
    maybePayload?: Partial<NotificationJobData>,
  ): NotificationJobData {
    if (typeof input === 'string') {
      return {
        eventType: 'system.unknown',
        title: '',
        body: '',
        ...(maybePayload ?? {}),
        userId: input,
      };
    }
    return input;
  }

  private escapeHtml(value: string): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private resolveLink(data: NotificationJobData): string {
    const raw = data.actionUrl || data.mobileUrl || '/';
    try {
      return new URL(raw, this.appBaseUrl).toString();
    } catch {
      return raw;
    }
  }

  private buildHtml(data: NotificationJobData, link: string): string {
    const title = this.escapeHtml(data.title || 'Notifikasi ORBIT');
    const body = this.escapeHtml(data.body || '').replace(/\n/g, '<br />');
    const href = this.escapeHtml(link);
    return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
  </head>
  <body style="margin:0;padding:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f6f8;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
            <tr>
              <td style="padding:20px 24px;background:#0f172a;color:#ffffff;font-size:16px;font-weight:700;letter-spacing:0.08em;">
                ORBIT
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <h1 style="margin:0 0 12px;font-size:18px;line-height:1.35;color:#111827;">${title}</h1>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#4b5563;">${body}</p>
                <a href="${href}" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#2563eb;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;">
                  Buka di ORBIT
                </a>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 24px;border-top:1px solid #e5e7eb;font-size:11px;line-height:1.5;color:#9ca3af;">
                Email ini dikirim otomatis oleh sistem ORBIT. Jangan balas email ini.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  }

  private buildText(data: NotificationJobData, link: string): string {
    return [
      data.title || 'Notifikasi ORBIT',
      '',
      data.body || '',
      '',
      `Buka di ORBIT: ${link}`,
      '',
      'Email ini dikirim otomatis oleh sistem ORBIT.',
    ].join('\n');
  }

  private async writeLog(
    data: NotificationJobData,
    status: 'sent' | 'failed' | 'skipped',
    target: string | null,
    errorMessage: string | null,
  ): Promise<void> {
    try {
      await this.prisma.notificationDeliveryLog.create({
        data: {
          notificationId: data.notificationId ?? null,
          userId: data.userId,
          eventType: data.eventType,
          channel: 'email',
          status,
          target,
          errorMessage,
          attempts: data.attempts ?? 1,
        },
      });
    } catch (error: any) {
      this.logger.warn(
        `Failed to write email delivery log for ${data.userId}: ${error?.message ?? error}`,
      );
    }
  }

  async send(
    input: NotificationJobData | string,
    maybePayload?: Partial<NotificationJobData>,
  ): Promise<void> {
    const data = this.normalizeData(input, maybePayload);
    if (!data?.userId) return;

    if (!this.transporter || !this.smtp?.host) {
      await this.writeLog(data, 'skipped', null, 'SMTP belum dikonfigurasi');
      return;
    }

    let user: any = null;
    try {
      user = await this.prisma.user.findUnique({
        where: { id: data.userId },
        select: { id: true, email: true, fullName: true, username: true },
      });
    } catch (error: any) {
      await this.writeLog(
        data,
        'failed',
        null,
        `Gagal membaca data penerima: ${error?.message ?? error}`,
      );
      return;
    }

    if (!user) {
      await this.writeLog(data, 'skipped', null, 'Penerima tidak ditemukan');
      return;
    }
    if (!user.email) {
      await this.writeLog(data, 'skipped', null, 'Penerima tidak memiliki email');
      return;
    }

    const link = this.resolveLink(data);
    const html = this.buildHtml(data, link);
    const text = this.buildText(data, link);
    const from = this.smtp.from || 'ORBIT <no-reply@igdponsel.com>';
    const subject = data.title || 'Notifikasi ORBIT';

    try {
      await this.transporter.sendMail({
        from,
        to: user.email,
        subject,
        html,
        text,
      });
      await this.writeLog(data, 'sent', user.email, null);
    } catch (error: any) {
      await this.writeLog(
        data,
        'failed',
        user.email,
        String(error?.message ?? error),
      );
    }
  }

  async deliver(data: NotificationJobData): Promise<void> {
    return this.send(data);
  }

  async sendEmail(
    input: NotificationJobData | string,
    maybePayload?: Partial<NotificationJobData>,
  ): Promise<void> {
    return this.send(input, maybePayload);
  }
}
