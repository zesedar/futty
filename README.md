# Fütty Stopper PWA

Minimalista stopper + számláló PWA, kalibrálható füttyös start/stop vezérléssel.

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
5. Fütty = stopper indítás / megállítás.

A kalibráció, érzékenység, számláló és köridők a böngésző localStorage tárhelyén maradnak.

## Megjegyzések

- Telepíthető PWA-ként HTTPS-en vagy localhoston.
- Mobilon lezárt képernyőn / háttérben a mikrofonos felismerés nem garantált.
- Zajos környezetben állítsd alacsonyabb érzékenységre vagy kalibráld újra.
