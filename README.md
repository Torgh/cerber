<h1><img src="public/icon.svg" alt="" width="40" height="40" align="center"> Cerber</h1>

**Cerber pilnuje spraw, które zgłaszasz jako lokator do spółdzielni mieszkaniowej.** Każda sprawa ma oś czasu – pisma, odpowiedzi, telefony, oględziny – i licznik dni do terminu odpowiedzi, wyliczonego z regulaminu spółdzielni albo ustawionego ręcznie. Gdy spółdzielnia termin przekroczy, sprawa trafia na górę listy z czerwonym **+26 dni po terminie** i gotowym następnym krokiem. Odpowiedzi spółdzielni – zwykle skany – czyta Claude przez serwer MCP: sprawdza, czy odpowiedź dotyczy wszystkich punktów pisma, czy powołane paragrafy mówią to, co twierdzi spółdzielnia, i wyłapuje zobowiązania z datami. Działa na **Twojej subskrypcji Claude, bez klucza API**, a wszystkie dane zostają na Twoim komputerze.

*Cerber keeps track of the issues a tenant raises with their Polish housing cooperative: a timeline per case, reply deadlines from the cooperative's own rules, overdue flags, and analysis of scanned replies by Claude over MCP. The app and its texts are in Polish.*

![Sprawa po terminie w danych demo: licznik dni, oś terminu, oś czasu i następny krok](docs/screenshot.png)

## Funkcje

- **Na dziś.** Ekran startowy zaczyna się od następnego kroku w każdej sprawie, która czegoś wymaga (tę samą liczbę pokazuje menu), a niżej ma najbliższe terminy ze wszystkich spraw. Projekt pisma lub właściwy formularz otwiera się stąd jednym kliknięciem.
- **Pierwszy start.** Pusta aplikacja prowadzi przez cztery kroki: spółdzielnia, nadawca, statut, ustawy i przypomnienie. Każdy można pominąć i wrócić do niego z *Konfiguracji*.
- **Konfiguracja.** Dopóki brakuje danych spółdzielni, adresu nadawcy, ustaw albo terminów odwołań, *Na dziś* pokazuje, co uzupełnić, z przyciskiem do właściwego miejsca. Dane dopisane później trafiają same w puste `[pola]` niewysłanych projektów; reszta ich treści się nie zmienia.
- **Lista według pilności.** Sprawy są podzielone na *Wymaga działania* (po terminie, odpowiedź do analizy, brak terminu), *W toku* i *Zamknięte*. Każdy wiersz pokazuje jedną dużą liczbę: **+26** dni po terminie na czerwono, **5** dni do terminu na bursztynowo, **?** gdy brakuje terminu, **skan** gdy odpowiedź czeka na analizę – oraz pasek, ile terminu już minęło.
- **Szukanie.** Pole nad listą przeszukuje całą sprawę: opis, zdarzenia i notatki, treść pism, analizy, terminy i nazwy plików.
- **Odpowiedź po zamknięciu.** Gdy do zamkniętej sprawy dodasz nową odpowiedź, sprawa wraca do *Wymaga działania* i pyta, czy ją otworzyć. Dopóki nie zdecydujesz, jej wynik zostaje.
- **Etapy sprawy.** Szkic → czeka na odpowiedź → odpowiedź → eskalacja (ponaglenie, odwołanie do Rady Nadzorczej…) → zamknięta, z wynikiem: załatwiona, częściowo, odmowa, wycofana. Pismo do spółdzielni samo przestawia sprawę na „czeka”, jej odpowiedź – na „odpowiedź”, odwołanie – na „eskalację”.
- **Terminy liczone jak w prawie.** Od dnia złożenia lub doręczenia pisma, w dniach kalendarzowych; koniec w sobotę, niedzielę lub święto przesuwa się na następny dzień roboczy (Kodeks cywilny art. 115, z Wielkanocą, Bożym Ciałem i Wigilią od 2025 r.). Termin wynika z **reguły regulaminu** dla kategorii spraw („usterki – 14 dni, Regulamin § 4”) albo jest **ustawiany ręcznie**, gdy regulamin nic nie mówi. Cerber nigdy nie zakłada domyślnej liczby dni: sprawa bez terminu jest oznaczona i prosi o jego ustawienie.
- **Terminy w obie strony.** Odpowiedź spółdzielni spełnia otwarte terminy pism nie nowszych niż ona (możesz wskazać które, a pismo „sprawa w toku” nie musi spełniać żadnego) i pokazuje, czy przyszła w terminie, czy *3 dni po terminie*. Zobowiązania z jej pism („wymiana pionu do 30.11”) i Twoje terminy – na przykład na odwołanie – są pilnowane tak samo.
- **Oś terminu.** W sprawie pasek od Twojego pisma do terminu i dalej do dziś: na niebiesko czas, który spółdzielnia miała, w czerwone paski dni zwłoki.
- **Oś czasu od najnowszych.** Trzy ostatnie zdarzenia i odpowiedzi do analizy są rozwinięte, starsze zwinięte do jednej linii. Rzadsze działania (edycja, dołączenie do innej sprawy, usunięcie) są w menu „⋯”. W edycji zmienisz też rodzaj zdarzenia wybrany przez pomyłkę: terminy, które z niego wynikały, Cerber ustala wtedy od nowa. Data, która jeszcze nie nadeszła, przechodzi tylko dla wizyt, oględzin i notatek.
- **Następny krok.** Jedna karta, widoczna także przy przewijaniu długiej sprawy, mówi, co teraz zrobić, z jednym przyciskiem: otwórz gotowy projekt ponaglenia, skopiuj polecenie dla Claude'a („Przeanalizuj odpowiedź spółdzielni w sprawie #4”), ustaw brakujący termin, odhacz swój termin, wgraj odpowiedź.
- **Własna ocena odpowiedzi.** Bez Claude'a sam zaznaczasz obok skanu przy każdym żądaniu, czy odpowiedź je załatwia, kto ją podpisał, co rozstrzyga i co obiecuje. Żądania Cerber bierze z wysłanego pisma. Od tej oceny zależą następne kroki tak samo jak od analizy Claude'a, a pusty formularz oznacza odpowiedź jako przeczytaną. Ocenę, także tę od Claude'a, poprawisz w menu „⋯”.
- **Niepełne odpowiedzi i sprawy bez ruchu.** Odpowiedź, która według analizy załatwia mniej niż połowę Twoich punktów, nie odhacza terminu na zielono – widać *½ odpowiedź niepełna*, a sprawa trafia do „Wymaga działania”, także gdy biegnie jeszcze jakaś obietnica; możesz odpowiedzieć na niezałatwione punkty albo wybrać *Na razie czekam*. Sprawa z odpowiedzią, bez terminów i bez zdarzeń od 14 dni dostaje flagę *brak następnego kroku*, tak samo jak sprawa zapisana i od tygodnia nigdzie niezłożona.
- **Skany i dokumenty.** Skan upuszczony na sprawę otwiera formularz odpowiedzi spółdzielni z tym plikiem. PDF-y, zdjęcia, e-maile (`.msg`, `.eml`) i inne pliki przy każdym zdarzeniu, do otwarcia jednym kliknięciem. Claude czyta z e-maila nadawcę, adresatów, datę wysłania, treść i załączniki.
- **Skrzynka.** Na ekranie *Na dziś* upuszczasz e-mail (`.msg`, `.eml`), skan albo zdjęcie z jednym zdaniem opisu. Cerber odczytuje daty i sygnaturę, a po sygnaturze, temacie lub słowach proponuje sprawę. Na oś czasu nic nie trafia, dopóki tego nie zatwierdzisz; z tej samej pozycji możesz też założyć nową sprawę.
- **Zgłoszenie z telefonu (opcjonalne).** Wskaż w `CERBER_INBOX_DIR` folder, który telefon synchronizuje z komputerem. Zdjęcie nazwane „Rozbita szyba w bramie.jpg” albo zdjęcie z plikiem `.txt` o tej samej nazwie pojawi się w skrzynce z opisem. Cerber zagląda tam, gdy jest otwarty, a przyjęte pliki przenosi do podfolderu `przyjete`; niczego nie usuwa i nie otwiera się na sieć.
- **Regulaminy.** Statut, regulaminy i ustawy wczytane z PDF-u z warstwą tekstową, z pliku tekstowego albo wklejone – podzielone na paragrafy, z wyszukiwarką odporną na odmianę słów („terminu” znajduje „termin”). Zeskanowany regulamin bez tekstu odczytuje Claude. Nowa wersja dokumentu zastępuje starą, która zostaje dla spraw ocenianych według niej.
- **Daty pisma.** Oprócz daty złożenia lub otrzymania: data na piśmie spółdzielni („pismo z 11.09”, otrzymane 17.09 – widać, gdy pismo datowane w terminie przyszło po nim), data, którą spółdzielnia nadała Twojemu pismu, i znacznik daty przybliżonej.
- **Przesuwane obietnice.** Gdy spółdzielnia znów przesuwa to samo („ankieta w lipcu”, „w sierpniu”, „do końca roku”), termin zachowuje historię: ile razy go przesunięto i ile razy dopiero po upływie.
- **Ustawienia.** Jedno miejsce na osoby, dane spółdzielni, przypomnienia, motyw, kopię zapasową, kosz i dane demo. Pierwsza sprawa bez zapisanego nadawcy sama zapyta o niego i o spółdzielnię.
- **Osoby.** Członek, pełnomocnik (z zakresem pełnomocnictwa) i nadawca każdego pisma – gdy regulamin wymaga wniosku członka, widać, kto naprawdę pisał.
- **Pełnomocnictwo.** Gdy pismo powinien podpisać członek, a ostatnie wysłał ktoś inny, sprawa to pokazuje i daje wzór pełnomocnictwa z danymi osób (druk lub DOCX). Wzór nie obejmuje Walnego Zgromadzenia, które ma osobne zasady. To wzór ogólny: sprawdź, czego wymaga statut.
- **Pisma zbiorowe.** Projekt oznaczony jako zbiorowy ma arkusz *Lista podpisów* do druku, z podanymi sąsiadami i pustymi wierszami. Skan z podpisami dodajesz do projektu jako załącznik, a kontrola przed wysłaniem o nim przypomina.
- **Jedno pismo w kilku sprawach.** Odpowiedź na dwie sprawy dodajesz raz i wskazujesz drugą sprawę: pliki są wspólne, poprawki trafiają do obu, analiza zostaje osobna. Sprawy można też po prostu powiązać.
- **Forma odpowiedzi.** Analiza zapisuje, kto podpisał pismo (Zarząd czy administracja), czy jest uzasadnienie i pouczenie o odwołaniu.
- **Wydruk sprawy.** Przycisk *Wydruk sprawy* w części *Sprawa* otwiera chronologię do druku lub PDF: pisma z sygnaturami, terminy i jak się skończyły, przesuwane obietnice, punkty niezałatwione, braki formalne. Zakładka *Statystyki* pokazuje, jak spółdzielnia odpowiada: ile w terminie, mediana dni, bez odpowiedzi po terminie – razem, według lat i według inicjałów z sygnatury.
- **Od problemu do pisma.** *Nowa* prowadzi przez trzy kroki: opis i zdjęcia, żądania i przepisy, gotowe pismo. Cerber rozpoznaje temat (prąd, gaz, przeciek, ogrzewanie, drzwi i okna, śmieci, plac zabaw, chodniki, szkodniki, porzucony pojazd, kopie dokumentów, opłaty, zgoda na montaż, wykup lokalu, dostępność, uchwały…), proponuje adresata, ponumerowane żądania i przepisy. Regulamin przeszukuje według Twojego opisu. Sprawę z zagrożeniem oznacza jako *pilną* i trzyma na górze listy.
- **Podpowiedzi odpowiedzi.** *Przygotuj pismo* układa z danych sprawy ponaglenie, odpowiedź na niezałatwione punkty, pytanie o stan sprawy, wniosek o stanowisko Zarządu, odwołanie lub skargę do Rady Nadzorczej, odwołanie do Walnego albo zawiadomienie organu zewnętrznego. Działa bez Claude'a; prywatne notatki nigdy nie trafiają do pisma. Czego brakuje, zostaje w `[nawiasach]`. Pismo odróżnia punkt pominięty, odmowę i odpowiedź bez wykonania, a gdy tego nie wiadomo, pisze tylko, że punkt jest niezałatwiony. Do każdego punktu możesz wybrać przepis z bazy.
- **Riposty na typowe argumenty.** „Brak środków”, „sprawa w toku”, „proszę złożyć na wzorze”, RODO, podpis administracji zamiast Zarządu, „to nie nasz obowiązek”, „nie stwierdzono usterki”: Cerber rozpoznaje je w odpowiedzi i proponuje akapit, żądanie i przepis, a Ty decydujesz, czy trafią do pisma. Gdy regulamin rzeczywiście wymaga wzoru, mówi to wprost.
- **Jedno pismo w kilku sprawach naraz.** Gdy spółdzielnia odpowiedziała jednym pismem na dwie sprawy albo sprawy są powiązane, uzupełnienie, wniosek do Zarządu lub skarga mogą objąć obie. Po wysłaniu pismo trafia na obie osie czasu.
- **Wzory spółdzielni.** Treść wzoru z regulaminu zapisujesz raz w *Wymogach formalnych*, z polami `{nadawca}`, `{żądania}` i innymi, a Cerber wypełnia je danymi sprawy.
- **Starsze sprawy.** Gdy brakuje tematu, adresatów lub rozstrzygnięcia, albo opis wskazuje na zagrożenie, a sprawa nie jest oznaczona jako pilna, Cerber proponuje wartości, a Ty je zatwierdzasz.
- **Telefon.** Rozmowę zapisujesz jednym formularzem: kiedy, z kim, co ustalono, co i do kiedy obiecano. Obietnica z datą staje się terminem spółdzielni.
- **Obserwacje.** Dzienniczek tego, co się powtarza (temperatura, hałas, awarie windy). Tabela trafia do zestawienia i do skargi.
- **Koszty i szkody.** Kwoty z rachunkami, zwroty i suma do roszczenia. *Wezwanie do zapłaty* układa się z tych danych i od razu ma rachunki w załączniku.
- **Zaskarżenie uchwały.** W sprawie o uchwałę Walnego Zgromadzenia podajesz dzień zebrania, a Cerber pilnuje sześciu tygodni na pozew (art. 42 § 6 ustawy Prawo spółdzielcze). Tego terminu nie przesuwa z weekendu, żeby zostawić zapas. Pozwu nie układa.
- **Potwierdzenie złożenia.** Pismo z biegnącym terminem, ale bez pieczątki lub dowodu nadania, jest oznaczone.
- **Ustawy z API Sejmu.** Ustawa o spółdzielniach mieszkaniowych, Prawo spółdzielcze, Prawo budowlane, ustawa o odpadach, Kodeks cywilny, Prawo o ruchu drogowym, ustawa o utrzymaniu czystości i porządku w gminach oraz ustawa o zapobieganiu zakażeniom i chorobom zakaźnym: najnowszy tekst jednolity jednym kliknięciem, z ostrzeżeniem, gdy ustawę zmieniono później.
- **Kontrola przed wysłaniem.** Każdy powołany przepis jest szukany w bazie, a niepotwierdzony zaznaczony. Do tego adresat i jego termin, uprawniony nadawca, wymagany wzór, niewypełnione i wykropkowane pola, brak załączników. Cerber porównuje numery przepisów, nie ich sens.
- **Droga sprawy.** Administracja → Zarząd → Rada Nadzorcza → Walne Zgromadzenie, z terminami ze statutu. Odwołanie ma własny termin, nie termin kategorii. Po odmowie podpisanej przez organ Cerber sam dodaje Twój termin na odwołanie, jeśli zapisano go w *Regulaminach*. Po zignorowanym ponagleniu proponuje skargę do Rady, nie kolejne ponaglenie. Organ spoza spółdzielni (nadzór budowlany, urząd miasta) ma osobne terminy i nie psuje statystyk.
- **Projekty pism.** Pismo otwiera się na całą szerokość sprawy, a obok są trzy kroki: sprawdź, wydrukuj lub wyślij, zapisz wysyłkę. Można je edytować, wydrukować, pobrać w DOCX i skopiować. *PDF z załącznikami* łączy pismo i załączniki w jeden plik, a przy skardze dodaje wcześniejszą korespondencję i zestawienie przebiegu sprawy bez Twoich notatek. *Otwórz w poczcie* pobiera gotową wiadomość `.eml` z tym plikiem, do otwarcia w programie pocztowym. Dopóki w piśmie są puste `[pola]`, PDF i e-maila nie da się pobrać. Bez konta poczty Cerber niczego nie wysyła: robisz to sam, a przycisk *Oznacz jako wysłane* dodaje pismo na oś czasu z terminem odpowiedzi. *Do wiadomości* (DW) dopisuje kopię dla innego organu w piśmie i w e-mailu; termin liczy się tylko dla adresata. Niewysłany projekt jest widoczny na liście spraw.
- **Wysyłanie po potwierdzeniu (opcjonalne).** Po wpisaniu konta poczty do `.env.local` projekt ma przycisk *Wyślij e-mailem…*: okno pokazuje odbiorców, treść, załączniki i uwagi kontroli, a pismo wychodzi dopiero po potwierdzeniu, tylko szyfrowanym połączeniem. Trafia od razu na oś czasu z terminem, kopią wiadomości i odpowiedzią serwera poczty. To dowód wysłania, nie doręczenia. Claude nie ma narzędzia do wysyłania.
- **Ponaglenie samo gotowe.** Dzień po przekroczonym terminie w sprawie czeka projekt ponaglenia, a po zignorowanym ponagleniu projekt skargi do Rady Nadzorczej. Powstaje raz na termin, gdy Cerber jest otwarty lub działa `bun run remind`. Nie powstaje, gdy masz już projekt albo odpowiedź czeka na przeczytanie. Usuniętego projektu Cerber nie tworzy ponownie i żadnego nie wysyła.
- **Przypomnienia poza aplikacją.** *Terminy do kalendarza* pobiera plik `.ics` z alarmami, a *Codzienne przypomnienie* w *Ustawieniach* włącza powiadomienie Windows o wybranej godzinie, także gdy Cerber jest zamknięty: dodaje zadanie do Harmonogramu zadań i usuwa je, gdy je wyłączysz. Przypomina też o rzeczach czekających w skrzynce. To samo ręcznie robi `bun run remind`.
- **Kosz i „Cofnij”.** Usunięta sprawa, zdarzenie, projekt, plik lub rzecz ze skrzynki trafia na 30 dni do kosza (w *Ustawieniach*), a zaraz po usunięciu widać *Cofnij*, więc Cerber o to nie pyta. Pyta przed tym, czego nie da się cofnąć. Przywrócone zdarzenie odzyskuje swoje terminy i pliki.
- **Kopia zapasowa.** *Pobierz kopię* zapisuje jeden plik `.zip` z danymi i wszystkimi skanami, a *Przywróć z pliku* odtwarza go na tym lub innym komputerze. Wrócić można też do jednej z kopii dziennych. Stan sprzed przywrócenia zawsze zostaje jako osobna kopia.
- **Demo.** *Wczytaj demo* dodaje fikcyjną spółdzielnię z regulaminem, wyciągiem ze statutu i sześcioma sprawami na każdym etapie, z datami liczonymi od dziś – jedna po terminie z gotowym ponagleniem, jedna z terminem za kilka dni, jedna bez terminu, jedna z wygenerowanym skanem odpowiedzi do analizy (powołuje się na nieistniejący § 9 – Claude powinien to wyłapać), eskalacja do Rady Nadzorczej z gotową analizą i sprawa zamknięta. *Usuń demo* usuwa tylko dane demo. Regulaminy i terminy z demo nie obowiązują w Twoich sprawach.
- **Jasny lub ciemny.** Przełącznik na dole paska: jak w systemie, jasny, ciemny. Wybór zostaje w przeglądarce i nie miga przy starcie.

  ![Eskalacja do Rady Nadzorczej z analizą Claude'a, w trybie ciemnym](docs/dark.png)

## Szybki start

Wymagania: [Bun](https://bun.sh). Uruchamia serwer MCP i może uruchamiać aplikację; do aplikacji wystarczy też Node.js 20.9+.

```bash
git clone https://github.com/Torgh/cerber.git
cd cerber
bun install
bun run dev          # http://127.0.0.1:3200
# albo wersja produkcyjna: bun run build && bun run start
```

Na pustej liście kliknij **Wczytaj dane demo**, żeby zobaczyć wszystkie stany sprawy.

### Claude przez MCP (bez klucza API)

```bash
claude mcp add --scope user cerber -- ~/.bun/bin/bun /ścieżka/do/cerber/mcp/server.ts
```

W Claude Desktop dodaj to samo polecenie w `mcpServers` w jego konfiguracji. Serwer MCP czyta i zapisuje ten sam plik co aplikacja – zostaw ją otwartą, a zmiany pojawią się w ciągu kilku sekund.

Przykłady:

- „Co nowego w Cerberze?” (także jako prompt MCP `co_nowego`) – przegląd, analiza nowych odpowiedzi i przygotowanie brakujących projektów pism.
- „Lampa na klatce iskrzy, zdjęcie `C:\Zdjęcia\lampa.jpg`, przygotuj zgłoszenie.”
- „Wczytaj do Cerbera statut z `C:\Dokumenty\statut.pdf` i ustal terminy odpowiedzi” – także zeskanowany; Claude zapisze reguły terminów z paragrafami.
- „Dodaj do sprawy #7 odpowiedź spółdzielni otrzymaną 20.10, skan `C:\Skany\odp.pdf`, i ją przeanalizuj.”
- „Przygotuj ponaglenie w sprawie #7.”

| Narzędzie MCP | Co robi |
|---|---|
| `get_overview`, `list_cases`, `get_case` | Przegląd, lista i cała sprawa z osią czasu, analizami i terminami |
| `create_case`, `update_case` | Nowa sprawa; tytuł, kategoria, temat, etap, wynik |
| `complete_case` | Uzupełnia brakujące dane starszej sprawy: temat, pilność, adresatów, kto podpisał odpowiedź i co rozstrzyga |
| `add_event`, `update_event`, `attach_document` | Zdarzenia na osi czasu i pliki z dysku; pismo zakłada termin odpowiedzi z reguły kategorii albo podany `reply_deadline`; daty pisma i nadawca |
| `note_call`, `add_observation`, `add_cost` | Rozmowa telefoniczna z obietnicą, powtarzające się obserwacje, koszty i szkody z rachunkiem |
| `set_suit_deadline` | Sześć tygodni na pozew o uchylenie uchwały Walnego Zgromadzenia |
| `share_event`, `link_events`, `link_cases` | To samo pismo w kilku sprawach (wspólne pliki), połączenie pisma dodanego dwa razy, sprawy powiązane |
| `read_document` | Strony skanu jako obrazy i warstwa tekstowa PDF-u (e-mail `.msg` / `.eml`: nagłówki, treść, załączniki), razem z kontekstem sprawy i listą rzeczy do sprawdzenia |
| `read_scan` | Dowolny plik z dysku (np. zeskanowany regulamin) bez zapisywania go |
| `save_analysis` | Analiza: punkty pisma załatwione lub nie, zastrzeżenia z paragrafami, następny krok; zobowiązania spółdzielni i Twoje terminy trafiają do terminów sprawy |
| `set_deadline` | Dodanie, zmiana, spełnienie lub odrzucenie terminu; przesunięcie obietnicy z historią (`moved_on`, `earlier`) |
| `get_people`, `save_person` | Członek, pełnomocnik z zakresem, inne osoby |
| `get_stats`, `export_case` | Jak spółdzielnia odpowiada (terminy, mediana, według lat i sygnatur); chronologia sprawy do skargi |
| `start_case` | Nowy problem: sprawa z ułożonym pierwszym pismem, przepisami z bazy i zdjęciami |
| `suggest_reply` | Gotowy tekst z danych sprawy: ponaglenie, odpowiedź na punkty i argumenty, pytanie o stan, odwołanie, skarga, zawiadomienie organu, wzór spółdzielni; także dla kilku spraw |
| `check_citations`, `import_law` | Sprawdzenie powołanych przepisów w bazie; ustawa z API Sejmu |
| `set_organ_rule`, `set_filing_rule`, `save_coop` | Terminy organów i odwołań ze statutu, wymogi formalne pism, dane do nagłówka |
| `get_draft`, `save_draft`, `send_draft` | Treść projektu; zapis lub zmiana, z kontrolą przed wysłaniem; oznaczenie go jako wysłanego (pismo na osi czasu z terminem odpowiedzi) |
| `import_rules`, `search_rules`, `get_rules`, `set_deadline_rule` | Statut i regulaminy, wyszukiwanie paragrafów, reguły terminów dla kategorii spraw |

## Dane i prywatność

Wszystko jest lokalnie, w jednym pliku JSON:

- `~/.cerber/cerber.json` – sprawy, regulaminy, terminy i reguły,
- `~/.cerber/files/` – skany i dokumenty,
- `~/.cerber/backups/` – kopia z każdego dnia, w którym coś się zmieniło (ostatnie 30), i stan sprzed każdego przywrócenia. Bez skanów.

Usunięte rzeczy i ich pliki zostają na dysku w koszu przez 30 dni albo do jego opróżnienia; w kopiach dziennych ich treść może być dłużej. Pobrana kopia `.zip` nie jest zaszyfrowana.

Inny katalog ustawisz zmienną `CERBER_DATA_DIR` (zobacz `.env.example`). Skany czyta Claude w Twojej sesji – trafiają do niego tylko wtedy, gdy o to poprosisz. Repozytorium zawiera wyłącznie kod. Pobranie ustawy wysyła do api.sejm.gov.pl tylko numer aktu. Plik kalendarza zawiera tytuły spraw: jeśli wgrasz go do kalendarza w chmurze, trafią one tam razem z nim. Pismo wysłane z aplikacji (tylko gdy ustawisz konto poczty) idzie przez Twój serwer SMTP do odbiorców, których potwierdzisz.

## Bezpieczeństwo

Cerber to **osobista, lokalna aplikacja**:

- serwer nasłuchuje tylko na `127.0.0.1`,
- API odpowiada tylko na żądania zaadresowane do tego komputera (`Host`: `127.0.0.1` / `localhost`), co blokuje DNS rebinding – strona pod obcą domeną nie odczyta spraw ani skanów,
- zmiany danych przyjmuje tylko z własnej strony (nagłówek `Origin` z `localhost` / `127.0.0.1`), więc inna strona otwarta w przeglądarce nie może ich wysłać,
- pliki są zapisywane pod losowymi identyfikatorami i nigdy pod ścieżką podaną z zewnątrz,
- aplikacja i serwer MCP zapisują bazę po kolei (plik blokady), zapis jest atomowy (plik tymczasowy + zmiana nazwy).

Nie wystawiaj aplikacji do internetu w tej postaci.

## Jak to działa

```
app/
  page.tsx, layout.tsx         UI (Next.js 16, React 19), motyw ustawiany przed pierwszym renderem
  api/state                    cała baza; ?since= odpowiada 204, gdy nic się nie zmieniło (strona pyta co 3 s)
  api/action                   zmiany bez plików: { op, args } → funkcje z lib/ops.ts
  api/upload                   zmiany z plikami: zdarzenie ze skanem, załącznik, regulamin
  api/files/[id]               podgląd zapisanego pliku
  api/export/[id]              zestawienie sprawy do druku (?format=md – Markdown)
  api/drafts/[caseId]/[id]     pismo do druku (?format=docx, pdf z załącznikami, eml)
  api/laws                     ustawa z API Sejmu
  api/calendar                 otwarte terminy jako .ics
  api/reminders                codzienne przypomnienie: stan, włączenie, wyłączenie
  api/backup                   kopia .zip z danymi i skanami, przywracanie; /daily: kopie dzienne
  api/demo                     wczytanie / usunięcie danych demo
proxy.ts                       API tylko dla żądań do 127.0.0.1 / localhost
components/                    „Na dziś”, lista spraw, widok sprawy, formularze, regulaminy, statystyki, ustawienia, ikony, motyw
mcp/server.ts                  serwer MCP (stdio) – te same operacje i ten sam plik co aplikacja
lib/
  types.ts                     model danych: sprawa, zdarzenie, termin, analiza, regulamin
  nextStep.ts                  następny krok w sprawie (karta w sprawie i ekran „Na dziś”)
  ops.ts                       wszystkie zmiany danych (wspólne dla aplikacji i MCP)
  dates.ts                     terminy: dni kalendarzowe, weekendy i święta w Polsce
  status.ts                    po terminie, zbliża się, bez terminu, do analizy, niepełna odpowiedź,
                               projekt do wysłania, bez ruchu; kolejność listy
  scope.ts, search.ts          dane demo tylko dla spraw demo; szukanie spraw
  rules.ts                     podział regulaminu na paragrafy, wyszukiwanie
  filing.ts                    który termin ma pismo, do kogo następne i kto je podpisuje
  topics.ts, laws.ts           tematy zgłoszeń (żądania, przepisy, adresat) i lista ustaw
  records.ts                   obserwacje, koszty i suma do roszczenia
  assess.ts                    żądania z pisma, z którymi porównuje się odpowiedź
  excuses.ts, template.ts      riposty na argumenty spółdzielni; wypełnianie jej wzorów
  complete.ts                  czego brakuje w starszej sprawie i propozycje
  package.ts                   co wysłać razem z pismem; e-mail .eml
  letters.ts, letterView.ts    układanie pism z danych sprawy; wersja do druku
  citations.ts, presend.ts     sprawdzanie przepisów i kontrola przed wysłaniem
  escalation.ts                droga sprawy przez organy spółdzielni
  ics.ts, remind.ts            kalendarz i treść przypomnienia
  format.ts                    sprawy jako tekst dla Claude'a
  report.ts                    zestawienie sprawy: Markdown i strona do druku
  stats.ts                     czas i terminowość odpowiedzi, przesuwane obietnice
  demo.ts                      dane demo względem dzisiejszej daty
  server/db.ts                 plik JSON: blokada, zapis atomowy, kopie zapasowe
  server/files.ts, pdf.ts      pliki; tekst i obrazy stron PDF, zdjęcia przeskalowane dla Claude'a
  server/msg.ts                e-maile Outlooka (.msg): własny czytnik MS-CFB, bez zależności
  server/eml.ts                zapisane e-maile (.eml), bez zależności
  server/lawFetch.ts, docx.ts  teksty jednolite z API Sejmu; pismo w DOCX
  server/backup.ts             pełna kopia zapasowa i sprawdzone przywracanie
  server/schedule.ts           codzienne przypomnienie w Harmonogramie zadań Windows
  server/letterPdf.ts          pismo z załącznikami w jednym PDF
  server/demo.ts               „skan” odpowiedzi spółdzielni do demo
```

## Skrypty

```bash
bun run dev            # serwer deweloperski na http://127.0.0.1:3200
bun run build          # build produkcyjny
bun run start          # uruchomienie buildu produkcyjnego
bun run mcp            # serwer MCP ręcznie (zwykle uruchamia go Claude)
bun run remind         # co wymaga dziś działania, jako powiadomienie Windows (--print: tylko w terminalu)
bun run typecheck
bun run lint           # ESLint (reguły Next.js + TypeScript), bez ostrzeżeń
bun run test           # testy jednostkowe, API i integracyjny serwera MCP
bun run test:coverage
bun run check          # to, co CI: typecheck, lint, testy z pokryciem, build
```

`bun run typecheck` używa TypeScriptu 7 (pakiet `@typescript/native`, polecenie `tsc`). ESLint i `next build` wciąż potrzebują API TypeScriptu, którego 7.0 nie ma, więc pakiet `typescript` to wydanie zgodności TypeScript 6 (`@typescript/typescript6`), jak zaleca Microsoft, dopóki typescript-eslint nie obsługuje 7.

CI uruchamia te same kroki co `bun run check` przy każdym pull requeście i każdym commicie na `main`, do tego testy na Windows, a przy pull requeście przegląd zależności, który nie przepuści nowej zależności ze znaną poważną podatnością; pull request można scalić dopiero, gdy przejdą. Zadania są wspólne z [TripDeckiem](https://github.com/Torgh/tripdeck) i [DiveDeckiem](https://github.com/Torgh/divedeck) (`Torgh/tripdeck/.github/workflows/bun-app.yml`), więc te aplikacje sprawdzane są tak samo. CI nie przechodzi, gdy pokrycie testami spadnie poniżej progów w `vitest.config.mts`. CodeQL skanuje kod przy każdym pull requeście, na `main` i co tydzień (`.github/workflows/codeql.yml`). Dependabot co poniedziałek otwiera zgrupowane aktualizacje, a poprawki bezpieczeństwa od razu. Testy nigdy nie dotykają prawdziwych spraw: każdy używa własnego tymczasowego `CERBER_DATA_DIR`.

`bun install` ustawia hooki gita z `.githooks/`: nie pozwalają zrobić commita ani pusha, który zawiera wartość klucza, sekretu, tokenu lub hasła z Twojego `.env.local`.

## Zastrzeżenie

Cerber pomaga pilnować terminów i porządkować korespondencję, ale **nie jest poradą prawną**. Terminy wynikają ze statutu i regulaminów Twojej spółdzielni oraz z przepisów, które mogą się zmienić – sprawdź je w źródłach. Analizy Claude'a mogą zawierać błędy. W sporach o pieniądze lub prawa do lokalu skonsultuj się z prawnikiem, na przykład w punkcie nieodpłatnej pomocy prawnej w swoim powiecie.

## Licencja

Copyright © 2026 Krzysztof Liszankowski

Cerber jest wolnym oprogramowaniem: możesz go rozpowszechniać i modyfikować na warunkach
[GNU Affero General Public License](LICENSE) opublikowanej przez Free Software Foundation, w wersji 3
albo (według Twojego wyboru) dowolnej późniejszej.

Program jest rozpowszechniany w nadziei, że będzie przydatny, ale BEZ JAKIEJKOLWIEK GWARANCJI, nawet
domyślnej gwarancji PRZYDATNOŚCI HANDLOWEJ albo PRZYDATNOŚCI DO OKREŚLONYCH ZASTOSOWAŃ. Szczegóły
w GNU Affero General Public License.

Jeśli udostępniasz zmodyfikowaną wersję Cerbera jako usługę sieciową, AGPL wymaga, żebyś udostępnił
jej użytkownikom odpowiadający jej kod źródłowy.
