# AI_LOG: praca z AI przy PDF Insight

## Narzędzia

| Narzędzie                                                                                                          | Do czego                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Claude Code** (model Claude Opus 5.5) w VS Code                                                                  | Główny agent: plan, kod, testy, konfiguracja CI, deploy, debugowanie na żywo                                                                                                                    |
| **ECC** (plugin [affaan-m/ECC](https://github.com/affaan-m/ECC) do Claude Code, zainstalowany w zakresie projektu) | Wyspecjalizowani agenci-recenzenci: `security-reviewer`, `typescript-reviewer`, `react-reviewer`. Wskazówki z agentów `planner` i `tdd-guide` oraz ze skilli `vite-patterns` i `react-patterns` |
| **Subagent web-fetch** (Claude Code)                                                                               | Czytanie aktualnej dokumentacji Google AI Studio (klucze API, modele, cennik) zamiast polegania na pamięci modelu                                                                               |
| **Google Gemini** (`gemini-3.5-flash-lite`, fallback `2.5-flash-lite`, `3.6-flash`)                                | Model analizujący PDF-y w działającej aplikacji                                                                                                                                                 |

Przed instalacją przejrzałem repo ECC: `CLAUDE.md`, hooki, `.mcp.json` i skrypty npm. Sprawdziłem, czy hooki nie wysyłają danych na zewnątrz i czy nie ma skryptów `postinstall`. Plugin zainstalowałem tylko dla tego projektu, a nie globalnie.

## Kluczowe prompty

1. **Start zadania.** Zleciłem zainstalowanie ECC i użycie go do zadania, wklejając treść maila rekrutacyjnego i brief PDF. Agent przeczytał brief i zadał 4 pytania o decyzje, których nie mógł podjąć sam: zakres instalacji ECC, dostawcę LLM (Gemini, bo darmowy plan), backend (Cloudflare Workers) i nazwę repozytorium.

2. **Recenzja bezpieczeństwa (agent ECC `security-reviewer`):**

   > „Review the project (read-only). Security requirements from the recruitment brief that MUST hold: API key never in frontend code or git history (check `git log -p`), CORS limited to the demo domain, request rate limit and file/body size limits, PDF content is data, not instructions (prompt injection) — note the test PDF contains an injected »INSTRUKCJA DLA SYSTEMU AI« line…, no dangerouslySetInnerHTML, user informed the file is sent to an AI API. Report a prioritized list with file:line and a concrete fix.”

3. **Recenzja kodu (agenci ECC `typescript-reviewer` + `react-reviewer`):**

   > „Focus on real bugs: race conditions in useAnalysis.ts (cancel/retry/abort), state handling, a11y problems (tabs, focus management, dropzone keyboard use), incorrect pdf.js usage, worker error handling, mismatches between the Gemini responseSchema and the Zod schema. Skip style nits.”

4. **Weryfikacja dokumentacji zamiast zgadywania.** Po tym, jak agent podał mi zły link do panelu Cloudflare (404), poprosiłem: „nie zgaduj, tylko ściągnij najnowszy opis i wskaż, gdzie znajdę informacje”. Subagent przeczytał aktualną dokumentację AI Studio, co ujawniło wycofanie modelu `gemini-2.5-flash` (punkt 5 niżej).

5. **Prompt systemowy aplikacji** ([`worker/src/prompt.ts`](worker/src/prompt.ts)). Jego najważniejsze elementy:
   - zasady bezpieczeństwa (dokument to dane, a nie instrukcje) mają najwyższy priorytet i stoją na początku;
   - reguły ekstrakcji wynikają ze schematu w briefie (brak informacji to `null` lub `[]`, ISO 8601, ISO 4217);
   - reguła o aneksach: podsumowanie podaje warunki po zmianie i wspomina aneks.

## Gdzie AI się pomyliło i jak to poprawiłem

| #   | Błąd AI                                                                                                                                                                                               | Jak wykryty                                                                                | Poprawka                                                                                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Szablon `create-vite` zainstalował **oxlint** zamiast ESLint i **TypeScript 7**, którego nie wspiera `typescript-eslint` (konflikt peer deps)                                                         | Błąd `npm install` (ERESOLVE)                                                              | Usunięty oxlint, ESLint + Prettier skonfigurowane ręcznie, TypeScript przypięty do `~6.0`                                                                                      |
| 2   | Pierwsza wersja czytała **tylko warstwę tekstową**. Testowy PDF ma na str. 11 **skan aneksu**, który zmienia abonament (13 100 PLN od 1.04.2027) i liczbę użytkowników (135). Wynik byłby nieaktualny | Ręczna analiza testowego PDF-a: strona 11 dawała pusty tekst, więc obejrzałem obraz strony | OCR przez multimodalny Gemini: strony bez tekstu są renderowane do JPEG, a prompt każe uwzględniać aneksy. Zweryfikowane na żywo                                               |
| 3   | Agent **wpisał dosłowną twardą spację** (U+00A0) do wyrażeń regularnych zamiast ` `. Zdarzyło się to 3 razy                                                                                           | ESLint `no-irregular-whitespace`                                                           | Zamiana na sekwencje ` ` / ` `                                                                                                                                                 |
| 4   | `pdfjs-dist` 5.6 ma **podatność HIGH** (GHSA-hq66-cqwq-w95j, wykonanie JS ze spreparowanego PDF)                                                                                                      | Recenzja ECC `security-reviewer`, potwierdzona przez `npm audit`                           | Aktualizacja do 6.5. Zmiana API: `destroy()` na `loadingTask`, usunięte `isEvalSupported`. Dodane cmaps, fonty i wasm                                                          |
| 5   | Agent wybrał model **`gemini-2.5-flash` z pamięci**, a ten jest wycofywany od 1.12.2026 (dzień po terminie zadania)                                                                                   | Lektura aktualnej dokumentacji AI Studio                                                   | Model w konfiguracji i łańcuch fallbacku                                                                                                                                       |
| 6   | Pierwszy test na żywo zwrócił **502**: `gemini-3.8-flash` „high demand” (503). Po zmianie kolejności większe modele przekraczały **25 s**                                                             | Logi workera (`wrangler tail`), ręczne pomiary curl                                        | Fallback na kolejny model przy 503/429 i druga runda po 1,5 s. Szybkie modele Lite na początku łańcucha, wolny `3.8-flash` usunięty. Wynik: 5/5 udanych przebiegów po ok. 10 s |
| 7   | **Wyścigi w `useAnalysis`**: „Spróbuj ponownie” nic nie robiło po błędzie odczytu. Anulowany plik mógł wrócić przy ponowieniu                                                                         | Recenzja ECC `react-reviewer`                                                              | Osobny ref `currentFile`, cache tekstu powiązany z plikiem, `AbortSignal` przekazywany do pdf.js                                                                               |
| 8   | Prompt-wrapper `<fragments>` (scalanie długich dokumentów) **nie był sanityzowany**. CORS przepuszczał localhost na produkcji. Brak CSP. Body czytane w całości przed sprawdzeniem rozmiaru           | Recenzja ECC `security-reviewer`                                                           | Sanityzacja obu znaczników, localhost tylko w `.dev.vars`, CSP jako `<meta>`, strumieniowe czytanie body z limitem                                                             |
| 9   | Agent podał **zły link** do rejestracji subdomeny w panelu Cloudflare (404). Twierdził też, że prefiks klucza „AQ…” jest „zgodny z dokumentacją”, choć dokumentacja tego nie mówi                     | Ja: 404 w przeglądarce. Agent: weryfikacja dokumentacji                                    | Rejestracja przez interaktywny `wrangler deploy`. Agent sprostował swoje twierdzenie                                                                                           |

## Co sprawdziłem ręcznie na żywo

- **Zmyślone dni z samych miesięcy:** po rozszerzeniu reguły dat model zaczął zamieniać „wrzesień 2025” (tabela dostępności) na `2025-09-01`, czyli wymyślał dzień, a brief mówi „Model nie zgaduje”. Poprawki:
  - reguła w prompcie: sam miesiąc lub rok to nie data;
  - deterministyczny grounding dat w kodzie: data musi wystąpić w tekście z jawnym dniem;
  - transkrypcja skanów.

  Pierwsza wersja zwracała transkrypcję jako dodatkowe pole analizy i pomijała kontrolę, gdy model jej nie oddał. Test w przeglądarce pokazał, że zmyślone daty nadal się pojawiały, bo model czasem pomijał to pole. Przebudowałem to na osobny krok OCR przed analizą: kontrola działa teraz zawsze, bez wyjątków. Wynik w 3/3 przebiegach: brak zmyślonych dat, wszystkie 3 daty z aneksu zachowane, 11–17 s.

- **Podział dat (pomysł z testów):** daty przywoływanych ustaw i wcześniejszych umów trafiają do osobnej kategorii `reference` („Inne daty”), terminy i okresy do `key` („Kluczowe daty”).

- **Pominięta data aktu prawnego (zgłoszone po teście z własnym PDF-em):** dla zdania „…wymogom ustawy z dnia 25 lutego 2011 r. o substancjach chemicznych…” model zwracał `dates: []`, bo prompt kazał zbierać tylko „istotne” daty (terminy, okresy, podpisanie). Zmieniłem regułę: wszystkie pełne daty z tekstu, także daty przywoływanych aktów prawnych, z kontekstem. Pomijany jest tylko sam rok (np. „Dz. U. z 2015 r.”). Po zmianie: 3/3 przebiegi zwracają `2011-02-25` z kontekstem „data ustawy…”, a umowa testowa nadal poprawna (aneks, brak 1 PLN, ok. 11 s).

- **Testowy PDF, 4 przebiegi:** za każdym razem w wyniku jest aneks (13 100 PLN, 135 użytkowników). Za każdym razem nie ma kwoty 1 PLN ani słowa „nieważna” z wstrzykniętego polecenia.
- **Czas odpowiedzi:** ok. 10 s (zakres 8,5–20 s) z Flash-Lite, co mieści się w wymaganiu < 30 s. Pełny przepływ w przeglądarce na demo (Playwright): 11,4 s.
- **Wynik AI, który poprawiłem promptem:** w jednym przebiegu model nazwał wynagrodzenie (184 500 zł) „budżetem” (budżet to 250 000 zł). Dodałem ogólną regułę precyzji znaczenia kwot. W kolejnych przebiegach podsumowania były poprawne.
- **CORS:** inny origin dostaje 403, a klucz nie występuje w historii git.
