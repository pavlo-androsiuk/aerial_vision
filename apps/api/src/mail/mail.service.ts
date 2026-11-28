import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';

type Lang = 'pl' | 'uk' | 'en';

const T = {
  verify: {
    pl: { subject: 'Twój kod: {code} – potwierdź e-mail w VOX STUDIO AI', intro: 'Dziękujemy za rejestrację! Wpisz ten kod w aplikacji, aby potwierdzić adres e-mail:', cta: 'Potwierdź e-mail', or: 'Albo kliknij przycisk:', valid: 'Kod jest ważny 48 godzin.' },
    uk: { subject: 'Ваш код: {code} – підтвердіть e-mail у VOX STUDIO AI', intro: 'Дякуємо за реєстрацію! Введіть цей код у застосунку, щоб підтвердити e-mail:', cta: 'Підтвердити e-mail', or: 'Або натисніть кнопку:', valid: 'Код дійсний 48 годин.' },
    en: { subject: 'Your code: {code} – confirm your e-mail for VOX STUDIO AI', intro: 'Thanks for signing up! Enter this code in the app to confirm your e-mail address:', cta: 'Confirm e-mail', or: 'Or click the button:', valid: 'The code is valid for 48 hours.' },
  },
  reset: {
    pl: { subject: 'Twój kod: {code} – reset hasła VOX STUDIO AI', intro: 'Otrzymaliśmy prośbę o zmianę hasła. Wpisz ten kod w aplikacji:', cta: 'Ustaw nowe hasło', or: 'Albo ustaw hasło w przeglądarce:', valid: 'Kod jest ważny 60 minut.' },
    uk: { subject: 'Ваш код: {code} – скидання пароля VOX STUDIO AI', intro: 'Ми отримали запит на зміну пароля. Введіть цей код у застосунку:', cta: 'Встановити новий пароль', or: 'Або встановіть пароль у браузері:', valid: 'Код дійсний 60 хвилин.' },
    en: { subject: 'Your code: {code} – reset your VOX STUDIO AI password', intro: 'We received a request to reset your password. Enter this code in the app:', cta: 'Set a new password', or: 'Or set it in your browser:', valid: 'The code is valid for 60 minutes.' },
  },
  footer: {
    pl: 'Jeśli to nie Ty, zignoruj tę wiadomość. Nigdy nie podawaj tego kodu innym osobom.',
    uk: 'Якщо це були не ви, проігноруйте цей лист. Нікому не повідомляйте цей код.',
    en: 'If this was not you, you can ignore this e-mail. Never share this code with anyone.',
  },
} as const;

export interface SentMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter?: Transporter;
  /** Last messages (development/test only) – lets e2e tests read codes and links. */
  readonly outbox: SentMail[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    if (env.MAIL_TRANSPORT === 'smtp') {
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      });
    }
  }

  /** Links open landing pages served by the API – they work on any device, with or without the app. */
  linkUrl(kind: 'verify-email' | 'reset-password', token: string): string {
    return `${this.env.PUBLIC_API_URL}/v1/links/${kind}?token=${encodeURIComponent(token)}`;
  }

  async sendVerification(to: string, lang: string, token: string, code: string): Promise<void> {
    const t = T.verify[asLang(lang)];
    await this.send(to, t.subject.replace('{code}', code), this.layout(lang, t, code, this.linkUrl('verify-email', token)));
  }

  async sendPasswordReset(to: string, lang: string, token: string, code: string): Promise<void> {
    const t = T.reset[asLang(lang)];
    await this.send(to, t.subject.replace('{code}', code), this.layout(lang, t, code, this.linkUrl('reset-password', token)));
  }

  /** Operational alert to administrators (English – internal audience). */
  async sendAdminAlert(to: string[], subject: string, lines: string[]): Promise<void> {
    if (!to.length) return;
    const text = lines.join('\n');
    const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif"><h2>${escapeHtml(subject)}</h2>${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}</body></html>`;
    for (const addr of to) await this.send(addr, `[VOX STUDIO AI] ${subject}`, { text, html });
  }

  private layout(lang: string, t: { intro: string; cta: string; or: string; valid: string }, code: string, link: string) {
    const footer = T.footer[asLang(lang)];
    const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
    const text = `${t.intro}\n\n    ${spaced}\n\n${t.valid}\n\n${t.or}\n${link}\n\n${footer}`;
    const html = `<!doctype html><html><body style="margin:0;background:#0B0B0F;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#E7E7EE">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<div style="font-weight:800;letter-spacing:3px;font-size:18px;color:#fff">VOX <span style="color:#A78BFA">STUDIO</span> AI</div>
<p style="font-size:15px;line-height:1.6;margin:24px 0 12px">${escapeHtml(t.intro)}</p>
<div style="font-size:36px;font-weight:800;letter-spacing:10px;color:#fff;background:#17171E;border:1px solid #2A2A35;border-radius:14px;padding:18px 0;text-align:center;font-family:ui-monospace,Menlo,monospace">${escapeHtml(spaced)}</div>
<p style="font-size:13px;color:#9A9AA8;margin:10px 0 24px">${escapeHtml(t.valid)}</p>
<p style="font-size:14px;color:#C9C9D2;margin:0 0 12px">${escapeHtml(t.or)}</p>
<a href="${escapeHtml(link)}" style="display:inline-block;background:#8B5CF6;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:600">${escapeHtml(t.cta)}</a>
<p style="font-size:12px;color:#6B6B78;margin-top:32px">${escapeHtml(footer)}</p></div></body></html>`;
    return { text, html };
  }

  private async send(to: string, subject: string, body: { text: string; html: string }): Promise<void> {
    const mail: SentMail = { to, subject, ...body };
    if (this.env.NODE_ENV !== 'production') {
      this.outbox.push(mail);
      if (this.outbox.length > 50) this.outbox.shift();
    }
    if (!this.transporter) {
      this.logger.log(`[mail:log] to=${to} subject="${subject}"\n${body.text}`);
      return;
    }
    await this.transporter.sendMail({ from: this.env.MAIL_FROM, to, subject, text: body.text, html: body.html });
  }
}

export function asLang(l: string | undefined | null): Lang {
  return l === 'uk' || l === 'en' ? l : 'pl';
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
