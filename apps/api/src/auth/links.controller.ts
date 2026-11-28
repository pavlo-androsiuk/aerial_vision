import { Body, Controller, Get, Headers, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { passwordSchema } from '@vox/shared';
import { Public } from '../common/decorators';
import { AppError } from '../common/errors';
import { asLang, escapeHtml } from '../mail/mail.service';
import { AuthService } from './auth.service';

type Lang = 'pl' | 'uk' | 'en';

const S = {
  pl: {
    verifyTitle: 'Potwierdź adres e-mail',
    verifyBody: 'Kliknij przycisk, aby potwierdzić adres {email}.',
    verifyCta: 'Potwierdź adres',
    verified: 'Adres e-mail został potwierdzony. Możesz wrócić do aplikacji.',
    resetTitle: 'Ustaw nowe hasło',
    newPassword: 'Nowe hasło',
    repeat: 'Powtórz hasło',
    hint: 'Min. 10 znaków, co najmniej jedna litera i cyfra.',
    resetCta: 'Zapisz hasło',
    resetDone: 'Hasło zostało zmienione. Zaloguj się w aplikacji nowym hasłem.',
    mismatch: 'Hasła nie są takie same.',
    weak: 'Hasło musi mieć min. 10 znaków, literę i cyfrę.',
    invalid: 'Link jest nieprawidłowy, został już użyty lub wygasł. Poproś o nową wiadomość w aplikacji.',
    openApp: 'Otwórz w aplikacji',
  },
  uk: {
    verifyTitle: 'Підтвердіть e-mail',
    verifyBody: 'Натисніть кнопку, щоб підтвердити адресу {email}.',
    verifyCta: 'Підтвердити',
    verified: 'E-mail підтверджено. Можете повернутися до застосунку.',
    resetTitle: 'Встановіть новий пароль',
    newPassword: 'Новий пароль',
    repeat: 'Повторіть пароль',
    hint: 'Мін. 10 символів, щонайменше одна літера і цифра.',
    resetCta: 'Зберегти пароль',
    resetDone: 'Пароль змінено. Увійдіть у застосунку з новим паролем.',
    mismatch: 'Паролі не збігаються.',
    weak: 'Пароль має містити мін. 10 символів, літеру і цифру.',
    invalid: 'Посилання недійсне, вже використане або застаріле. Запросіть новий лист у застосунку.',
    openApp: 'Відкрити в застосунку',
  },
  en: {
    verifyTitle: 'Confirm your e-mail',
    verifyBody: 'Click the button to confirm {email}.',
    verifyCta: 'Confirm address',
    verified: 'Your e-mail address is confirmed. You can return to the app.',
    resetTitle: 'Set a new password',
    newPassword: 'New password',
    repeat: 'Repeat password',
    hint: 'At least 10 characters, including a letter and a digit.',
    resetCta: 'Save password',
    resetDone: 'Your password was changed. Sign in to the app with the new password.',
    mismatch: 'The passwords do not match.',
    weak: 'The password needs at least 10 characters, a letter and a digit.',
    invalid: 'This link is invalid, already used or expired. Request a new e-mail in the app.',
    openApp: 'Open in the app',
  },
} as const;

/**
 * Landing pages for the links in verification and password-reset e-mails. They work on any
 * device (also desktop mail clients) and never consume a token on GET – mail scanners that
 * pre-fetch links cannot use them up; the user confirms with a button (POST).
 */
@Controller('links')
export class LinksController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('verify-email')
  async verifyPage(@Query('token') token: string | undefined, @Headers('accept-language') al: string | undefined, @Res() res: Response) {
    const record = token ? await this.auth.peekLinkToken(token, 'EMAIL_VERIFY') : null;
    const lang = asLang(record?.user.appLanguage ?? (token ? await this.auth.linkLanguage(token) : null) ?? pickLang(al));
    const s = S[lang];
    if (!record) return send(res, lang, s.verifyTitle, `<p class="err">${s.invalid}</p>`);
    send(
      res,
      lang,
      s.verifyTitle,
      `<p>${escapeHtml(s.verifyBody).replace('{email}', `<b>${escapeHtml(mask(record.user.email))}</b>`)}</p>
       <form method="post"><input type="hidden" name="token" value="${escapeHtml(token!)}"><button>${s.verifyCta}</button></form>
       <a class="ghost" href="voxstudio://verify-email?token=${encodeURIComponent(token!)}">${s.openApp}</a>`,
    );
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('verify-email')
  async verifySubmit(@Body() body: { token?: string }, @Headers('accept-language') al: string | undefined, @Res() res: Response) {
    const token = typeof body?.token === 'string' ? body.token : '';
    const record = token ? await this.auth.peekLinkToken(token, 'EMAIL_VERIFY') : null;
    const lang = asLang(record?.user.appLanguage ?? (token ? await this.auth.linkLanguage(token) : null) ?? pickLang(al));
    const s = S[lang];
    try {
      await this.auth.verifyEmail({ token });
      send(res, lang, s.verifyTitle, `<p class="ok">${s.verified}</p><a class="btn" href="voxstudio://">${s.openApp}</a>`);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      send(res, lang, s.verifyTitle, `<p class="err">${s.invalid}</p>`);
    }
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('reset-password')
  async resetPage(@Query('token') token: string | undefined, @Headers('accept-language') al: string | undefined, @Res() res: Response) {
    const record = token ? await this.auth.peekLinkToken(token, 'PASSWORD_RESET') : null;
    const lang = asLang(record?.user.appLanguage ?? (token ? await this.auth.linkLanguage(token) : null) ?? pickLang(al));
    if (!record) return send(res, lang, S[lang].resetTitle, `<p class="err">${S[lang].invalid}</p>`);
    send(res, lang, S[lang].resetTitle, resetForm(lang, token!));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reset-password')
  async resetSubmit(
    @Body() body: { token?: string; password?: string; repeat?: string },
    @Headers('accept-language') al: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const token = typeof body?.token === 'string' ? body.token : '';
    const record = token ? await this.auth.peekLinkToken(token, 'PASSWORD_RESET') : null;
    const lang = asLang(record?.user.appLanguage ?? (token ? await this.auth.linkLanguage(token) : null) ?? pickLang(al));
    const s = S[lang];
    if (!record) return send(res, lang, s.resetTitle, `<p class="err">${s.invalid}</p>`);
    const password = typeof body.password === 'string' ? body.password : '';
    if (password !== body.repeat) return send(res, lang, s.resetTitle, resetForm(lang, token, s.mismatch));
    if (!passwordSchema.safeParse(password).success) return send(res, lang, s.resetTitle, resetForm(lang, token, s.weak));
    try {
      await this.auth.resetPassword({ token, password }, { ip: req.ip, userAgent: req.headers['user-agent'] });
      send(res, lang, s.resetTitle, `<p class="ok">${s.resetDone}</p><a class="btn" href="voxstudio://sign-in">${s.openApp}</a>`);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      send(res, lang, s.resetTitle, `<p class="err">${s.invalid}</p>`);
    }
  }
}

function resetForm(lang: Lang, token: string, error?: string): string {
  const s = S[lang];
  return `${error ? `<p class="err">${error}</p>` : ''}
    <form method="post">
      <input type="hidden" name="token" value="${escapeHtml(token)}">
      <label>${s.newPassword}<input type="password" name="password" autocomplete="new-password" minlength="10" maxlength="128" required></label>
      <label>${s.repeat}<input type="password" name="repeat" autocomplete="new-password" minlength="10" maxlength="128" required></label>
      <p class="hint">${s.hint}</p>
      <button>${s.resetCta}</button>
    </form>
    <a class="ghost" href="voxstudio://reset-password?token=${encodeURIComponent(token)}">${s.openApp}</a>`;
}

function send(res: Response, lang: Lang, title: string, body: string): void {
  res
    .status(200)
    .setHeader('Cache-Control', 'no-store')
    .type('html')
    .send(
      `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(title)} · VOX STUDIO AI</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 50% 0%,#21153d,#0b0b0f 60%);color:#ececf1;font:16px/1.55 -apple-system,Segoe UI,Roboto,sans-serif;padding:16px}
main{width:min(420px,100%);background:#121218;border:1px solid #2a2a35;border-radius:20px;padding:28px}
.brand{font-weight:800;letter-spacing:3px;font-size:15px}.brand span{color:#a78bfa}h1{font-size:22px;margin:18px 0 8px}
label{display:block;font-size:13px;color:#9a9aa8;margin-top:14px}input{display:block;width:100%;margin-top:6px;padding:12px 14px;border-radius:12px;border:1px solid #2a2a35;background:#17171e;color:#fff;font-size:16px}
button,.btn{display:block;width:100%;margin-top:18px;padding:13px;border:0;border-radius:12px;background:#8b5cf6;color:#fff;font-weight:600;font-size:16px;text-align:center;text-decoration:none;cursor:pointer}
.ghost{display:block;text-align:center;margin-top:14px;color:#a78bfa;text-decoration:none;font-size:14px}.hint{font-size:12px;color:#6b6b78}.err{color:#fca5a5}.ok{color:#86efac}
</style></head><body><main><div class="brand">VOX <span>STUDIO</span> AI</div><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`,
    );
}

function pickLang(acceptLanguage?: string): Lang {
  const al = (acceptLanguage ?? '').toLowerCase();
  if (al.startsWith('uk')) return 'uk';
  if (al.startsWith('en')) return 'en';
  return 'pl';
}

/** jan.kowalski@example.com → ja•••@example.com (the page is reachable by anyone holding the link). */
function mask(email: string): string {
  const [user, domain] = email.split('@');
  return `${user!.slice(0, 2)}•••@${domain}`;
}
