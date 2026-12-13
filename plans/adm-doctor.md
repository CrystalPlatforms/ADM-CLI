# Plan: `adm doctor` — diagnostyka instalacji i środowiska (v0.5.0)

> Źródło: `plans/PRD-v0.5.md` (sesja /ask 2026-11-07) + decyzje sesji /carve (2026-12-10) + szybki pass /agent-cli (tryb projektowania).
> Sprostowanie względem issue #25: `adm doctor` należy do **v0.5.0** — w issue wpisanym do v0.4 pozostaje niezmienione (właściciel wybiera poprawki „tylko plikiem planu"). Wydania v0.3.0 i v0.4.x są już na main — warunek wdrożenia „po v0.3.0 i v0.4.0" jest spełniony.

## Architectural decisions

Decyzje trwałe, obowiązujące we wszystkich fazach:

- **Architektura:** rejestr niezależnych checków (`{ id, scope: install|env, run(ctx) → findings[] }`) + runner sekwencyjny (wybór zakresu, jedyny wyjątek czasowy: test sieciowy z timeoutem ≤ 3 s) + doctor-report z **dwoma adapterami tego samego raportu** (renderer terminalowy, serializer JSON) + mapowanie kodów wyjścia. Obietnica PRD: nowy test = nowa funkcja w rejestrze; runner i raport bez zmian.
- **Model danych — mrożony schemat JSON od fazy 1 (test kontraktowy):**

  ```json
  {
    "schema": "adm.doctor-report@1",
    "meta": { "admVersion": "0.5.0", "platform": "win32", "scope": "full|install|env",
              "scanStartedAt": "<ISO-8601>", "durationMs": 0 },
    "summary": { "ok": 0, "info": 0, "warn": 0, "error": 0 },
    "findings": [ { "id": "...", "scope": "install|env", "severity": "ok|info|warn|error",
                    "message": "...", "fixCommand": "<opcjonalna, gotowa do wklejenia>" } ]
  }
  ```

  `summary` wchodzi do JSON, żeby agent/CI nie liczył findings sam. `doctor-last.json` w katalogu konfiguracji = identyczna treść jak wyjście `--json`.
- **Ważność:** klasyfikacja z PRD jest zamrożona (listy ✗ i ⚠ nie podlegają interpretacji przy implementacji). **Decyzja /carve:** czwarty poziom `info` (render „–") wyłącznie dla linii „nie dotyczy" na instalacjach sprzed v3 — neutralny dla kodu wyjścia.
- **Każdy objaw raportowany dokładnie raz (decyzja /carve):** brakująca binarka wpisu rejestru = ✗ w zakresie install (fabuła 7); menedżer deklarowany we wpisie, a nieobecny w systemie = ⚠ w zakresie env (fabuła 11). Pełny skan nie dubluje findings.
- **Read-only:** jedyny zapis na dysku to `doctor-last.json` — przez istniejący moduł katalogu konfiguracji (respektuje `ADM_CONFIG_DIR`), zapis **atomowy** (temp + rename; wzorzec z modułu upgrade). Test integralności: drzewo katalogu konfiguracji bez zmian poza tym jednym plikiem.
- **Kontrakt CLI (pass /agent-cli):** `adm doctor [--install] [--env] [--json]`. Obie flagi zakresu naraz = skan pełny (suma zakresów; pełny = install + env). `--json` = **wyłącznie jeden dokument JSON na stdout**, zero ANSI, zero raportu tekstowego. Exit: 0 = brak ⚠/✗, 1 = są ⚠, 2 = są ✗ (✗ góruje nad ⚠) — świadome odstępstwo od kontraktu repo „1 = usage error", tylko dla wyniku skanu. **Błędy użycia** (nieznana flaga) zostają wg konwencji routera: stderr z enumeracją poprawnych flag + exit 1, a przy `--json` dodatkowo jednowierszowy envelope `{"error":"usage","message":"...","validFlags":[...]}` na stdout. Dyskryminator dla parserów: raport zawsze nosi pole `schema`, envelope zawsze pole `error`. (Alternatywa rozważana: osobny kod 64 dla usage — odrzucona: trzeci konwent kodów w jednym repo.) README — sekcja exit codes aktualizowana w fazie 1.
- **Sieć i zasoby w checkach:** fetcher wstrzykiwany (jeden check robi wywołanie sieciowe, z timeoutem ≤ 3 s); testy nie wychodzą w sieć (konwencja repo) — fetch, exec i statfs mockowane; renderer nie emituje ANSI poza TTY (auto-detekcja chalk + asercja na uruchomienie w pipe).
- **Progi stałe w kodzie (bez konfiguracji w tym wydaniu):** wolne miejsce < 2 GB → ⚠; cache npm/pip/cargo łącznie > 5 GB → ⚠; pomiar rozmiarów z budżetem łącznym 2 s — po przekroczeniu wynik częściowy oznaczony „≥" (decyzja /carve).
- **Rejestracja komendy:** nowa komenda najpierw do zamrożonej powierzchni CLI (komenda + help + 4 skrypty completion bash/zsh/fish/ps1) — konsekwencja rejestracji, nie nowy zakres.
- **Terminal:** glify ✓/⚠/✗/– to znaki, nie kolory; asercje testowe na tekście i glifach, nigdy na kolorach (chalk.level = 0 w testach).

---

## Phase 1: Tracer — `adm doctor` wstaje end-to-end

**User stories**: 1, 4, 5, 14\*, 15\*, 16, 17, 18 (pełne pokrycie 14/15 dokłada się w fazach 2–4 wraz z kolejnymi checkami)

### What to build

`adm doctor` uruchamia całą rurę od razu: rejestr checków z **jednym** testem (kompletność paczki: launcher + app + prywatny Node obecne, wersje zgodne; brak elementu albo niezgodna wersja → ✗ z fixCommand `adm upgrade` lub hint reinstalu), runner sekwencyjny, raport terminalowy (sekcje, glify ✓/⚠/✗/–, blok kodu z komendą do skopiowania przy każdym problemie, podsumowanie: liczniki + czas skanu), adapter `--json`, kody wyjścia 0/1/2, zawsze zapis `doctor-last.json` (atomowo). Wzorzec „nie dotyczy" (info) dla instalacji sprzed v3. Błędy użycia wg kontraktu z nagłówka. README: sekcja exit codes doctora.

### Assumptions carried in

- Moduły v0.3/v0.4 działają: układ paczki przenośnej, rejestr instalacji, moduł katalogu konfiguracji (`ADM_CONFIG_DIR`), wzorzec zapisu atomowego z modułu upgrade.
- Wydania v0.3.0 i v0.4.x na main — warunek kolejności PRD spełniony.

### Out of scope for this phase

- Pozostałe 8 checków (resztki, config/installed, prywatny Node, PATH, shadowing, rozjazdy, sieć, dysk/cache) — fazy 2–4.
- Flagi zakresu `--install` / `--env` — fazy 2–3 (bez flag runie się pełny zakres = wszystkie checki w rejestrze).

### Acceptance criteria

- [ ] `adm doctor` na zdrowej fixture → raport sekcjami, same ✓, podsumowanie z licznikami i czasem skanu, exit 0 — [test] + [command: `node ./bin/adm doctor`]
- [ ] Brak launchera albo runtime w złej wersji → ✗ z gotowym fixCommand — [test × 2]
- [ ] `--json` → pojedynczy dokument zgodny z mrożonym schematem (schema/meta/summary/findings), zero bajtów poza JSON-em, zero ANSI przy uruchomieniu w pipe — [test kontraktowy]
- [ ] `doctor-last.json` w katalogu konfiguracji (respektuje `ADM_CONFIG_DIR`), treść identyczna z `--json`, zapis atomowy — [test]
- [ ] Kody wyjścia na 3 klasach fixture: czysta → 0; z ⚠ → 1; z ✗ → 2 — [test × 3]
- [ ] Nieznana flaga → stderr z enumeracją poprawnych flag, exit 1; przy `--json` envelope `{"error":"usage",...}` na stdout — [test × 2]
- [ ] Instalacja sprzed v3 → linie „nie dotyczy" (info, „–"), bez wpływu na kod wyjścia — [test]
- [ ] Read-only: po skanie drzewo katalogu konfiguracji bez zmian poza `doctor-last.json` — [test integralności]
- [ ] Start `adm` bez argumentów (menu) nie uruchamia doctora — po starcie wizarda brak `doctor-last.json` — [test]
- [ ] Komenda widoczna w `adm help` i we 4 skryptach completion — [observable]

---

## Phase 2: Zakres install kompletny + flaga `--install`

**User stories**: 2, 6, 7, 8

### What to build

Trzy nowe checki w rejestrze (zakres install) + flaga `--install` (uruchamia wyłącznie checki install):

- **Resztki po starych wersjach:** `tokens.enc`, `ai-knowledge.json`, katalogi tmp/backup po upgrade → ⚠ + fixCommand usunięcia (konkretna ścieżka w komendzie).
- **Walidacja config.json i installed.json:** config — poprawny JSON (zepsuty → ✗ + fixCommand wskazujący plik) i rozpoznawanie znanych pól; installed — wpisy → istniejące binarki (brak → ✗).
- **Prywatny Node:** uruchamialny i w oczekiwanej wersji (crash albo zła wersja → ✗); „przeciek" prywatnego Node do systemowego PATH → ⚠.

### Assumptions carried in

- Faza 1: cała rura (runner, oba adaptery, kody wyjścia, `doctor-last.json`) i wzorce severity/fixCommand/info działają — nowe checki to nowe funkcje, rura bez zmian.
- Obce klucze w config.json nie podnoszą ważności (klasyfikacja zamrożona) — linia informacyjna.

### Out of scope for this phase

- Wszystkie checki env — fazy 3–4.

### Acceptance criteria

- [ ] Resztki: każdy z 3 typów → osobne ⚠ z fixCommand usunięcia; czysta fixture → ✓ — [test × 4]
- [ ] config: zepsuty JSON → ✗ z fixCommand; poprawny → ✓ — [test × 2]
- [ ] installed: wpis → brakująca binarka → ✗; wpis → istniejąca binarka → ✓ — [test × 2]
- [ ] Prywatny Node (mock exec): działa + właściwa wersja → ✓; crash → ✗; obecny w systemowym PATH → ⚠ — [test × 3]
- [ ] `--install` uruchamia wyłącznie checki install (asercja braku wywołań checków env) — [test]
- [ ] Pełny skan bez flag po dokładaniu checków — regresja: poprzednie findings nietknięte, nowe dochodzą — [test]

---

## Phase 3: Zakres env — PATH, shadowing, rozjazdy + flaga `--env`

**User stories**: 3, 9, 10, 11

### What to build

Trzy checki (zakres env) + flaga `--env`:

- **Audyt PATH:** duplikaty (⚠), katalogi nieistniejące (⚠), zdublowane wpisy adm w wielu plikach rc (⚠) — trzy osobne findings z lokalizacjami.
- **Shadowing:** ta sama komenda w wielu katalogach PATH (np. dwa node'y) → ⚠ z listą ścieżek i wskazanym zwycięzcą.
- **Rozjazdy rejestru:** wpis deklaruje menedżer, a menedżer nieobecny w systemie → ⚠ (zniknięta binarka to ✗ z fazy 2 — tutaj nie dublowana).

### Assumptions carried in

- Wykrywanie shella/rc i konwencje PATH z modułów v3/v4; wpisy adm w rc markerowane `# adm-cli` (Windows first-class).
- Kolejność PATH = kolejność zwycięstwa shadowingu.

### Out of scope for this phase

- Sieć i dysk/cache — faza 4.

### Acceptance criteria

- [ ] Fixture: duplikat + martwy katalog + podwójny wpis adm w dwóch rc → trzy osobne ⚠ z lokalizacjami; czysty PATH → ✓ — [test × 4]
- [ ] Dwa „node" na PATH → ⚠ z listą ścieżek i zwycięzcą wg kolejności PATH — [test]
- [ ] Wpis → menedżer nieobecny → ⚠; menedżer obecny → ✓ — [test × 2]
- [ ] `--env` uruchamia wyłącznie checki env — [test]
- [ ] Pełny skan nie dubluje znikniętej binarki (jeden finding, zakres install) — [test]

---

## Phase 4: Sieć + dysk/cache, domknięcie całości

**User stories**: 12, 13

### What to build

Dwa ostatnie checki + gwarancje całości:

- **GitHub Releases:** osiągalność przez **wstrzykiwany fetcher** (ten sam baseline adresów co moduł upgrade), timeout ≤ 3 s; odpowiedź 200 → ✓; timeout, offline, non-200 → ⚠ (nigdy ✗).
- **Dysk i cache:** wolne miejsce na woluminie katalogu konfiguracji + sumaryczne rozmiary cache npm/pip/cargo; progi stałe (< 2 GB, > 5 GB); pomiar z budżetem 2 s (wynik częściowy „≥").

### Assumptions carried in

- Fazy 1–3: 7 checków i obie flagi zakresu działają.
- statfs dostępne w Node 20 na wszystkie 3 platformy CI; w testach mockowane.

### Out of scope for this phase

- Auto-naprawy, TUI, auto-uruchamianie, `--report` do issue, telemetria — Out of Scope PRD.

### Acceptance criteria

- [ ] Sieć (mock fetch): 200 → ✓; timeout > 3 s → ⚠; offline → ⚠; 403/500 → ⚠ — nigdy ✗ — [test × 4]
- [ ] Dysk/cache (mock statfs + fixture): powyżej progów → ✓; wolne < 2 GB → ⚠; cache > 5 GB → ⚠; przekroczony budżet pomiaru → wynik częściowy „≥" — [test × 4]
- [ ] Pełny skan 9 checków (mock sieci 200 ms) < 5 s — [test]
- [ ] Rejestr eksportuje dokładnie 9 checków z PRD jako niezależne funkcje — [observable]
- [ ] `npm test` i macierz CI (ubuntu/macos/windows) zielone — [command]

---

## Kryteria „done" całości (z PRD)

- 9 testów z PRD = 9 niezależnych funkcji w rejestrze; runner i raport bez zmian od fazy 1.
- Pełne pokrycie fixtur z walidacji PRD (kompletność, resztki, config/installed, PATH, shadowing, sieć, dysk, prywatny Node).
- Read-only potwierdzony testem integralności; `doctor-last.json` identyczny z `--json`.
- Kody wyjścia 0/1/2 na 3 klasach fixture; `npm test` + CI zielone.
- HITL (po implementacji): pełny raport → `--install` i `--env` osobno → `--json | jq` → skopiowanie jednego fixCommand i jego wykonanie → wgląd w `doctor-last.json` → `echo $?` na zdrowym i zepsutym środowisku.
