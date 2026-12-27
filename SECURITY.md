# Bezpieczeństwo

## Zgłaszanie luki

**Nie otwieraj publicznego zgłoszenia.** Zgłoś lukę prywatnie przez
[Report a vulnerability](https://github.com/Torgh/cerber/security/advisories/new). Zobaczy ją tylko opiekun projektu.

Napisz, co mógłby zrobić atakujący, jak to powtórzyć i której wersji (commita) używasz. Nie dołączaj prawdziwych
pism, skanów, e-maili ani kluczy.

Cerbera rozwija jedna osoba w wolnym czasie. Odpowiedź przyjdzie tak szybko, jak to możliwe, a jeśli chcesz,
Twoje nazwisko znajdzie się w opisie poprawki.

## Wspierane wersje

Poprawki bezpieczeństwa trafiają tylko do `main`.

## Co jest luką

Cerber to osobista aplikacja na Twoim komputerze: zobacz [zasady bezpieczeństwa](README.md#bezpieczeństwo).
Luką jest na przykład:

- strona internetowa, skan albo e-mail, które mogą odczytać lub zmienić Twoje sprawy, pisma albo ustawienia
- sposób na wysłanie pisma bez Twojego potwierdzenia w aplikacji
- hasło do poczty, które trafia do kopii zapasowej, wydruku albo logu
- sposób na obejście ograniczenia do `localhost`

Wystawianie serwera do internetu nie jest wspierane, więc problemy, które tego wymagają, nie są lukami. Zwykłe
zgłoszenie na ich temat jest mile widziane.
