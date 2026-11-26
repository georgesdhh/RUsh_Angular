#!/bin/bash
# RUsh — lance le back (port 3000) et le front (port 4200) en une commande :  bash start.sh
# Ctrl + C pour tout arrêter.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "❌ Node.js n'est pas installé. Installe la version LTS depuis https://nodejs.org puis relance."
  exit 1
fi
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "❌ Node $(node -v) est trop ancien. Installe Node 24 (LTS) depuis https://nodejs.org puis relance."
  exit 1
fi

if [ ! -f back/.env ]; then
  echo "❌ Il manque le fichier back/.env (les clés Supabase du back)."
  echo "   Copie ton ancien back/.env dans ce dossier, ou fais :  cp back/.env.example back/.env  et remplis-le."
  exit 1
fi
if ! grep -qE '^SUPABASE_SERVICE_ROLE_KEY=.+' back/.env; then
  echo "❌ SUPABASE_SERVICE_ROLE_KEY est vide dans back/.env (Supabase > Project Settings > API Keys > secret)."
  exit 1
fi

if [ ! -d back/node_modules ]; then echo "📦 Installation du back (une seule fois, ~1 min)…"; (cd back && npm install) || exit 1; fi
if [ ! -d front/node_modules ]; then echo "📦 Installation du front (une seule fois, ~1 min)…"; (cd front && npm install) || exit 1; fi

# Arrête les deux serveurs quand on fait Ctrl + C ou qu'on ferme le terminal
trap 'echo; echo "🛑 Arrêt de RUsh"; kill 0' EXIT INT TERM

echo "🚀 Back : http://localhost:3000/api/docs"
(cd back && npm run start:dev) &
sleep 4
echo "🚀 Front : http://localhost:4200  (s'ouvre tout seul dans le navigateur)"
(cd front && npx ng serve --open) &
wait
