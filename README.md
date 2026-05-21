# Fütty Stopper PWA

Minimalista stopper + körszámláló PWA, kalibrálható füttyvezérléssel, magyar TTS visszajelzéssel, cél körszámmal, ideális köridővel, köridő-exporttal és mobilos képernyő-ébrentartással.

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
5. Állítsd be a **Cél körszámot**. A `0` azt jelenti, hogy nincs automatikus leállítás.
6. Válaszd ki a fütty működését futó stoppernél:
   - **Utolsó kör mentése és stopper leállítása**
   - **Köridő mentése és folytatás**
7. 0:00-nál a fütty mindig csak elindítja a stoppert, ilyenkor még nem ment kört.
8. A körszámláló mindig a mentett körök darabszámát mutatja.
9. A köridőlista külön mutatja:
   - az adott kör tényleges idejét,
   - az összesített időt,
   - az előző körhöz viszonyított eltérést,
   - ideális köridő megadása esetén az ideális körhöz viszonyított eltérést.
10. A **TTS köridő felolvasása** menüben választható, hogy a TTS mit mondjon:
   - adott kör tényleges ideje,
   - összesített idő,
   - köridő és összesített idő,
   - eltérés az ideális köridőtől,
   - eltérés az előző körtől.
11. A TTS időket másodperc + tizedmásodperc pontossággal, kerekítve olvassa fel.
12. Ha a mentett körök száma eléri a cél körszámot, a stopper automatikusan leáll, és a TTS jelzi a cél elérését.
13. A **Mindent nulláz** gomb a stoppert és minden köridőt töröl. A körszámláló a köridőkből számolódik, ezért ilyenkor szintén nullára áll.
14. A **Képernyő ébren tartása futás közben** opció alapból be van kapcsolva. Futó stopper vagy aktív füttyvezérlés mellett a PWA megpróbálja megakadályozni, hogy a mobil képernyője elsötétüljön vagy lezárjon.
15. A **Mentés** gombbal a köridők CSV fájlba exportálhatók. Az export tartalmazza a tényleges köridőt, az összesített időt, az előző körhöz és az ideális köridőhöz viszonyított eltéréseket is.

A kalibráció, érzékenység, cél körszám, TTS beállítások és köridők a böngésző localStorage tárhelyén maradnak.

## Megjegyzések

- Telepíthető PWA-ként HTTPS-en vagy localhoston.
- A képernyő ébren tartása a Screen Wake Lock API-val működik, ha a böngésző és a rendszer engedi. Alacsony töltöttség, energiatakarékos mód, háttérbe tett app vagy nem támogatott böngésző esetén a rendszer elutasíthatja vagy elengedheti.
- Mobilon háttérbe tett appnál a mikrofonos felismerés továbbra sem garantált; az appot tartsd elöl, látható állapotban.
- Zajos környezetben állítsd alacsonyabb érzékenységre vagy kalibráld újra.
