import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { AppLogger } from '../common/logger/app-logger.service';

export interface SendOtpEmailParams {
  to: string;
  name?: string | null;
  otp: string;
  expiresMinutes?: number;
}

@Injectable()
export class MailerService {
  constructor(private readonly logger: AppLogger) {}

  private buildOtpHtml(name: string | null | undefined, otp: string, expiresMinutes: number): string {
    const safeName = (name || 'Learner').replace(/[<>&"]/g, '');
    return `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; background: #0c0d12; color: #f4f4f5; padding: 32px; border-radius: 16px; border: 1px solid #262730;">
        <div style="font-size: 13px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #fb923c; margin-bottom: 12px;">
          Graa AI Security Verification
        </div>
        <h2 style="margin: 0 0 12px; font-size: 22px; color: #ffffff;">Your One-Time Login Code</h2>
        <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #a1a1aa;">
          Hi ${safeName}, use the verification code below to complete your sign-in to Graa AI:
        </p>
        <div style="background: #18181f; border: 1px solid rgba(251,146,60,0.35); border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
          <span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 32px; font-weight: 800; letter-spacing: 0.28em; color: #fb923c;">
            ${otp}
          </span>
        </div>
        <p style="margin: 0 0 8px; font-size: 13px; color: #d4d4d8;">
          This code expires in <strong>${expiresMinutes} minutes</strong>.
        </p>
        <p style="margin: 0; font-size: 12px; color: #71717a; line-height: 1.5;">
          For your security, after 3 failed verification attempts your account will be locked for 1 hour. If you did not try to sign in, you can safely ignore this email.
        </p>
      </div>
    `;
  }

  async sendLoginOtpEmail({ to, name, otp, expiresMinutes = 10 }: SendOtpEmailParams): Promise<void> {
    const subject = `${otp} is your Graa AI login verification code`;
    const text = `Hi ${name || 'Learner'},\n\nYour Graa AI one-time login verification code is: ${otp}\n\nIt expires in ${expiresMinutes} minutes. After 3 failed attempts, your account is locked for 1 hour.\n`;
    const html = this.buildOtpHtml(name, otp, expiresMinutes);

    // 1. Resend HTTP API
    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (resendKey) {
      const from = process.env.EMAIL_FROM?.trim() || process.env.SMTP_FROM?.trim() || 'Graa AI <onboarding@resend.dev>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        this.logger.error('MAILER', `Resend API failed (${res.status}): ${detail.slice(0, 200)}`);
        throw new Error('Failed to send OTP verification email. Please try again.');
      }
      this.logger.info('MAILER', 'Sent login OTP email via Resend', { to });
      return;
    }

    // 2. Gmail App Password SMTP
    const gmailUser = process.env.GMAIL_USER?.trim();
    const gmailPass = process.env.GMAIL_APP_PASSWORD?.trim();
    if (gmailUser && gmailPass) {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: gmailUser, pass: gmailPass },
      });
      const from = process.env.EMAIL_FROM?.trim() || process.env.SMTP_FROM?.trim() || `Graa AI <${gmailUser}>`;
      await transporter.sendMail({ from, to, subject, text, html });
      this.logger.info('MAILER', 'Sent login OTP email via Gmail SMTP', { to });
      return;
    }

    // 3. Generic SMTP URL or host/port/user/pass
    const smtpUrl = process.env.SMTP_URL?.trim();
    const smtpHost = process.env.SMTP_HOST?.trim();
    if (smtpUrl || smtpHost) {
      const port = Number(process.env.SMTP_PORT || 587);
      const secure = process.env.SMTP_SECURE === 'true' || port === 465;
      const transporter = smtpUrl
        ? nodemailer.createTransport(smtpUrl)
        : nodemailer.createTransport({
            host: smtpHost,
            port,
            secure,
            auth: process.env.SMTP_USER
              ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
              : undefined,
          });
      const from = process.env.SMTP_FROM?.trim() || process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER || 'no-reply@graa.ai';
      await transporter.sendMail({ from, to, subject, text, html });
      this.logger.info('MAILER', 'Sent login OTP email via SMTP', { to, host: smtpHost || 'url' });
      return;
    }

    this.logger.error('MAILER', 'No email transport configured for OTP delivery');
    throw new Error(
      'Email OTP service is not configured. Configure SMTP_HOST/SMTP_USER/SMTP_PASS, GMAIL_USER/GMAIL_APP_PASSWORD, or RESEND_API_KEY.',
    );
  }
}
