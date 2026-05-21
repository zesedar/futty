# Fütty Stopper PWA

Minimalista stopper + számláló PWA, kalibrálható füttyvezérléssel és magyar TTS visszajelzéssel.

## Futtatás lokálisan

A mikrofon és a service worker miatt ne `file://` alól nyisd meg, hanem localhostról:

```bash
python3 -m http.server 8080
```

Majd nyisd meg:

```text
http://localhost:8080
```

## Használat

1. Nyomd meg a **Mikrofon engedélyezése** gombot.
2. Nyomd meg a **Kalibráció** gombot.
3. Fütyülj kb. 3 másodpercig egyenletes hangmagassággal.
4. Kapcsold be a **Füttyvezérlés** gombot.
5. Válaszd ki a fütty működését futó stoppernél: **Stopper leállítása + számláló +1**, vagy **Köridő mentése + számláló +1**.
6. 0:00-nál a fütty mindig csak elindítja a stoppert, ilyenkor nem emeli a számlálót.
7. Futó stoppernél a fütty a választott mód szerint működik, és TTS-ben visszajelez: „Stopper elindítva”, „Köridő mentve”, vagy „Stopper leállítva”.

A kalibráció, érzékenység, számláló és köridők a böngésző localStorage tárhelyén maradnak.

## Megjegyzések

- Telepíthető PWA-ként HTTPS-en vagy localhoston.
- Mobilon lezárt képernyőn / háttérben a mikrofonos felismerés nem garantált.
- Zajos környezetben állítsd alacsonyabb érzékenységre vagy kalibráld újra.
