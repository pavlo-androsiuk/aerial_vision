# Publikacja w App Store i Google Play

Aplikacja jest budowana przez **EAS** (Expo Application Services) – katalogi `ios/` i `android/` są generowane (Continuous Native Generation), nie edytuj ich ręcznie. Konfiguracja: `apps/mobile/app.config.ts`, `apps/mobile/eas.json`.

## 1. Konta i identyfikatory

| Co | Gdzie | Wartość w projekcie |
|---|---|---|
| Apple Developer Program | developer.apple.com | Bundle ID `ai.voxstudio.app` (`IOS_BUNDLE_ID`) |
| Google Play Console | play.google.com/console | Package `ai.voxstudio.app` (`ANDROID_PACKAGE`) |
| Expo / EAS | expo.dev | `EAS_PROJECT_ID` (`npx eas-cli@latest init`) |
| RevenueCat | app.revenuecat.com | entitlements `pro`, `business` (zgodne z `Plan.revenueCatEntitlement`) |
| Google Sign-In | Google Cloud Console → OAuth | Web client ID (audience na serwerze), iOS client ID + `GOOGLE_IOS_URL_SCHEME`, Android (SHA-1 z EAS) |
| Sign in with Apple | Apple Developer → Identifiers → Capability | `APPLE_AUDIENCES=ai.voxstudio.app` na serwerze |

## 2. Subskrypcje

1. App Store Connect: grupa subskrypcji z produktami np. `vox_pro_monthly`, `vox_business_monthly` (identyfikatory produktów powinny zawierać `pro` / `business` – ekran planów dopasowuje pakiety po nazwie).
2. Google Play: produkty subskrypcyjne o tych samych identyfikatorach.
3. RevenueCat: dodaj produkty, entitlements `pro` i `business`, offering „default” z pakietami; klucze publiczne SDK → `EXPO_PUBLIC_REVENUECAT_IOS_KEY` / `ANDROID_KEY`; secret key → `REVENUECAT_API_KEY` (serwer); webhook → `/v1/billing/revenuecat/webhook` z nagłówkiem `REVENUECAT_WEBHOOK_AUTH`.
4. Serwer nigdy nie ufa aplikacji: po zakupie aplikacja wywołuje `/v1/billing/sync`, a serwer weryfikuje uprawnienia w REST API RevenueCat (`app_user_id` = ID użytkownika VOX).

## 3. Budowanie

```bash
cd apps/mobile
cp .env.example .env               # wartości publiczne
npx eas-cli@latest build --profile development --platform all   # build deweloperski (wymagany: natywne moduły – zakupy, Google Sign-In)
npx eas-cli@latest build --profile production --platform ios
npx eas-cli@latest build --profile production --platform android
npx eas-cli@latest submit --profile production --platform ios
npx eas-cli@latest submit --profile production --platform android
```

Expo Go nie zawiera modułów `react-native-purchases` i Google Sign-In – aplikacja wykrywa to i pokazuje odpowiedni komunikat, ale do testów zakupów potrzebny jest build deweloperski.

## 4. Wymogi sklepów – lista kontrolna

**Apple**
- [x] Sign in with Apple obok logowania Google (wytyczna 4.8) – zaimplementowane.
- [x] Usunięcie konta w aplikacji (5.1.1(v)) – Ustawienia → Usuń konto (usuwa dane i pliki).
- [x] Przywracanie zakupów – ekran Plany → „Przywróć zakupy”.
- [x] Opis automatycznego odnawiania + linki do Regulaminu i Polityki prywatności na paywallu.
- [x] Opisy uprawnień (zdjęcia, zapis do galerii) w `app.config.ts`; mikrofon i kamera nie są używane (zablokowane).
- [x] Privacy manifest (UserDefaults, FileTimestamp) w `app.config.ts`.
- [ ] App Privacy (etykiety prywatności): e-mail, imię, identyfikator użytkownika, zakupy, treści użytkownika (teksty, audio, wideo), dane diagnostyczne – „powiązane z użytkownikiem”, nie do śledzenia.
- [ ] Konto demo dla recenzenta (z planem PRO nadanym w panelu admina) + notatka, że generowanie wymaga połączenia z internetem.
- [ ] Treści AI: w opisie zaznacz, że głos jest syntetyczny; dostawcy TTS w polityce prywatności.

**Google Play**
- [x] Usuwanie konta w aplikacji; dodatkowo wymagany **adres WWW** do żądania usunięcia konta (formularz Data safety).
- [ ] Formularz Data safety (jak wyżej), szyfrowanie w tranzycie: tak; możliwość usunięcia danych: tak.
- [ ] Polityka treści generowanych przez AI: mechanizm zgłaszania nadużyć (zalecane dodać formularz zgłoszeń w Ustawieniach – patrz STAGE_REPORT, kolejne zadania).
- [x] Android 13+ uprawnienia granularne (zdjęcia/wideo) – skonfigurowane w pluginie `expo-media-library`.

## 5. Linki weryfikacji e-mail i resetu hasła

Każdy e-mail (weryfikacja, reset) zawiera **6-cyfrowy kod** i **link**:
* **Kod** wpisuje się w aplikacji (ekrany „Potwierdź e-mail” i „Reset hasła”; autouzupełnianie kodu na iOS/Android). Kod jest ważny 48 h (weryfikacja) / 60 min (reset), przechowywany jako HMAC, po 5 błędnych próbach przestaje działać (trzeba wysłać nowy).
* **Link** prowadzi do strony serwowanej przez API: `PUBLIC_API_URL/v1/links/verify-email?token=…` i `/v1/links/reset-password?token=…` (PL/UK/EN, bez JavaScriptu). Weryfikacja wymaga kliknięcia przycisku (skanery poczty nie zużyją linku), reset pokazuje formularz nowego hasła. Strona ma też przycisk „Otwórz aplikację” (`voxstudio://…`).
* Nie trzeba więc stawiać osobnej strony dla linków. Opcjonalnie (Universal Links / App Links, aby link od razu otwierał aplikację): `associatedDomains` + `apple-app-site-association` (iOS) oraz `intentFilters` z `autoVerify` + `assetlinks.json` (Android) – konfiguracja w `app.config.ts` jest gotowa.
