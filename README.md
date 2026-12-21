<div align="center">

# wexio-desktop

**Desktopová (offline) skladová evidencia wexio pre Linux a Windows**

[![Releases](https://img.shields.io/github/v/release/ubsolutio/wexio-desktop?style=flat-square&label=latest%20release)](../../releases)
[![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows-blue?style=flat-square)]()

</div>

---

> **wexio** je skladová evidencia a fakturácia pre malé firmy: karty skladových položiek, príjemky, výdajky, cenové ponuky, faktúry, dodacie listy, služby, partneri a štatistiky. Toto je jej **desktopová verzia** – beží kompletne lokálne, bez servera a bez internetu.

## ✨ Funkcie

- 📦 **Skladové karty** – ID kódy, jednotky, nákupné/predajné ceny, marže, minimálne stavy
- 📄 **Doklady** – príjemka, výdajka, cenová ponuka, faktúra, dodací list, manko/prebytok, prijaté faktúry
- 🛠️ **Služby** – mesačné tržby, typy služieb, kôš (obnoviteľné vymazávanie) + filtrovanie podľa roku/typu/partnera
- 📊 **Štatistiky** – graf fakturácie, hrubý zisk (FIFO), tržby služieb podľa typu, súhrn DPH po mesiacoch, 3-ročné porovnanie, prehľad partnerov
- 🖨️ **Tlač a PDF** – vlastné okno náhľadu tlače, päta s logom na každej strane, natívny tlačový dialóg, ukladanie do PDF s názvom podľa dokladu
- 📤 **Import/Export** – JSON zálohy, import/Export faktúr, CSV import, kompletný export dát
- 🔒 **Dátové súbory ostávajú u teba** – žiadny cloud, žiadne prihlásenie
- 🔄 **Kontrola aktualizácií** – appka raz za deň porovná svoju verziu s najnovším release tu na GitHube

## 💾 Kde sú uložené dáta

Všetko sa ukladá lokálne do `data.json` (a denných záloh):

| OS | Cesta |
| --- | --- |
| Linux | `~/.local/share/wexio-desktop/data.json` |
| Windows | `C:\Users\<meno>\AppData\Roaming\wexio-desktop\data.json` |

Denná záloha: pri prvom uložení dňa vzniká kópia `backups/data-YYYY-MM-DD.json` (uchováva sa 30 dní).

## 📥 Inštalácia (pre používateľov)

Stiahni najnovší **Release** (vpravo) – žiadna inštalácia netreba:

**Linux (AppImage):**
```bash
chmod +x wexio-<verzia>.AppImage
./wexio-<verzia>.AppImage
# ak systém hlási chybu libfuse: sudo apt install libfuse2
```

**Windows (portable):** stiahni `.exe` a spusť – netreba inštalovať.

## 🚀 Prvé spustenie (vývoj)

```bash
npm install
npm start
```

## 🧱 Ako to funguje

| Súbor | Úloha |
| --- | --- |
| `index.html` | existujúca wexio SPA (s malým offline shimom v hlavičke – odomkne všetky funkcie lokálne) |
| `server.js` | lokálny backend emulujúci `api.php` (načítanie/ukladanie dát, revízie, denné zálohy) |
| `main.js` | Electron obal: spustí backend, otvorí okno, vlastný náhľad tlače a tlačový dialóg |
| `preload.js` | most medzi appkou a Electronom (tlač, dialógy) |

## 📤 Import dát z online verzie (wexio.sk)

1. V online wexio: **Nastavenia → 📤 Export → kompletný export** (prípadne Export JSON fakturácie)
2. Obsah ulož do `data.json` v dátovom priečinku (pozri tabuľku vyššie)
3. Spusť appku – dáta sa pri prvom uložení automaticky prebalia do desktop formátu

## 🔨 Build

```bash
npm run dist:linux   # dist/wexio-<verzia>.AppImage
npm run dist:win     # Windows portable .exe
```

## 🏷️ Verzovanie a vydanie novej verzie

Verzia v `package.json` zodpovedá GitHub tagom (`v1.4.6` → nasleduje `v1.4.7`):

```bash
# 1. úprava kódu + zvýšenie "version" v package.json
git add -A
git commit -m "wexio v1.4.7: popis zmeny"
git push

# 2. push tagu – spustí Actions build a vytvorí release s AppImage
git tag v1.4.7
git push origin v1.4.7
```

Build beží 1–2 minúty (Actions → Build Linux); artefakty sa automaticky pripoja do release.

> ⚠️ Release vždy vytváraj cez `git push origin <tag>`, nie cez `gh release create` – tag vytvorený cez API niekedy nespustí build.
> ⚠️ Zároveň vždy zvýš `VER` v `index.html` – inak appka po vydaní ponúkne „aktualizáciu“ sama na seba.

## ⚖️ Rozsah oproti online verzii

Všetky plány sú odomknuté (ako Legend). Verzia je určená pre **jednu lokálnu firmu**, preto:

- ❌ bez online prihlásenia a viacerých firiem
- ❌ bez Google prihlásenia a synchronizácie s Google Drive
- ❌ bez E2EE šifrovania (dáta chráni iba užívateľský účet OS)
- ❌ bez e-mailových notifikácií (tlač/PDF funguje normálne)

## 📄 Licencia

Súkromný softvér (UNLICENSED). Všetky práva vyhradené. Neoprávnené kopírovanie alebo šírenie je zakázané.

---

*V prípade problémov kontaktuj správcu systému.*
