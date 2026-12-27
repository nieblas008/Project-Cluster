#!/bin/sh
# Writes .env with new secrets. Never replaces one that exists.
set -eu
cd "$(dirname "$0")/.."
if [ $# -ne 2 ]; then
  echo "Usage: infra/new-env.sh <domain of the office> <domain for calls>" >&2
  exit 1
fi
if [ -e .env ]; then
  echo ".env already exists. Move it away first if you really want new secrets." >&2
  exit 1
fi
umask 077
cat > .env <<EOF
APP_DOMAIN=$1
LIVEKIT_DOMAIN=$2
POSTGRES_PASSWORD=$(openssl rand -hex 24)
AUTH_SECRET=$(openssl rand -hex 32)
LIVEKIT_API_KEY=cluster$(openssl rand -hex 4)
LIVEKIT_API_SECRET=$(openssl rand -hex 32)
# Set it to true for a while to create the first account. After that, people join by invitation.
OPEN_SIGNUP=true
EOF
echo "Wrote .env. Keep a copy somewhere safe: without it, the database cannot be opened."
