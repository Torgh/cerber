<h1><img src="public/icon.svg" alt="" width="40" height="40" align="center"> Cerber</h1>

**Spółdzielnia nie odpowiada? Cerber pamięta, od ilu dni.** Zapisuje każdą sprawę, którą zgłaszasz jako lokator, liczy termin odpowiedzi według regulaminu, a gdy spółdzielnia go przekroczy, ma już gotowe ponaglenie. Claude przeczyta za Ciebie skan odpowiedzi i sprawdzi, czy powołane paragrafy naprawdę to mówią.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot.png" alt="Sprawa 26 dni po terminie: oś terminu, oś czasu i następny krok, wysłanie gotowego ponaglenia">
</picture>

Darmowy, z otwartym kodem, działa na Twoim komputerze. Bez konta i bez kluczy API.

[Szybki start](#szybki-start) · [Praca z Claude'em](#praca-z-claudeem) · [Prywatność](#twoje-dane-zostają-u-ciebie) · [**Podręcznik (wiki)**](https://github.com/Torgh/cerber/wiki)

*Cerber keeps track of the issues a tenant raises with their Polish housing cooperative: reply deadlines from the cooperative's own rules, ready-made letters, and analysis of scanned replies by Claude over MCP. The app and its manual are in Polish.*

## Dlaczego Cerber

- **Wiesz, co zrobić dziś.** Ekran *Na dziś* pokazuje następny krok w każdej sprawie, która czegoś wymaga, z jednym przyciskiem.
- **Terminy mają podstawę.** Wynikają z regulaminu albo ustawiasz je sam lub sama, z uwzględnieniem weekendów i świąt. Cerber nigdy nie zgaduje liczby dni.
- **Pisma układają się z danych sprawy.** Zgłoszenie, ponaglenie, odpowiedź na pominięte punkty, odwołanie, skarga do Rady Nadzorczej. Każdy powołany przepis jest sprawdzany w Twojej bazie regulaminów i ustaw.
- **Wymijająca odpowiedź nie zamyka sprawy.** Cerber pokazuje, które punkty pominięto, i pamięta, ile razy przesunięto tę samą obietnicę.
- **Wszystko w jednym miejscu.** Pisma, skany, e-maile, telefony, zdjęcia i koszty na jednej osi czasu, z wydrukiem gotowym do skargi.
- **Decydujesz Ty.** Żadne pismo nie wychodzi bez Twojego potwierdzenia.

<table>
  <tr>
    <td width="60%" valign="top"><img src="docs/letter.png" alt="Gotowe ponaglenie z trzema krokami: sprawdź, wydrukuj lub wyślij, zapisz wysyłkę"></td>
    <td width="40%" valign="top"><img src="docs/analysis.png" alt="Analiza odmowy Zarządu: punkt pominięty, punkt załatwiony częściowo, brak pouczenia o odwołaniu"></td>
  </tr>
  <tr>
    <td align="center"><em>Ponaglenie, sprawdzone i gotowe do wysłania</em></td>
    <td align="center"><em>Co odpowiedź pomija i czego w niej brakuje</em></td>
  </tr>
</table>

## Szybki start

Potrzebujesz [Bun](https://bun.sh).

```bash
git clone https://github.com/Torgh/cerber.git
cd cerber
bun install
bun run build
bun run start        # http://127.0.0.1:3200, tylko na tym komputerze
```

Otwórz http://127.0.0.1:3200 i kliknij **Wczytaj dane demo**: sześć fikcyjnych spraw na różnych etapach. Gdy zechcesz zacząć naprawdę, **Zacznij: dane do pism** poprowadzi Cię przez cztery krótkie kroki. Więcej: [Pierwsze kroki](https://github.com/Torgh/cerber/wiki/Pierwsze-kroki).

## Praca z Claude'em

Cerber działa bez Claude'a, ale z nim nie musisz sam ani sama czytać skanów. Wystarczy **Twoja subskrypcja Claude, bez klucza API**:

```bash
claude mcp add --scope user cerber -- ~/.bun/bin/bun /ścieżka/do/cerber/mcp/server.ts
```

Potem pytasz zwykłym językiem, a zmiany widać w aplikacji po kilku sekundach:

> *„Co nowego w Cerberze?”*<br>
> *„Lampa na klatce iskrzy, tu jest zdjęcie, przygotuj zgłoszenie.”*<br>
> *„Dodaj do sprawy #7 odpowiedź spółdzielni z tego skanu i ją przeanalizuj.”*

Claude Desktop i lista narzędzi: [Claude i MCP](https://github.com/Torgh/cerber/wiki/Claude-i-MCP).

## Twoje dane zostają u Ciebie

Sprawy i skany to zwykłe pliki w folderze `~/.cerber`. Serwer działa tylko na Twoim komputerze, a Claude widzi sprawy dopiero wtedy, gdy poprosisz go o pracę z Cerberem. Usunięte rzeczy przez 30 dni czekają w koszu, a pełną kopię pobierzesz jednym kliknięciem. Nie wystawiaj aplikacji do internetu: nie ma logowania. Szczegóły: [Dane i kopia zapasowa](https://github.com/Torgh/cerber/wiki/Dane-i-kopia-zapasowa).

## Podręcznik

| | |
|---|---|
| **Na co dzień** | [Pierwsze kroki](https://github.com/Torgh/cerber/wiki/Pierwsze-kroki) · [Sprawy i terminy](https://github.com/Torgh/cerber/wiki/Sprawy-i-terminy) · [Odpowiedzi i ocena](https://github.com/Torgh/cerber/wiki/Odpowiedzi-i-ocena) · [Pisma](https://github.com/Torgh/cerber/wiki/Pisma) · [Skrzynka](https://github.com/Torgh/cerber/wiki/Skrzynka) · [Regulaminy i ustawy](https://github.com/Torgh/cerber/wiki/Regulaminy-i-ustawy) · [Statystyki i wydruki](https://github.com/Torgh/cerber/wiki/Statystyki-i-wydruki) |
| **Ustawienia** | [Claude i MCP](https://github.com/Torgh/cerber/wiki/Claude-i-MCP) · [Przypomnienia](https://github.com/Torgh/cerber/wiki/Przypomnienia) · [Dane i kopia zapasowa](https://github.com/Torgh/cerber/wiki/Dane-i-kopia-zapasowa) · [Konfiguracja](https://github.com/Torgh/cerber/wiki/Konfiguracja) |
| **Praca nad kodem** | [Kod i testy](https://github.com/Torgh/cerber/wiki/Kod-i-testy): mapa kodu, skrypty i CI. `bun run check` uruchamia wszystko, co musi przejść pull request. |

## Zastrzeżenie

Cerber pomaga pilnować terminów i porządkować korespondencję, ale **nie jest poradą prawną**. Sprawdzaj terminy i przepisy w źródłach, a analizy Claude'a traktuj jako podpowiedź: mogą zawierać błędy. W sporach o pieniądze lub prawa do lokalu skonsultuj się z prawnikiem, na przykład w punkcie nieodpłatnej pomocy prawnej.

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
