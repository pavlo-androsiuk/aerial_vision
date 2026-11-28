# Testy

## Jak uruchomić

```bash
pnpm --filter @vox/shared test                      # rdzeń (vitest)
cd apps/api && npx jest --runInBand                 # API: unit + e2e (wymaga PostgreSQL + Redis + FFmpeg)
RUN_LIVE_TTS=1 ELEVENLABS_API_KEY=… npx jest test/live   # na żywo z ElevenLabs (~600 znaków kredytu)
pnpm --filter @vox/admin build                      # typy + build panelu
cd apps/mobile && npx tsc --noEmit && npx expo-doctor && npx expo export --platform web
```

Testy e2e używają osobnej bazy (`vox_test`), osobnej bazy Redis (`/1`) i katalogu `test-artifacts`. Zamiast płatnego dostawcy używają dublera, który generuje prawdziwy plik MP3 (FFmpeg) i znaczniki znaków – cała reszta potoku (chunking, mapowanie znaczników, konkatenacja, storage, render FFmpeg) działa naprawdę.

## Wyniki (ostatnie uruchomienie)

| Zestaw | Wynik | Zakres |
|---|---|---|
| `packages/shared` | **53/53** | wykrywanie języka PL/UA/EN/RU i fragmentów mieszanych; znaczniki pauz/wyróżnień/nadpisań; słownik wymowy (frazy, grupy); skróty nieodmienne; mapowanie na znaki dostawcy z XML-escape; chunking; schematy kodu 6-cyfrowego (link **albo** e-mail + kod); **mapowanie prawdziwej odpowiedzi ElevenLabs** (fixture) na słowa; dopasowanie słów z forced alignment z brakami; estymacja; paginacja (linie, zdania, tryb pojedynczych słów, ciągłość); aktywne słowo w czasie; 8 presetów; skalowanie układu; ASS (kolory, czas, escape, ramka, tło, słowa kluczowe); SRT/VTT; schematy; kredyty i rentowność planów |
| API unit | **18/18** | graf filtrów FFmpeg (kolor, zdjęcie z zoom/Ken Burns/kadrowaniem, pętla wideo, panorama, muzyka z duckingiem, logo, znak wodny, escape), adaptery ElevenLabs/Google/Azure (format żądań, SSML marks, błędy ponawialne), WER, walidacja konfiguracji produkcyjnej |
| API e2e – auth | **20/20** | rejestracja ze zgodami, e-mail weryfikacyjny w języku użytkownika, **6-cyfrowe kody** (weryfikacja i reset kodem, blokada po 5 błędnych próbach, nowy kod po ponownym wysłaniu, brak ujawniania istnienia konta), **strony linków e-mail** `/v1/links/*` (weryfikacja w przeglądarce, formularz nowego hasła, wykorzystany link w języku użytkownika), logowanie, rotacja refresh tokenów z wykryciem ponownego użycia, wylogowanie, reset hasła (jednorazowy, unieważnia sesje), zmiana hasła, odrzucanie fałszywych tokenów (także Apple), natychmiastowa blokada konta, RBAC (USER/ADMIN/SUPER_ADMIN), rate limiting logowania |
| API e2e – studio | **16/16** | analiza tekstu, wymóg weryfikacji e-mail, generowanie ze znacznikami zgodnymi z oryginalnym tekstem (słownik, pauzy, chunking), podpisane URL-e (Range, podrobiony podpis → 403), idempotencja, limity planu (tier głosu, długość), **atomowy limit kredytów przy współbieżnych żądaniach**, zwrot kredytów przy błędzie + ponowienie, fallback dostawcy, **izolacja danych między użytkownikami**, walidacja plików po zawartości, autosave z kontrolą wersji, limit projektów, **render MP4**: FREE 720p ze znakiem wodnym, PRO 1080p 4:5 ze zdjęciem/logo/muzyką/edycją napisów (sprawdzone ffprobe: H.264 1080×1350 30 fps yuv420p, AAC 48 kHz, długość = audio + 0,6 s), BUSINESS 60→30 FPS dla materiału 25 FPS + SRT/VTT |
| API e2e – platforma | **14/14** | **budżet dostawcy** (e-mail do SUPER_ADMIN przy 80% i 100% – jednorazowo w miesiącu, wpis audytu i błąd w panelu, blokada generowania/próbek 503 po przekroczeniu, flagi w statystykach, wznowienie po zmianie budżetu), webhook RevenueCat (autoryzacja, upgrade, idempotencja, wygaśnięcie, plan nadany przez admina nie jest nadpisywany), katalog planów, statystyki/zużycie/dostawcy, wyszukiwanie użytkowników i nadawanie planów z audytem, zmiany cen/limitów i wyłączanie głosów (SUPER_ADMIN), walidacja stylów napisów, ocena jakości głosów i ranking, podgląd błędów, eksport danych RODO, usunięcie konta z plikami, retencja, health |
| Live (ElevenLabs) | **4/4** | wymowa PL/UA/EN/mieszany, WER 0.00–0.09, forced alignment ±29–43 ms – szczegóły w `TTS_PROVIDERS.md` |
| Mobile | typy OK, `check:i18n` (367 kluczy PL/UK/EN), `expo-doctor` 20/20, eksport web OK | przejście przez wszystkie ekrany w Playwright (viewport iPhone) na wersji web podłączonej do prawdziwego API: onboarding, logowanie, edytor, wykrywanie niezgodności języka, biblioteka i podgląd głosu, generowanie (prawdziwe ElevenLabs), odtwarzacz z napisami, edytor wideo z podglądem karaoke, napisy, tło, oś czasu, eksport → gotowe MP4, projekty, profil, plany, ustawienia, panel admina – bez błędów w konsoli; osobno przepływ kodów: walidacja formularza po polsku, zły kod → komunikat, poprawny kod (auto-wysyłka po 6. cyfrze) → e-mail potwierdzony, reset hasła kodem → logowanie nowym hasłem |
| Panel admina | typy + build OK | zrzuty wszystkich stron w Playwright bez błędów konsoli |

## Czego nie przetestowano (uczciwie)

* **Fizyczne urządzenia iOS/Android i natywne buildy EAS** – środowisko budowy nie ma Xcode/emulatorów. Natywne moduły (zakupy RevenueCat, Google/Apple Sign-In, push, zapis do galerii, odtwarzanie wideo w VideoView) są zaimplementowane wg dokumentacji SDK 58, ale wymagają testu na urządzeniach.
* **Zakupy w sandboxie App Store / Play** – logika serwera (webhook, synchronizacja, mapowanie uprawnień) jest przetestowana; sam przepływ zakupu wymaga kont sklepów.
* **Dostawcy Google, Azure, OpenAI** – testy jednostkowe formatu żądań/odpowiedzi; brak kluczy do testów na żywo.
* **Obrazy Docker** – brak demona Dockera w środowisku budowy.
* **Wydajność pod obciążeniem** – nie wykonano testów obciążeniowych; render 8–10 s materiału 1080p trwa ~2–3 s na 4 vCPU.
* Na wersji **web** (tylko podgląd deweloperski) zatrzymany podgląd tła wideo pokazuje pierwszą klatkę zamiast plakatu.
