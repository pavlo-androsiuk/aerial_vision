# Dostawcy TTS, jakość głosów i koszty

## Założenie

Nie zakładamy, że jeden dostawca jest najlepszy we wszystkich językach. Dlatego:

1. Każdy dostawca ma adapter za wspólnym interfejsem (`apps/api/src/tts/providers`), wymiana nie wymaga zmian w aplikacji.
2. Priorytet dostawcy i **model ustawiane są osobno dla każdego języka** (panel admina → *TTS providers*).
3. **Quality lab** (panel admina) porównuje dowolne głosy/modele na tym samym tekście testowym: ślepe odsłuchy z oceną 1–5, zrozumiałość mierzona transkrypcją z powrotem do tekstu (WER), opóźnienie, koszt i rodzaj znaczników czasu. Ranking per język decyduje, które głosy włączyć.
4. Gdy dostawca głosu jest niedostępny, system automatycznie wybiera odpowiednik u innego dostawcy (ten sam język/akcent, płeć, profil).

## Porównanie dostawców (stan wiedzy przy budowie; zweryfikuj przed produkcją)

| | ElevenLabs | Google Cloud TTS | Azure AI Speech | OpenAI TTS |
|---|---|---|---|---|
| Natywne głosy PL | Tak – duża biblioteka natywnych lektorów | Tak (WaveNet/Neural2/Chirp 3 HD) | Tak (Zofia, Agnieszka, Marek) | Nie – głosy wielojęzyczne, ryzyko akcentu |
| Natywne głosy UA | Tak – wielu natywnych lektorów | Ograniczony wybór (historycznie głównie żeński) | Tak (Polina, Ostap) | Nie |
| EN US / GB | Tak | Tak | Tak | Tak (bez wyboru akcentu przez głos) |
| Znaczniki słów | **Natywne, znakowe** (`/with-timestamps`) | Natywne przez SSML `<mark>` (nie dla Chirp HD) | Brak w REST → forced alignment | Brak → forced alignment |
| Blokada języka | `language_code` | głos per locale | `xml:lang` | instrukcja w prompt (model `gpt-4o-mini-tts`) |
| Pauzy | `<break>` (≤ 3 s, dzielone automatycznie) | SSML | SSML | brak |
| Tempo / wysokość / ekspresja | tempo 0.7–1.2, stabilność, styl | tempo, wysokość | tempo, wysokość, style | tempo |
| Status w seedzie | **włączony** (28 głosów) | wyłączony (brak klucza) | wyłączony (brak klucza) | wyłączony |

**Decyzja startowa:** ElevenLabs (model `eleven_multilingual_v2`) dla wszystkich trzech języków – jedyny przetestowany na żywo w tym środowisku, z natywnymi lektorami PL/UA i dokładnymi znacznikami. Głosy Azure/Google/OpenAI są zaseedowane jako **wyłączone alternatywy** – po dodaniu kluczy uruchom porównanie w Quality lab i włącz te, które wygrają w danym języku.

## Biblioteka głosów (seed)

Dla każdego języka 6 profili: kobieta/mężczyzna × dziennikarski / naturalny-spokojny / dynamiczny-reklamowy. Dla angielskiego osobno **American** i **British** (12 głosów). Głosy PL/UA to natywni lektorzy z biblioteki ElevenLabs (wybrani wg języka, płci, zastosowania i popularności), nie głosy angielskie mówiące po polsku. Dodatkowo 4 głosy *Studio* (model ekspresyjny `eleven_v3`, tier premium, plan BUSINESS).

| Tier | Plan | Głosy |
|---|---|---|
| basic | FREE+ | profil „naturalny, spokojny” (K/M) w każdym języku/akcencie |
| standard | PRO+ | wszystkie 6 profili |
| premium | BUSINESS | warianty ekspresyjne `eleven_v3` |

## Wyniki testu wymowy na żywo (ElevenLabs, `eleven_multilingual_v2`)

Test: `apps/api/test/live/pronunciation.live.test.ts`. Każdy tekst → synteza → transkrypcja ElevenLabs Scribe → WER (liczby i skróty mogą być odczytane słownie) + porównanie forced alignment z natywnymi znacznikami. Audio do odsłuchu: `docs/evidence/*.mp3`, raport: `docs/evidence/live-pronunciation-report.json`.

| Test | Głos | WER | Odchyłka forced alignment | Uwagi |
|---|---|---|---|---|
| PL: diakrytyki, data, godzina, skróty, nazwy (Wiśniewski, Łódź, Gdańsk, Matejko) | Magdalena | 0.091 | 29 ms | Model sam odmienił „12 maja 2026 r. o godz. 14:30 prof.” → „dwunastego maja dwa tysiące dwudziestego szóstego roku o godzinie czternastej trzydzieści profesor”. Różnica WER tylko w zapisie STT („Za żółć”). |
| UA: cyrylica, апостроф, Ґ/Ї, liczby | Віра | 0.053 | 43 ms | STT zapisał „Ґрицем” jako „Грицем” (rzadka litera; wymowy nie da się rozstrzygnąć automatycznie – do odsłuchu). |
| EN-GB: nazwy (Siobhan O'Neill, Joaquin Phoenix, Worcester), liczby | George | 0.045 | 33 ms | „3 March” przeczytane po brytyjsku „the 3rd of March”. |
| PL z angielskimi markami (iPhone, Google Maps) | Adam | 0.000 | 34 ms | Brak mieszania akcentów w transkrypcji. |

Wnioski:
* Rozwijanie skrótów odmiennych (godz., prof., ul., tys.) zostało **celowo wyłączone** – model odmienia je poprawnie gramatycznie, a sztywne rozwinięcie dawało błędy („o godzina”). Rozwijane są tylko formy nieodmienne (`np.`, `itd.`, `tzn.`, `r.` po liczbie, `e.g.`, `Dr.` …).
* Forced alignment (fallback dla dostawców bez znaczników) odbiega od natywnych znaczników średnio o ~30–45 ms – poniżej długości jednej klatki przy 24 FPS, więc napisy pozostają zsynchronizowane.
* Automatyczna metryka nie zastępuje ucha: ostateczną ocenę naturalności dają odsłuchy w Quality lab.

## Koszty i limity

Ceny w seedzie (USD za 1 mln znaków) – **orientacyjne, do weryfikacji z własną umową** (panel admina → Providers):

| Dostawca / model | USD / 1M znaków | Mnożnik kredytów |
|---|---|---|
| ElevenLabs Multilingual v2 / v3 | 165 (poziom ~Scale; Creator/Pro drożej, Business taniej) | 1.0 |
| ElevenLabs Flash / Turbo v2.5 | 82.5 | 0.5 |
| Google WaveNet / Neural2 | 16 | 0.25 |
| Google Chirp 3 HD | 30 | 0.3 |
| Azure Neural | 16 | 0.25 |
| OpenAI gpt-4o-mini-tts | ~15 | 0.25 |

**Kredyty** = znaki × mnożnik modelu, więc limit śledzi rzeczywisty koszt dostawcy. Najgorszy przypadek (wszystkie kredyty na ElevenLabs v2 po 165 USD/1M), opłata sklepu 30%:

| Plan | Kredyty / mies. | Cena (sugestia) | Netto po sklepie | Maks. koszt TTS | Marża w najgorszym przypadku |
|---|---|---|---|---|---|
| FREE | 3 000 | 0 | 0 | 0.50 USD | –0.50 USD (koszt pozyskania) |
| PRO | 40 000 | 9.99 USD | 6.99 USD | 6.60 USD | +0.39 USD |
| BUSINESS | 150 000 | 39.99 USD | 27.99 USD | 24.75 USD | +3.24 USD |

Test `schemas.test.ts` pilnuje, by żaden płatny plan nie tracił w najgorszym przypadku. Typowe wykorzystanie jest znacznie niższe niż 100%; w programie Small Business (15% prowizji) marża rośnie. Żaden plan nie obiecuje nieograniczonego generowania. Dodatkowe limity: dzienna liczba generowań (FREE 5), znaki na nagranie (1 000 / 5 000 / 20 000), minuty eksportu wideo (3 / 60 / 300), rozmiar plików.

Panel admina pokazuje koszt dzienny i miesięczny per dostawca, najdroższych użytkowników, szacowane MRR i marżę oraz ostrzeżenie, gdy limity planu przekraczają przychód w najgorszym przypadku. Dla każdego dostawcy można ustawić budżet miesięczny – jest twardym limitem: po jego wyczerpaniu nowe zadania trafiają do innego dostawcy (jeśli ma pasujący głos) albo są odrzucane z 503, a administratorzy dostają e-mail przy 80% i 100%.

## Wymagane konta

| Usługa | Do czego | Konfiguracja |
|---|---|---|
| ElevenLabs | TTS, forced alignment, STT (Quality lab) | `ELEVENLABS_API_KEY` |
| Google Cloud | TTS (opcjonalnie) | klucz API ograniczony do Text-to-Speech → `GOOGLE_TTS_API_KEY` |
| Azure | TTS (opcjonalnie) | zasób Speech → `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` |
| OpenAI | TTS (opcjonalnie) | `OPENAI_API_KEY` |
