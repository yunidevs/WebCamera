import { env } from '../config/env.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface MailProvider {
  send(message: MailMessage): Promise<void>;
}

class ConsoleMailProvider implements MailProvider {
  async send(message: MailMessage): Promise<void> {
    console.log(`[mail:console] to=${message.to} subject="${message.subject}"\n${message.text}`);
  }
}

class SmtpMailProvider implements MailProvider {
  // Placeholder for a real SMTP provider (e.g. nodemailer) once SMTP_URL is configured.
  async send(message: MailMessage): Promise<void> {
    if (!env.SMTP_URL) throw new Error('SMTP_URL not configured');
    console.warn('[mail:smtp] SMTP provider not yet implemented; falling back to console');
    console.log(`[mail:console] to=${message.to} subject="${message.subject}"\n${message.text}`);
  }
}

export const mailer: MailProvider =
  env.MAIL_PROVIDER === 'smtp' ? new SmtpMailProvider() : new ConsoleMailProvider();
