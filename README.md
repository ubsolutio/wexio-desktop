# wexio-desktop

Desktopová (offline) verzia skladovej evidencie **wexio** pre Linux a Windows.

Beží kompletne lokálne – žiadny server, žiadny internet. Dáta sa ukladajú do:

- Linux: `~/.local/share/wexio-desktop/data.json`
- Windows: `C:\Users\<vy>\AppData\Roaming\wexio-desktop\data.json`

## Ako to funguje

- `index.html` – existujúca wexio SPA (s malým offline shimom v hlavičke)
- `server.js` – lokálny backend, ktorý emuluje `api.php` (načítanie/ukladanie dát, revízie, denné zálohy, audit)
- `main.js` – Electron obal: spustí backend a otvorí okno

## Prvý spustenie (vývoj)

```bash
npm install
npm start
```

## Import dát z online verzie

1. V online wexio: Nastavenia → 📤 Export → kompletný export (alebo Export JSON fakturácie)
2. Skopírujte obsah do `data.json` v dátovom priečinku (pozri vyššie), alebo ho najprv premenujte
3. Spustite appku – dáta sa pri prvom uložení automaticky prebalia do desktop formátu

## Build (Linux AppImage)

```bash
npm run dist:linux
```

Výsledok: `dist/wexio-1.0.0.AppImage` – spustiteľný súbor, netreba inštalovať.

## Build (Windows portable)

```bash
npm run dist:win
```

## Denné zálohy

Pri každom uložení sa raz za deň vytvorí kópia `backups/data-YYYY-MM-DD.json` (ponechá 30 dní).

## Obmedzenia oproti online verzii

- bez prihlásenia a viacerých firiem (jedna lokálna "firma")
- bez Google prihlásenia a Google Drive synchronizácie
- bez E2EE šifrovania (dáta sú lokálne; chráni ich iba OS účet)
- bez e-mailov (objednávky, reset hesla) – tlač/PDF funguje normálne
- všetky plány sú odomknuté (ako Legend)
