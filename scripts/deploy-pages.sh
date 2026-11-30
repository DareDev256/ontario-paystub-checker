#!/bin/bash
# Build and deploy to Cloudflare Pages (project ontario-paystub-checker, serves ontariopaystubchecker.ca).
# Headers come from web/public/_headers (Vite copies it into web/dist). Deploys a staged copy so
# dotfolders like .vercel never go public. Needs wrangler logged in (wrangler whoami).
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
STAGE="$(mktemp -d)/out"
mkdir -p "$STAGE"
rsync -a --exclude '.vercel' --exclude '.env*' --exclude '.git' --exclude '.DS_Store' web/dist/ "$STAGE/"
test -f "$STAGE/_headers" || { echo "refusing: web/dist/_headers missing"; exit 1; }
npx wrangler pages deploy "$STAGE" --project-name ontario-paystub-checker --branch main --commit-dirty=true
echo "check: curl -sI https://ontariopaystubchecker.ca/ | grep -i content-security-policy"
