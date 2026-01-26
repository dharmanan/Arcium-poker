#!/usr/bin/env bash
set -euo pipefail

OUTFILE=${1:-target/deploy/crypto_bluff-keypair.json}

if ! command -v solana-keygen >/dev/null 2>&1; then
  echo "solana-keygen not found in PATH. Ensure Solana CLI is installed." >&2
  exit 1
fi

mkdir -p "$(dirname "$OUTFILE")"

echo "Recovering program keypair to: $OUTFILE"
echo "When prompted, paste the 12-word seed phrase (no quotes)."
solana-keygen recover --outfile "$OUTFILE"

echo "Recovered pubkey:"
solana-keygen pubkey "$OUTFILE"
