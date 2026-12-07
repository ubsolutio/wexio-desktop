#!/usr/bin/env bash
# init-github.sh – založí GitHub repo wexio-desktop a nahraje projekt
# Predpoklad: git nainštalovaný, prihlásenie cez `gh auth login` (alebo SSH kľúč)
set -e
cd "$(dirname "$0")"

REPO=wexio-desktop

git init -b main
git add .
git commit -m "wexio-desktop v1.0.0: Electron offline verzia wexio (backend + SPA + CI)"

if command -v gh >/dev/null 2>&1; then
  gh repo create "$REPO" --private --source=. --push
  echo "Hotovo: repo vytvorený a nahraný. Build AppImage: tagni verziu ->"
  echo "  git tag v1.0.0 && git push origin v1.0.0"
  echo "GitHub Actions potom samo zostrojí .AppImage a pripojí ho k Release."
else
  echo "gh CLI nie je nainštalované. Vytvorte si repo na github.com/new (private), potom:"
  echo "  git remote add origin git@github.com:VASE_MENO/$REPO.git"
  echo "  git push -u origin main"
fi
