# Wdrożenie

## Komponenty

| Proces | Polecenie | Skalowanie |
|---|---|---|
| API | `node dist/src/main.js` (`PROCESS_ROLE=api`) | poziomo (bezstanowe; rate limit w Redis) |
| Worker | `node dist/src/worker.js` | poziomo; `TTS_CONCURRENCY`, `RENDER_CONCURRENCY` per instancja (render = CPU) |
| PostgreSQL 16 | | zarządzany (np. Supabase, RDS, Neon) |
| Redis 7 | | `maxmemory-policy noeviction` (wymóg BullMQ) |
| Storage | S3-compatible | prywatny bucket |
| Panel admina | statyczne pliki (nginx) | CDN |

## Konfiguracja

Pełna lista zmiennych z opisami: `apps/api/.env.example`. Konfiguracja jest walidowana przy starcie – w `NODE_ENV=production` API nie wystartuje m.in. bez HTTPS w `PUBLIC_API_URL`, bez SMTP, z domyślnymi sekretami.

Minimum dla produkcji:

```
NODE_ENV=production
PUBLIC_API_URL=https://api.twojadomena.pl
PUBLIC_APP_URL=https://app.twojadomena.pl          # strona otwierająca linki weryfikacji/resetu (universal links)
CORS_ORIGINS=https://admin.twojadomena.pl
DATABASE_URL=postgresql://…
REDIS_URL=rediss://…
JWT_ACCESS_SECRET=$(openssl rand -base64 64)
STORAGE_SIGNING_SECRET=$(openssl rand -base64 48)
MAIL_TRANSPORT=smtp  SMTP_HOST=…  SMTP_USER=…  SMTP_PASSWORD=…
STORAGE_DRIVER=s3  S3_BUCKET=…  S3_ENDPOINT=…  S3_ACCESS_KEY_ID=…  S3_SECRET_ACCESS_KEY=…
ELEVENLABS_API_KEY=…
REVENUECAT_API_KEY=sk_…   REVENUECAT_WEBHOOK_AUTH=…
GOOGLE_CLIENT_IDS=<web>,<ios>,<android>   APPLE_AUDIENCES=ai.voxstudio.app
```

### Supabase jako infrastruktura
* Baza: `DATABASE_URL` z Supabase (połączenie bezpośrednie lub pooler w trybie session dla migracji).
* Storage: Supabase Storage ma endpoint S3 → `STORAGE_DRIVER=s3`, `S3_ENDPOINT=https://<projekt>.supabase.co/storage/v1/s3`, `S3_REGION=<region>`, `S3_FORCE_PATH_STYLE=true`, klucze S3 z ustawień projektu.

## Kolejność wdrożenia

```bash
pnpm install --frozen-lockfile
pnpm --filter @vox/shared build
cd apps/api
npx prisma migrate deploy
npx tsc -p tsconfig.build.json
node dist/prisma/seed.js          # idempotentny – można uruchamiać przy każdym wdrożeniu
node dist/src/main.js & node dist/src/worker.js
```

Docker: `docker compose up --build` uruchamia PostgreSQL, Redis, MinIO, API, worker i panel (obraz API zawiera FFmpeg z libass). Plik nie był uruchamiany w środowisku budowy (brak demona Dockera) – zweryfikuj przed produkcją.

## Webhooki i integracje

| Integracja | Adres / ustawienie |
|---|---|
| RevenueCat → webhook | `POST https://api…/v1/billing/revenuecat/webhook`, nagłówek Authorization = `REVENUECAT_WEBHOOK_AUTH` |
| Universal links | `apple-app-site-association` i `assetlinks.json` na `PUBLIC_APP_URL` dla ścieżek `/verify-email`, `/reset-password` |
| Push | Expo Push Service (projekt EAS, `EAS_PROJECT_ID`); klucze APNs/FCM w EAS |

## Monitoring i logi

* Logi strukturalne JSON (pino) na stdout z `requestId`; nagłówki autoryzacji i hasła są redagowane.
* Błędy 5xx, nieudane generowania i rendery trafiają do tabeli `ErrorEvent` (panel admina → Errors, 90 dni retencji).
* `GET /v1/health` – stan bazy, Redis, FFmpeg i konfiguracji dostawców (do health-checków load balancera).
* Kolejki: liczniki oczekujących/aktywnych/nieudanych w panelu admina; rekomendowany alert na `failed` i czas oczekiwania.
* Zalecane: zewnętrzny APM (np. Sentry/Datadog) podpięty do logów; budżety dostawców ustawione w panelu (alerty budżetowe idą e-mailem do kont SUPER_ADMIN – wymaga działającego SMTP).

## Kopie zapasowe i retencja

* PostgreSQL: PITR po stronie dostawcy bazy.
* Storage: pliki użytkowników są z założenia tymczasowe (retencja wg planu) – kopie zapasowe nie są wymagane, ale wersjonowanie bucketu ułatwia odzyskanie po błędzie.
* Retencja uruchamiana codziennie o 03:17 UTC w workerze (`RetentionService`).
