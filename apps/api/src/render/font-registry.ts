import { Injectable, Logger, OnModuleInit, Inject } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { CAPTION_FONTS } from '@vox/shared';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';

const PACKAGES: Record<(typeof CAPTION_FONTS)[number], string> = {
  Montserrat: '@expo-google-fonts/montserrat',
  Inter: '@expo-google-fonts/inter',
  Oswald: '@expo-google-fonts/oswald',
  'Playfair Display': '@expo-google-fonts/playfair-display',
  Rubik: '@expo-google-fonts/rubik',
};

/**
 * Collects the caption fonts (static TTFs, SIL Open Font License) into one directory that
 * libass uses as `fontsdir`, so exports use exactly the same typefaces as the mobile preview –
 * including Polish diacritics and Ukrainian Cyrillic.
 */
@Injectable()
export class FontRegistry implements OnModuleInit {
  private readonly logger = new Logger(FontRegistry.name);
  readonly dir: string;
  private ready?: Promise<void>;

  constructor(@Inject(ENV) env: Env) {
    this.dir = resolve(env.RENDER_TMP_DIR, 'fonts');
  }

  onModuleInit(): void {
    void this.ensure();
  }

  ensure(): Promise<void> {
    this.ready ??= this.install();
    return this.ready;
  }

  get watermarkFont(): string {
    return join(this.dir, 'Montserrat_800ExtraBold.ttf');
  }

  private async install(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    let count = 0;
    for (const [family, pkg] of Object.entries(PACKAGES)) {
      let root: string;
      try {
        root = dirname(require.resolve(`${pkg}/package.json`));
      } catch {
        this.logger.warn(`Font package for ${family} not installed (${pkg})`);
        continue;
      }
      for (const file of await walk(root)) {
        if (!file.endsWith('.ttf') || file.includes('Italic')) continue;
        const dest = join(this.dir, file.split('/').pop()!);
        try {
          await fs.access(dest);
        } catch {
          await fs.copyFile(file, dest);
        }
        count++;
      }
    }
    this.logger.log(`Caption fonts ready (${count} files) in ${this.dir}`);
  }
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') out.push(...(await walk(p)));
    } else out.push(p);
  }
  return out;
}
