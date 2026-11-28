# Architektura VOX STUDIO AI

## Przegląd

```
 iOS / Android (Expo)            Panel admina (React)
        │  HTTPS, JWT                  │  HTTPS, JWT (rola ADMIN / SUPER_ADMIN)
        ▼                              ▼
 ┌────────────────────────── NestJS API (/v1) ──────────────────────────┐
 │ Auth · Users/RODO · Voices · TTS · Projects · Media · Renders ·       │
 │ Billing (RevenueCat) · Admin · Health · Signed files                  │
 └───────┬──────────────┬───────────────┬───────────────┬────────────────┘
         │ Prisma       │ BullMQ        │ S3 / dysk      │ Expo Push
         ▼              ▼               ▼                ▼
   PostgreSQL        Redis ──► Worker (ten sam kod, PROCESS_ROLE=worker)
                                 ├─ kolejka tts: tekst → audio + znaczniki słów
                                 ├─ kolejka render: FFmpeg + libass → MP4
                                 ├─ kolejka evaluation: porównanie głosów (TTS→STT, WER)
                                 └─ cron: retencja plików, czyszczenie tokenów
                                       │
                                       ▼
                    Dostawcy TTS: ElevenLabs · Google · Azure · OpenAI
                    Forced alignment + STT: ElevenLabs
```

## Kluczowe decyzje

| Obszar | Decyzja | Uzasadnienie |
|---|---|---|
| Monorepo | pnpm workspaces, `node-linker=hoisted` | Expo/Metro wymaga płaskiego `node_modules`; jeden pakiet `@vox/shared` dla API, aplikacji i panelu |
| Backend | NestJS **11** (CJS) zamiast 12 (ESM-only) | Stabilny ekosystem (BullMQ, throttler, schedule), łatwa migracja później |
| ORM | Prisma 7 z adapterem `@prisma/adapter-pg` | Bez binarnego silnika zapytań, typy generowane do `src/generated` |
| Autoryzacja | Własna (JWT HS256 15 min + rotowane refresh tokeny, argon2id), Google/Apple ID token weryfikowany po stronie serwera przez JWKS | Pełna kontrola nad rolami, blokadą kont, audytem; brak zależności od Supabase Auth (wymaganie dopuszczało „bezpieczny system autoryzacji”) |
| Kolejki | BullMQ, priorytet wg planu (BUSINESS > PRO > FREE), 3 próby z wykładniczym odczekaniem, błędy trwałe bez ponowień | Generowanie i render nie blokują API ani UI |
| Storage | Abstrakcja: `local` (podpisane HMAC, wygasające URL-e) lub `s3` (AWS S3 / Supabase Storage S3 / R2 / MinIO, presigned URL) | Prywatne buckety, pliki wydawane wyłącznie po sprawdzeniu właściciela |
| Wideo | FFmpeg + libass (ASS), czcionki z pakietów `@expo-google-fonts` (OFL) | Ten sam krój w podglądzie mobilnym i w eksporcie; pełna obsługa polskich znaków i cyrylicy |
| Walidacja | Schematy zod we wspólnym pakiecie | Te same reguły w formularzach aplikacji, panelu i w API |

## Warstwa dostawców TTS

Interfejs `TtsProviderAdapter` (`apps/api/src/tts/providers/provider.types.ts`):

```ts
interface TtsProviderAdapter {
  id: ProviderId; capabilities: ProviderCapabilities;
  isConfigured(): boolean;
  synthesize(req: SynthesisRequest): Promise<{ audio; format; alignment?: chars | words; requestId? }>;
}
```

* **ElevenLabs** – `/with-timestamps` → znaczniki znakowe, `language_code` blokuje język (brak obcego akcentu), łączenie fragmentów (`previous_request_ids`) dla ciągłości intonacji.
* **Google Cloud TTS** – SSML z `<mark/>` przed każdym słowem + `enableTimePointing`.
* **Azure AI Speech** – SSML (`xml:lang`, prosody); brak znaczników w REST → forced alignment.
* **OpenAI** – głosy wielojęzyczne (nienatywne) → domyślnie wyłączone, forced alignment.

Dodanie/wymiana dostawcy = nowy adapter + wpis w `ProviderRegistry`. Ustawienia (włączenie, priorytet per język, model per język, ceny, budżet) są w bazie i edytowane w panelu admina. **Budżet miesięczny jest egzekwowany** (`ProviderBudgetService`): wydatek = zakończone zadania + zadania w kolejce (wycena wg cennika) + próbki Quality lab; przed przyjęciem zadania sprawdzane jest, czy nie przekroczy budżetu – jeśli tak, wybierany jest odpowiednik u innego dostawcy, a gdy go nie ma, API zwraca 503 `PROVIDER_UNAVAILABLE` (bez pobrania kredytów). Przy 80% i 100% SUPER_ADMIN-i dostają e-mail (raz w miesiącu na próg), powstaje wpis w audycie i błąd w panelu. Gdy dostawca głosu jest wyłączony/niedostępny, `findFallbackVoice` wybiera odpowiednik (ten sam język/akcent, płeć, profil) wg priorytetu i oceny jakości.

## Potok TTS → znaczniki słów (`TtsPipelineService`)

1. **Speech script** (`buildSpeechScript`): rozdzielenie tekstu *wyświetlanego* (napisy) i *wymawianego* (dostawca). Słownik wymowy (`WHO → dablju ejcz ou`), nieodmienne skróty (`np. → na przykład`), pauzy `[pause:1.5s]`, wyróżnienia `*słowo*`, nadpisania `{NATO|na-to}`. Każde słowo napisów zna zakres znaków swojej formy mówionej.
2. **Chunking** na granicach zdań (limit per dostawca), bez dzielenia grup słów.
3. **Synteza** fragmentów, zapis audio, `ffprobe` czasu trwania.
4. **Znaczniki**: znakowe (ElevenLabs) → mapowanie na słowa napisów; słowowe (Google / forced alignment / STT) → dopasowanie z tolerancją i interpolacja braków; ostatecznie estymacja **oznaczona jako `ESTIMATED`** (UI pokazuje „ograniczona dokładność synchronizacji”).
5. **Złożenie**: konkatenacja audio, przesunięcie znaczników o rzeczywiste długości fragmentów, normalizacja (monotoniczność, min. czas słowa).

Źródło znaczników jest zapisywane (`PROVIDER` / `FORCED_ALIGNMENT` / `ESTIMATED`) i pokazywane użytkownikowi.

## Napisy: jeden silnik dla podglądu i eksportu

`packages/shared/src/captions`:
* `paginateCaptions` – strony/linie wg szerokości kadru, limitu linii, końca zdania, pauz, maks. czasu strony; zbalansowane łamanie linii.
* `getCaptionFrame` – aktywne słowo w chwili *t* (wyszukiwanie binarne).
* `buildAss` – plik ASS: osobne zdarzenie dla każdego przedziału „aktywne słowo”, więc podświetlenie zmienia się dokładnie na znaczniku słowa; efekty: kolor, skala (pop), ramka (box), podkreślenie, słowa kluczowe, przezroczystość nieaktywnych, tryb „pojawiające się słowa”, animacje wejścia (fade/pop/slide/bounce), cień z rozmyciem.
* `computeCaptionLayout` + zmierzone metryki czcionek (`FONT_METRICS`, fontTools) – rozmiar w ASS przeliczany z metryk Windows, aby podgląd (React Native) i eksport (libass) miały identyczną wielkość.

Aplikacja mobilna (`CaptionOverlay`) renderuje te same strony i linie, skalowane do rozmiaru podglądu, z animacjami Reanimated; zegar odtwarzania odczytuje `player.currentTime` co klatkę.

## Render wideo (`buildRenderArgs`)

Czysta funkcja budująca graf filtrów FFmpeg (testowana jednostkowo): tło kolor/zdjęcie (zoompan: zoom, przesunięcie, Ken Burns, panorama)/wideo (trim, pętla, kadrowanie, panorama), przyciemnienie, rozmycie, logo (skala, krycie, okno czasowe), napisy ASS, znak wodny (FREE), fade in/out, lektor (opóźnienie, głośność), muzyka (fade, ducking `sidechaincompress`), H.264 High + AAC 48 kHz, `+faststart`, postęp z `-progress`.

60 FPS tylko w planie BUSINESS i gdy materiał źródłowy ma ≥ 50 FPS (w przeciwnym razie 30 FPS + komunikat).

## Bezpieczeństwo

* HTTPS wymuszony walidacją konfiguracji produkcyjnej, `helmet`, CORS tylko dla panelu, `trust proxy`.
* Globalny `AuthGuard` (każdy endpoint chroniony, wyjątki `@Public()`), wiersz użytkownika czytany przy każdym żądaniu → blokada/zmiana roli działa natychmiast; `tokenVersion` unieważnia tokeny po zmianie hasła.
* `RolesGuard` po stronie serwera; zmiany ról i cen tylko SUPER_ADMIN; ostatniego SUPER_ADMIN nie można zdegradować; dziennik audytu dla operacji administracyjnych, billingowych i usunięć kont.
* Rate limiting (Redis, per użytkownik/IP) z ostrzejszymi limitami na logowanie, rejestrację, reset hasła, generowanie i eksport.
* Walidacja wejścia (zod), pliki weryfikowane `ffprobe` (nie ufamy typowi MIME), limity rozmiaru per plan, izolacja danych użytkowników testowana e2e.
* Tokeny w aplikacji: Keychain / Keystore (`expo-secure-store`).
* Kredyty rezerwowane atomowo (`UPDATE … WHERE used+reserved+n <= limit`), rozliczane po sukcesie, zwalniane przy błędzie.

## Dane i RODO

Eksport danych (art. 20), usunięcie konta z plikami (art. 17, kaskada w bazie + usunięcie prefiksu w storage + usunięcie subskrybenta RevenueCat), rejestr zgód z wersją i IP, retencja plików wg planu (FREE 7 dni, PRO 90, BUSINESS 365), usuwanie nieaktywnych niezweryfikowanych kont po 30 dniach, czyszczenie wygasłych tokenów, logi błędów 90 dni.
