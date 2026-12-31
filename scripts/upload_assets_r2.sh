#!/usr/bin/env bash
# Uploads the large files the app downloads to a Cloudflare R2 bucket.
# Setup and usage: scripts/upload_assets_r2.md
set -euo pipefail

bucket="${1:?Usage: scripts/upload_assets_r2.sh BUCKET_NAME}"
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
year="public, max-age=31536000, immutable"

put() { # local file, key, content type, cache header
  npx --yes wrangler@4 r2 object put "$bucket/$2" --file "$1" --content-type "$3" --cache-control "$4" --remote
}

cdn="https://storage.googleapis.com/mediapipe-models"
for name in hand holistic; do
  file="${name}_landmarker.task"
  curl --fail --silent --show-error --location -o "$work/$file" \
    "$cdn/${name}_landmarker/${name}_landmarker/float16/1/$file"
  put "$work/$file" "mediapipe/$file" application/octet-stream "$year"
done

for stage in letters words; do
  card="$root/public/models/$stage.card.json"
  if [[ ! -f "$card" ]]; then
    echo "No trained $stage model yet, skipped"
    continue
  fi
  model="$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).modelFile' "$card")"
  # The model goes first, so the card never points at a missing file.
  put "$root/public/models/$model" "models/$model" application/octet-stream "$year"
  put "$card" "models/$stage.card.json" application/json "public, max-age=300"
done
echo "Done. Set NEXT_PUBLIC_ASSET_BASE_URL to the bucket's public address."
