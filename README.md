# Bolid

**[Zagraj w przeglądarce](https://czubinov.github.io/WRUUUM/)**

![Lunapark: bolidy przed pętlą](og.jpg)

Arcade'owa gra wyścigowa formuł w przeglądarce. Trzy prawdziwe tory (Austria, Bahrajn, Suzuka) i trzy tory arcade (Lunapark, Wulkan, Orbita) z pętlami, skokami i portalami. Power-upy, pięć poziomów AI, próba czasowa z duchem, dwa puchary i online. Bez kroku budowania: zwykłe moduły JS.

## Uruchomienie

```sh
npm start            # http://localhost:8080, serwer gry razem z online i tabelą rekordów
npm test             # testy fizyki, uczciwości AI, wyścigów i serwera
```

Node 20 lub nowszy (testy: 22), żadnych zależności do zainstalowania.

## Sterowanie

| | Klawiatura | Pad | Telefon |
|---|---|---|---|
| Jazda | strzałki / WSAD | gałka i spusty | suwak, gaz działa sam |
| Boost (w locie: beczka) | spacja | X, RB | przycisk |
| Power-up | E / Enter | B | znak nad hamulcem |
| Kamera / powrót na tor / pauza | C / R / Esc | Y / Back / Start | ikony u góry |

## Jak to jest zbudowane

| Katalog | Co robi |
|---|---|
| `js/sim/` | Fizyka, tor, wyścig, AI. Nie zależy od przeglądarki, stały krok 120 Hz |
| `js/gfx/` | Świat 3D, bolidy, efekty, kamery (three.js) |
| `js/ui/`, `js/audio/` | Menu, HUD, sterowanie, syntezowany dźwięk |
| `js/net/` | Online i tabela rekordów |
| `js/game.js` | Spina symulację z obrazem i dźwiękiem |
| `js/circuits.js` | Opis torów arcade z klocków |
| `data/` | Geometria prawdziwych torów i wytrenowane linie jazdy |
| `tools/` | Budowanie torów, trening linii (`bake.mjs`) i walki (`craft.mjs`) |

## Tory arcade

Tor to lista klocków w `js/circuits.js`: prosta, łuk, pętla (`LOOP`), beczka (`ROLL`), skok (`JUMP`), garby (`HOPS`) i portal (`PORTAL`). `js/sim/ribbon.js` skleja z nich wstęgę 3D i sam domyka tor: dobiera długości prostych oznaczonych `fit` i wysokość klocka `fitz`.

Fizyka nie wie nic o pętlach. Dostaje „rozwinięcie” wstęgi na płaszczyznę, a do tego w każdym węźle nachylenie, przechył i wygięcie drogi, które dociskają albo odciążają opony. Dzięki temu gracz i AI jadą dalej na tej samej funkcji `stepCar()`. Nad luką auto leci: działa grawitacja, opór i lekkie sterowanie. Tory klasyczne liczą się co do bitu tak samo jak wcześniej, pilnuje tego test.

- Listwy przyspieszenia: `pad`, rzędy pudełek: `box` (metry od początku klocka albo ułamek jego długości).
- Boost w locie to beczka. Dokończona przed lądowaniem oddaje 20% baterii, niedokończona zabiera prędkość.
- Kto nie doleci, wraca na tor za luką i czeka tyle, ile zajęłaby droga, więc nie da się tym oszukać.

## Power-upy

Zasady są w `js/sim/items.js`, obraz w `js/gfx/items.js`. Można je włączyć na każdym torze poza próbą czasową.

| Power-up | Co robi |
|---|---|
| Turbo | 1,7 s mocnego przyspieszenia |
| Tarcza | 7 s ochrony, zatrzymuje jedno trafienie |
| Olej | plama za autem, na 1 s zabiera ponad połowę przyczepności |
| Rakieta | leci drogą do najbliższego auta z przodu |
| Impuls | gasi silniki w promieniu 45 m |

Losowanie zależy tylko od pozycji w wyścigu: tył stawki częściej dostaje turbo i rakietę, lider olej i tarczę. Zasada jest jedna dla gracza, AI i rywali online.

## AI i uczciwość

Każde auto, gracza i AI, przechodzi przez tę samą funkcję `stepCar()` z tymi samymi stałymi `SPEC`. AI oddaje tylko `steer`, `throttle`, `brake`, `boost` i `item`. Nie ma dopalania ani zwalniania pod gracza.

Najwyższy poziom (Maszyna, wyścigi od 3 okrążeń) jedzie linią wytrenowaną na tej samej fizyce: `tools/bake.mjs` setki tysięcy razy próbuje drobnych zmian toru jazdy i prędkości i zostawia te, które skracają okrążenie bez wyjazdu poza limity. Niższe poziomy używają mniejszej części przyczepności, gorzej trzymają linię i popełniają błędy.

Walkę koło w koło na torach arcade prowadzi `js/sim/craft.js`. AI przewiduje ruch rywali na 4 s i porównuje kilkanaście manewrów: którędy wyprzedzić, kiedy zamknąć wewnętrzną, kiedy odpalić boost. Patrzy tylko na to, co widać na torze: położenia, prędkości i płomienie. Wagi tych decyzji są dostrojone w setkach wyścigów z symulowanym graczem, a `tools/craft.mjs` potrafi szukać lepszych.

Testy w `tests/` sprawdzają to wprost: nagrane wejścia Maszyny odtworzone na zwykłym aucie dają identyczny przejazd, a bardzo dobry symulowany gracz przegrywa z nią nawet z pole position.

Granica: na torach arcade Maszynę potrafi czasem przyblokować robot z reakcją 60 ms, który rusza przed nią i jedzie jej własną linią. Wygrywa 2 z 24 takich wyścigów na Lunaparku, 12 na Orbicie i 19 na Wulkanie (`node tools/craft.mjs --check`). Symulowani gracze z reakcją od 100 ms w górę nie wygrali żadnego z 216.

## Nowy tor

Arcade: dopisz listę klocków w `js/circuits.js`, wpis w `js/tracks.js`, a potem wytrenuj AI: `node tools/bake.mjs <id> --fresh --sec 100`.

Prawdziwy:

1. Dopisz źródło w `tools/build_tracks.py` i uruchom go. Powstanie `data/tracks/<id>.js`.
2. Dodaj wpis w `js/tracks.js` (nazwa, motyw, pobocza) i dekoracje w `js/gfx/decor.js`.
3. `node tools/bake.mjs <id> --fresh --sec 120`, potem jeszcze raz bez `--fresh`, żeby doszlifować.

Po zmianie `SPEC` w `js/sim/car.js` trzeba wytrenować linie od nowa.

## Online

Każdy liczy własne auto, cudze są przewidywane z ostatniego stanu. Boty liczy na starcie gospodarz, a gdy skończy albo wyjdzie, przejmuje je następna osoba, która jeszcze jedzie. Transport jest wymienny, wszystkie trzy są w `js/net/transport.js`:

- `ClaudeRoom`: pokój wbudowany w stronę na claude.ai, bez serwera,
- `Socket`: własny serwer z `server/server.mjs`,
- `Tabs`: karty jednej przeglądarki, do testów.

GitHub Pages udostępnia same pliki, więc działa tam wszystko poza jazdą online i wspólną tabelą rekordów.

Nowy sposób łączenia to klasa z `open`, `set`, `onChange`, `leave` dopisana do `TRANSPORTS`.

Power-upy: każdy rozstrzyga trafienia we własne auto, a użycia rozsyła jako ponumerowane zdarzenia, więc zgubiona paczka niczego nie psuje.

Gracze ufają sobie nawzajem: czasy i pozycje przychodzą od klientów. Do gry ze znajomymi to wystarcza, do publicznych turniejów potrzebna byłaby weryfikacja po stronie serwera.

## Źródła i licencje

Pełne teksty licencji danych: `data/licenses/`.

- Geometria torów: [TUMFTM racetrack-database](https://github.com/TUMFTM/racetrack-database), LGPL-3.0. Tory są poszerzone, a najciaśniejsze nawroty lekko otwarte.
- Wysokości, linia mety, zakręty: [TracingInsights 2024](https://github.com/TracingInsights/2024), MIT.
- [three.js](https://threejs.org) 0.187.0, MIT (`vendor/three-license.txt`).

Nieoficjalny projekt fanowski, bez związku z Formula 1. Zespoły, kierowcy i marki są zmyślone.
