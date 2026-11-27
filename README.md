# VOX STUDIO AI

Aplikacja mobilna (iOS / Android) do generowania naturalnych nagrań lektorskich AI w języku **polskim, ukraińskim i angielskim** oraz tworzenia filmów z **napisami karaoke zsynchronizowanymi co do słowa**, z panelem administratora w przeglądarce.

> Plik `index.html.html` w katalogu głównym to wcześniejsza, niezwiązana strona (AEROVID) — nie jest częścią VOX STUDIO AI i nie był modyfikowany.

## Co jest w repozytorium

| Katalog | Zawartość | Technologia |
|---|---|---|
| `packages/shared` | Wspólny rdzeń: silnik napisów (paginacja, stan klatki, eksport ASS/SRT/VTT), mapowanie znaczników czasu na słowa, analiza tekstu i wykrywanie języka, słownik wymowy, pauzy, schematy walidacji (zod), plany i kredyty | TypeScript, vitest |
| `apps/api` | REST API + worker kolejek: autoryzacja, użytkownicy, RODO, głosy, warstwa dostawców TTS, wyrównanie (forced alignment), render FFmpeg, subskrypcje RevenueCat, panel admina (API), audyt, limity, retencja | NestJS 11, Prisma 7, PostgreSQL, BullMQ/Redis, FFmpeg/libass |
| `apps/admin` | Panel administratora (web) | React 19, Vite, TanStack Query |
| `apps/mobile` | Aplikacja iOS/Android (22+ ekranów) | Expo SDK 58, Expo Router, Reanimated 4, Zustand, TanStack Query |
| `docs/` | Architektura, dostawcy TTS i koszty, wdrożenie, publikacja w sklepach, polityka prywatności (projekt), testy, raport etapów, dowody testów (audio, wideo) | |

## Szybki start (lokalnie)

Wymagania: Node 22, pnpm 10, PostgreSQL 16, Redis 7, FFmpeg z libass.

```bash
pnpm install
pnpm --filter @vox/shared build

# Backend
cd apps/api
cp .env.example .env            # uzupełnij DATABASE_URL, JWT_ACCESS_SECRET, ELEVENLABS_API_KEY …
npx prisma migrate deploy
npx tsc -p tsconfig.build.json && node dist/prisma/seed.js   # plany, dostawcy, 46 głosów, 8 stylów, tła
node dist/src/main.js           # API  → http://localhost:3000/v1
node dist/src/worker.js         # worker (TTS, render wideo, ewaluacje, retencja)

# Panel administratora
cd ../admin && cp .env.example .env && pnpm dev   # http://localhost:5173

# Aplikacja mobilna
cd ../mobile && cp .env.example .env && npx expo start
```

Alternatywnie backend w kontenerach: `docker compose up --build` (patrz `docs/DEPLOYMENT.md`).

Konto SUPER_ADMIN tworzy seed z `SEED_SUPER_ADMIN_EMAIL` / `SEED_SUPER_ADMIN_PASSWORD`.

## Testy

```bash
pnpm --filter @vox/shared test                 # 52 testy jednostkowe rdzenia
cd apps/api && npx jest --runInBand            # 60 testów: unit + e2e (PostgreSQL, Redis, FFmpeg)
RUN_LIVE_TTS=1 ELEVENLABS_API_KEY=… npx jest test/live   # wymowa PL/UA/EN na żywo (zużywa ~600 znaków)
```

Szczegóły i wyniki: `docs/TESTING.md`. Raport z realizacji etapów: `docs/STAGE_REPORT.md`.

## Klucze i sekrety

Klucze dostawców TTS, RevenueCat (secret), SMTP i S3 są wyłącznie w zmiennych środowiskowych serwera (`apps/api/.env.example`). Aplikacja mobilna i panel administratora zawierają tylko publiczną konfigurację (`EXPO_PUBLIC_*`, `VITE_API_URL`).
