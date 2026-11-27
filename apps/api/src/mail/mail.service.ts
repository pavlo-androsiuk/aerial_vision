import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';

type Lang = 'pl' | 'uk' | 'en';

const T = {
  verify: {
    pl: { subject: 'Potwierdź adres e-mail – VOX STUDIO AI', intro: 'Dziękujemy za rejestrację! Potwierdź adres e-mail, klikając w link:', cta: 'Potwierdź e-mail', code: 'Lub wpisz kod w aplikacji:' },
    uk: { subject: 'Підтвердіть e-mail – VOX STUDIO AI', intro: 'Дякуємо за реєстрацію! Підтвердіть адресу e-mail за посиланням:', cta: 'Підтвердити e-mail', code: 'Або введіть код у застосунку:' },
    en: { subject: 'Confirm your e-mail – VOX STUDIO AI', intro: 'Thanks for signing up! Please confirm your e-mail address:', cta: 'Confirm e-mail', code: 'Or enter this code in the app:' },
  },
  reset: {
    pl: { subject: 'Reset hasła – VOX STUDIO AI', intro: 'Otrzymaliśmy prośbę o zmianę hasła. Link jest ważny 60 minut:', cta: 'Ustaw nowe hasło', code: 'Kod do wpisania w aplikacji:' },
    uk: { subject: 'Скидання пароля – VOX STUDIO AI', intro: 'Ми отримали запит на зміну пароля. Посилання дійсне 60 хвилин:', cta: 'Встановити новий пароль', code: 'Код для введення в застосунку:' },
    en: { subject: 'Reset your password – VOX STUDIO AI', intro: 'We received a request to reset your password. The link is valid for 60 minutes:', cta: 'Set a new password', code: 'Code to enter in the app:' },
  },
  footer: {
    pl: 'Jeśli to nie Ty, zignoruj tę wiadomość.',
    uk: 'Якщо це були не ви, проігноруйте цей лист.',
    en: 'If this was not you, you can ignore this e-mail.',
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
  /** Last messages (development/test only) – lets e2e tests read verification links. */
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

  async sendVerification(to: string, lang: string, token: string): Promise<void> {
    const t = T.verify[asLang(lang)];
    const link = `${this.env.PUBLIC_APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
    await this.send(to, t.subject, this.layout(lang, t.intro, t.cta, link, t.code, token));
  }

  async sendPasswordReset(to: string, lang: string, token: string): Promise<void> {
    const t = T.reset[asLang(lang)];
    const link = `${this.env.PUBLIC_APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
    await this.send(to, t.subject, this.layout(lang, t.intro, t.cta, link, t.code, token));
  }

  private layout(lang: string, intro: string, cta: string, link: string, codeLabel: string, token: string) {
    const footer = T.footer[asLang(lang)];
    const text = `${intro}\n\n${link}\n\n${codeLabel} ${token}\n\n${footer}`;
    const html = `<!doctype html><html><body style="margin:0;background:#0B0B0F;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#E7E7EE">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<div style="font-weight:800;letter-spacing:3px;font-size:18px;color:#fff">VOX <span style="color:#A78BFA">STUDIO</span> AI</div>
<p style="font-size:15px;line-height:1.6;margin:24px 0">${escapeHtml(intro)}</p>
<a href="${escapeHtml(link)}" style="display:inline-block;background:#8B5CF6;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:600">${escapeHtml(cta)}</a>
<p style="font-size:13px;color:#9A9AA8;margin-top:24px">${escapeHtml(codeLabel)}<br><code style="font-size:12px;color:#E7E7EE;word-break:break-all">${escapeHtml(token)}</code></p>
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

function asLang(l: string): Lang {
  return l === 'uk' || l === 'en' ? l : 'pl';
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
