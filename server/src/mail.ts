import nodemailer, { type Transporter } from 'nodemailer';
import type { Db } from './db/client.js';
import { devMail } from './db/schema.js';

export type Email = { to: string; subject: string; body: string };

export interface Mailer {
  readonly mode: 'dev' | 'smtp';
  send(email: Email): Promise<void>;
}

/**
 * Development mailer: nothing leaves the computer. Emails are stored and shown on
 * the admin's "Dev email" page.
 */
export class DevMailer implements Mailer {
  readonly mode = 'dev';
  constructor(private readonly db: Db) {}
  async send(email: Email) {
    await this.db.insert(devMail).values(email);
  }
}

/** Real email over SMTP, e.g. Gmail with an app password (smtp.gmail.com, port 465). */
export class SmtpMailer implements Mailer {
  readonly mode = 'smtp';
  private readonly transport: Transporter;
  private readonly from: string;
  constructor(opts: { host: string; port: number; user: string; pass: string; from?: string }) {
    this.from = opts.from ?? `Arya Bhavan Queue <${opts.user}>`;
    this.transport = nodemailer.createTransport({
      host: opts.host,
      port: opts.port,
      secure: opts.port === 465,
      auth: { user: opts.user, pass: opts.pass },
    });
  }
  async send(email: Email) {
    await this.transport.sendMail({ from: this.from, to: email.to, subject: email.subject, text: email.body });
  }
}
