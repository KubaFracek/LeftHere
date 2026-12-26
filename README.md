# LeftHere

Minimalistyczna aplikacja PWA (PL / EN) do oznaczania zostawionych rzeczy na mapie **OpenStreetMap**, zaprojektowana w palecie **NT 08-A Moonstone (`#ECE9DF`)** oraz **NT 08-B Night Ink (`#121212`)**.

## Funkcje
- **Zdjęcia z aparatu i galerii** — automatyczna kompresja i zapis lokalnie na urządzeniu (IndexedDB).
- **Mapa OpenStreetMap (Leaflet + Nominatim)** — wyszukiwanie miast i adresów, przesuwanie pinezki, grupowanie wielu rzeczy w jednym miejscu oraz tryb mapy **Moonstone Mono** lub **Kolor OSM**.
- **Pełne zarządzanie wpisami** — nazwa, ilość (z szybkimi przyciskami `− / +`), data zostawienia, notatka, edycja, usuwanie oraz oznaczanie jako **zabrane** (z archiwum i przywracaniem).
- **Wyszukiwanie i filtrowanie** — po nazwie, mieście, notatce oraz statusie (Zostawione / Zabrane / Wszystkie).
- **Kopia zapasowa JSON** — eksport i import wszystkich danych wraz ze zdjęciami.
- **Dwujęzyczność** — przełącznik `PL / EN`.

## Uruchomienie lokalnie

```bash
npm install
npm run dev
```

Aby otworzyć aplikację na telefonie w tej samej sieci Wi-Fi, wejdź na adres `Network` wyświetlony przez Vite (np. `http://192.168.x.x:5173`).

Aby zainstalować ją na telefonie jako pełną aplikację PWA (ikona na ekranie głównym + praca offline), opublikuj zbudowany folder `dist/` (po `npm run build`) na dowolnym darmowym hostingu HTTPS (np. GitHub Pages, Netlify, Cloudflare Pages, Vercel) i w przeglądarce na telefonie wybierz **„Dodaj do ekranu głównego”**.
