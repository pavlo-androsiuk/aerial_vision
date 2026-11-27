# Polityka prywatności VOX STUDIO AI — PROJEKT

> **To jest projekt przygotowany przez zespół techniczny na podstawie faktycznego działania aplikacji. Przed publikacją musi go zweryfikować prawnik** (w tym uzupełnić dane administratora, podstawy prawne i ewentualnego inspektora ochrony danych).

## 1. Administrator danych
[Nazwa firmy, adres, NIP/KRS, e-mail kontaktowy w sprawach danych osobowych]

## 2. Jakie dane przetwarzamy

| Kategoria | Przykłady | Cel | Podstawa (RODO) |
|---|---|---|---|
| Dane konta | e-mail, nazwa, nazwa użytkownika, zdjęcie profilowe, hash hasła (argon2id), identyfikatory Google/Apple | założenie i obsługa konta | art. 6 ust. 1 lit. b |
| Treści użytkownika | wpisywane teksty, słownik wymowy, wygenerowane nagrania, przesłane zdjęcia/wideo/muzyka/logo, wyeksportowane filmy | świadczenie usługi | art. 6 ust. 1 lit. b |
| Dane rozliczeniowe | plan, status subskrypcji, identyfikator produktu (bez danych kart – płatności obsługują Apple/Google) | subskrypcje | art. 6 ust. 1 lit. b i c |
| Dane techniczne | adres IP (logi, rejestr zgód, ochrona przed nadużyciami), token powiadomień push, platforma urządzenia, logi błędów | bezpieczeństwo, powiadomienia, diagnostyka | art. 6 ust. 1 lit. f |
| Zgody | akceptacja regulaminu/polityki, zgoda marketingowa – z datą, wersją i IP | rozliczalność | art. 7 ust. 1 |

## 3. Odbiorcy (podmioty przetwarzające)
* Dostawcy syntezy mowy: ElevenLabs (oraz – jeśli włączeni – Google Cloud, Microsoft Azure, OpenAI): otrzymują wyłącznie tekst do odczytania i parametry głosu; ElevenLabs także wygenerowane audio do wyrównania napisów.
* Hosting bazy danych, przechowywanie plików (S3-compatible), poczta e-mail (SMTP), Expo (powiadomienia push), RevenueCat (stan subskrypcji), Apple/Google (logowanie, płatności).
* [Uzupełnić: lokalizacje serwerów, mechanizmy transferu poza EOG – standardowe klauzule umowne].

## 4. Okres przechowywania
* Wygenerowane nagrania i filmy: FREE 7 dni, PRO 90 dni, BUSINESS 365 dni od utworzenia (automatyczne usuwanie).
* Konto i projekty: do usunięcia konta przez użytkownika.
* Nieaktywne konta z niepotwierdzonym e-mailem: 30 dni.
* Logi błędów: 90 dni; tokeny sesji: do wygaśnięcia (maks. 30 dni).

## 5. Prawa użytkownika
Dostęp i przenoszenie danych (Ustawienia → „Pobierz moje dane” – plik JSON z linkami do plików), sprostowanie (Profil), usunięcie (Ustawienia → „Usuń konto” – natychmiastowe trwałe usunięcie konta, projektów i plików), ograniczenie, sprzeciw, cofnięcie zgody marketingowej (Ustawienia), skarga do Prezesa UODO.

## 6. Bezpieczeństwo
Szyfrowanie transmisji (HTTPS), hasła haszowane argon2id, tokeny w Keychain/Keystore, prywatne magazyny plików z wygasającymi linkami, kontrola dostępu po stronie serwera, dziennik audytu operacji administracyjnych, ograniczanie liczby żądań.

## 7. Profilowanie i śledzenie
Nie stosujemy reklam ani śledzenia między aplikacjami. Nie podejmujemy decyzji wywołujących skutki prawne wyłącznie w sposób zautomatyzowany.

## 8. Treści generowane przez AI
Nagrania są syntezą mowy. Użytkownik odpowiada za posiadanie praw do tekstów i przesyłanych materiałów; zabronione jest podszywanie się pod inne osoby.
