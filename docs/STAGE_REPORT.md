# Raport z realizacji etapów

Stan na koniec pierwszej iteracji. Zrzuty ekranu: `docs/screenshots/`. Dowody testów (audio, wideo, raport WER): `docs/evidence/`.

## Etap 1 — Analiza ✅
* Środowisko: Node 22, pnpm 10, PostgreSQL 16, Redis 7, FFmpeg z libass; dostęp do ElevenLabs.
* Architektura i decyzje: `docs/ARCHITECTURE.md`. Dostawcy TTS, porównanie, koszty, rentowność planów: `docs/TTS_PROVIDERS.md`.
* Dobór głosów: natywni lektorzy PL i UA z biblioteki ElevenLabs (nie głosy angielskie mówiące po polsku), EN w wariantach US i GB.

## Etap 2 — Design ✅
* System projektowy (ciemny, czarno-grafitowy, akcenty srebrne i fioletowe, zaokrąglone karty, Inter): `apps/mobile/src/theme`, komponenty `apps/mobile/src/components/ui.tsx`; panel admina w tym samym stylu.

## Etap 3 — Backend ✅
Baza (Prisma, 20 modeli), autoryzacja (e-mail/hasło, Google, Apple, weryfikacja e-mail, reset hasła, rotacja sesji), profile, RODO, projekty z autosave i kontrolą wersji, media z walidacją ffprobe, biblioteka teł i stylów, warstwa dostawców TTS (ElevenLabs/Google/Azure/OpenAI) z fallbackiem, forced alignment, kolejki z priorytetami i ponowieniami, render FFmpeg, kredyty oparte na koszcie, RevenueCat, powiadomienia push, rate limiting, audyt, retencja, health.

## Etap 4 — Mobile ✅ (zweryfikowane na web, nie na urządzeniach)
Mapowanie wymaganych ekranów na pliki (`apps/mobile/src/app`):

| # | Ekran | Plik |
|---|---|---|
| 1 | Splash Screen | `index.tsx` |
| 2 | Onboarding | `onboarding.tsx` |
| 3 | Logowanie | `(auth)/sign-in.tsx` |
| 4 | Rejestracja | `(auth)/sign-up.tsx` |
| 5 | Reset hasła | `(auth)/forgot-password.tsx`, `(auth)/reset-password.tsx` (+ `verify-email.tsx`) |
| 6 | Dashboard | `(tabs)/index.tsx` |
| 7 | Text Editor | `(tabs)/create.tsx` |
| 8 | Language Selector | `language.tsx` |
| 9 | Voice Library | `voices/index.tsx` |
| 10 | Voice Preview | `voices/[id].tsx` |
| 11 | Audio Player | `player/[jobId].tsx` |
| 12 | Subtitle Editor | `studio/[projectId]/subtitles.tsx` |
| 13 | Video Background Selector | `studio/[projectId]/background.tsx` |
| 14 | Video Editor | `studio/[projectId]/index.tsx` |
| 15 | Timeline Editor | `studio/[projectId]/timeline.tsx` |
| 16 | Export Settings | `studio/[projectId]/export.tsx` |
| 17 | Export Progress | `export/[renderId].tsx` |
| 18 | Project History | `(tabs)/projects.tsx` |
| 19 | User Profile | `(tabs)/profile.tsx` |
| 20 | Subscription Plans | `subscription.tsx` |
| 21 | Settings | `settings.tsx` |
| 22 | Admin Dashboard | `admin.tsx` (+ pełny panel web `apps/admin`) |
| + | Słownik wymowy, Video Studio (zakładka) | `pronunciation.tsx`, `(tabs)/studio.tsx` |

Edytor TTS realizuje wszystkie 14 punktów sekcji IV (w tym licznik znaków, szacowany czas i zużycie limitu, odsłuch fragmentu, pauzy, poprawki wymowy, regulacje dostępne tylko gdy dostawca je obsługuje).

## Etap 5 — Video Studio ✅
Własne zdjęcia/wideo, biblioteka teł (6 generowanych proceduralnie, bez praw autorskich osób trzecich), kolor, dopasowanie/wypełnienie, zoom i kadrowanie gestem, animacje tła (zoom-in/out, panorama), przyciemnienie/rozmycie, logo (pozycja, rozmiar, krycie, czas), muzyka (głośność, fade, ducking), 4 formaty (9:16, 16:9, 1:1, 4:5), MP4 H.264/AAC 720p/1080p, 30/60 FPS (60 tylko gdy źródło pozwala), napisy z prawdziwych znaczników słów, 8 stylów karaoke z pełną personalizacją, edycja słów i czasów, podgląd w czasie rzeczywistym z osią czasu, eksport w tle z powiadomieniem.

## Etap 6 — Admin ✅
Panel web: dashboard (użytkownicy, generowania, koszt API, szacowane MRR i marża, kolejki), użytkownicy (wyszukiwanie, filtry, blokada/odblokowanie, role, plany, limity kredytów, historia), plany i limity (z kontrolą marży w najgorszym przypadku), dostawcy TTS (włączenie, priorytet i model per język, ceny, budżety), głosy (włączanie, tier, dodawanie, próbki), Quality lab (porównanie głosów/modeli, ślepe odsłuchy, WER, ranking per język), zużycie i koszty, błędy, dziennik audytu, biblioteka teł, style napisów. Uprawnienia egzekwowane na serwerze; operacje logowane w audycie.

## Etap 7 — Testy ✅ (z ograniczeniami)
114 testów automatycznych + 4 testy na żywo, wszystkie przechodzą; przejście E2E przez aplikację mobilną (web) i panel. Szczegóły i lista tego, czego nie dało się przetestować: `docs/TESTING.md`.

## Etap 8 — Release 🟡 przygotowane, niewykonane
Konfiguracja produkcyjna z walidacją, Dockerfile + docker-compose, CI (GitHub Actions), `eas.json`, `app.config.ts` (uprawnienia, deep linki, privacy manifest), instrukcje sklepów: `docs/RELEASE.md`, `docs/DEPLOYMENT.md`, projekt polityki prywatności: `docs/PRIVACY_POLICY.md`.

## Poprawki po przeglądzie (28.11.2026)

1. **Dźwięk w trybie cichym iOS** – sesja audio ustawiana przy starcie (`playsInSilentMode`), więc podgląd głosu i odtwarzacz grają mimo przełącznika wyciszenia.
2. **Kody 6-cyfrowe + strony linków** – e-maile zawierają kod i link; aplikacja przyjmuje kod (auto-wysyłka, autouzupełnianie), link otwiera stronę API `/v1/links/*` działającą w każdej przeglądarce. Limit 5 prób na kod, kody przechowywane jako HMAC. Testy: auth e2e 20/20 + przepływ w Playwright.
3. **Egzekwowanie budżetu dostawców** – twardy limit miesięczny z uwzględnieniem kolejki, automatyczne przełączenie na innego dostawcę, e-mail do SUPER_ADMIN przy 80%/100%, ostrzeżenia w panelu. Test e2e.
4. **Tłumaczenia** – brakujące etykiety, nazwy animacji/pozycji, etykiety dostępności i komunikaty błędów (w tym walidacja formularzy i błędy zadań) w PL/UK/EN; skrypt `pnpm --filter @vox/mobile check:i18n` w CI pilnuje kompletności kluczy.

## Znane problemy / ograniczenia

1. **Brak testów na fizycznych urządzeniach i buildów EAS** (zakupy, Google/Apple Sign-In, push, zapis do galerii) – wymagają kont deweloperskich i urządzeń.
2. Obrazy Docker nie zostały zbudowane (brak demona w środowisku).
3. Oś czasu edytuje parametry ścieżek (opóźnienie, głośność, fade, okno logo, start wideo) – nie ma przeciągania klipów po osi.
4. Kadrowanie tła: gest przesunięcia + zoom (oraz przycinanie zdjęć w systemowym pickerze); prostokątny crop jest obsługiwany przez renderer i schemat, ale nie ma jeszcze osobnego UI.
5. Podgląd muzyki w aplikacji nie symuluje duckingu (eksport go stosuje).
6. Na web (podgląd deweloperski) zatrzymane tło wideo pokazuje pierwszą klatkę.
7. Ceny dostawców w seedzie są orientacyjne – ustaw własne w panelu.
8. Monitoring: logi JSON + tabela błędów w panelu; brak gotowej integracji z Sentry/APM.
9. Brak formularza zgłaszania nadużyć treści AI (zalecane przez Google Play).
10. Odczyt liczb/dat zależy od normalizacji modelu (ElevenLabs radzi sobie poprawnie w testach PL/UA/EN).

## Kolejne zadania (rekomendowana kolejność)

1. Konta: Apple Developer, Google Play, EAS, RevenueCat, OAuth Google; build deweloperski i testy na urządzeniach (iOS + Android).
2. Klucze Google/Azure i porównanie w Quality lab dla PL/UA/EN; ewentualne włączenie alternatywnych głosów.
3. Zakupy w sandboxie + webhook RevenueCat na stagingu.
4. (Opcjonalnie) Universal Links / App Links: `apple-app-site-association` / `assetlinks.json` na domenie – linki e-mail działają już bez tego przez strony API.
5. Sentry (API + mobile), alerty kolejek.
6. UI prostokątnego kadrowania, przeciąganie elementów na osi czasu, symulacja duckingu w podglądzie.
7. Formularz zgłaszania nadużyć, weryfikacja prawna polityki prywatności i regulaminu.
8. Testy obciążeniowe renderu i skalowanie workerów.
