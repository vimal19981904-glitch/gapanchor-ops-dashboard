#!/usr/bin/env bash
set -euo pipefail

# GapLink WhatsApp CRM Worker — Oracle Cloud Always-Free Ubuntu Setup
echo "==> Updating apt and installing prerequisites..."
sudo apt-get update -y
sudo apt-get install -y curl git build-essential redis-server

echo "==> Enabling local Redis server..."
sudo systemctl enable redis-server
sudo systemctl start redis-server

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
  echo "==> Installing Node.js 20 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "==> Installing PM2 process manager..."
  sudo npm install -g pm2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -f ".env" ]; then
  cat <<'EOF' > .env
# Shared PostgreSQL Database (same DATABASE_URL used by GapLink Next.js app)
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@db.YOUR_PROJECT.supabase.co:5432/postgres"

# Redis URL (local Redis on Oracle VM)
REDIS_URL="redis://127.0.0.1:6379"

# 32-byte passphrase used to encrypt stored Baileys session creds & Signal keys
SESSION_ENCRYPTION_KEY="change-this-to-a-strong-random-secret"

PORT=4001
LOG_LEVEL=info
EOF
  echo ""
  echo "IMPORTANT: Edit $SCRIPT_DIR/.env with your GapLink DATABASE_URL and SESSION_ENCRYPTION_KEY, then re-run this script!"
  exit 1
fi

echo "==> Installing worker dependencies and generating Prisma Client..."
npm ci || npm install
npm run prisma:generate
npm run build

echo "==> Starting gaplink-wacrm-worker via PM2..."
pm2 delete gaplink-wacrm-worker >/dev/null 2>&1 || true
pm2 start dist/index.js --name gaplink-wacrm-worker --max-memory-restart 350M
pm2 save

echo "==> Configuring PM2 startup hook..."
pm2 startup systemd -u "$USER" --hp "$HOME" || true

echo "==> Done! Check logs with: pm2 logs gaplink-wacrm-worker"
echo "==> Check health with: curl http://127.0.0.1:4001/health"
