#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

case "${1:-demo}" in
  demo)
    export RADAR_DEMO_ONLY=1
    exec npm run start -- --hostname 127.0.0.1 --port 4331
    ;;
  private)
    umask 077
    mkdir -p .market-radar
    settings=.market-radar/presentation-local.env
    if [ ! -s "$settings" ]; then
      printf 'EDITOR_PASSWORD=%s\nSESSION_SECRET=%s\n' "$(openssl rand -hex 16)" "$(openssl rand -hex 32)" > "$settings"
    fi
    chmod 600 "$settings"
    set -a
    . "./$settings"
    set +a
    export LOCAL_DATABASE=1 LOCAL_HTTP=1 RADAR_DEMO_ONLY=0
    export LOCAL_DATABASE_DIR="$PWD/.market-radar/phase-2-reviewed/intake"
    export LOCAL_CLEAN_DATABASE_DIR="$PWD/.market-radar/phase-2-reviewed/clean"
    export PRIVATE_ASSET_DIR="$PWD/.market-radar/phase-2-reviewed/assets"
    if [ -x "$PWD/.market-radar/macos-ocr" ]; then
      export TESSERACT_PATH="$PWD/.market-radar/macos-ocr"
    fi
    exec npm run start -- --hostname 127.0.0.1 --port 4332
    ;;
  *)
    printf 'Usage: sh scripts/presentation.sh demo|private\n' >&2
    exit 2
    ;;
esac
