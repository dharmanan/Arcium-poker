# Devnet Deployment Information

## Deployment Date
January 23, 2026

## Program Information
- **Program ID:** `3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa`
- **Cluster Offset:** `456` (v0.6.3 - recommended)
- **Recovery Set Size:** `4`

## Accounts
- **MXE Account:** `WTdT9YB66Uo7tQaVJuBZbKUcHVZKq1SNd9yz6YgBGgQ2X3NGrtofhQuRdQrAtXbM2ymAad32ik2B9nM7b9sJ1b6`
- **IDL Account:** `HyhBbVRitPrwpfLKiAhEsmAKyXpTZrjdekBMWpbi3Co1`

## Wallet
- **Keypair Path:** `.keys/devnet.json`
- **Authority:** `Ddyxa8vYswJ8EXRo5QascktEmnsN6KMExYzG6oBbveQu`

## Circuits Deployed
1. `shuffle_and_deal_cards` - Card shuffling and dealing
2. `evaluate_hand` - Poker hand evaluation
3. `prove_entry_fee` - Entry fee verification

## Explorer Links
- Program: https://explorer.solana.com/address/3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa?cluster=devnet

---

## ⚠️ IMPORTANT: Deployment Command

### Correct Command
```bash
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  -u d
```

### ❌ WRONG Command (Don't Use!)
```bash
# This does NOT work as expected!
arcium deploy --devnet
```

The `--devnet` flag is deprecated/broken. You MUST use:
- `--cluster-offset <offset>` - Which Arcium cluster to use (456 recommended)
- `--recovery-set-size <size>` - Required for key recovery (use 4)
- `-u d` or `--rpc-url <url>` - Devnet RPC endpoint

### Available Cluster Offsets
| Offset | Version | Notes |
|--------|---------|-------|
| 123 | v0.5.4 | Older version |
| **456** | **v0.6.3** | **Recommended** |

---

## How to Initialize Computation Definitions

After deployment, run the initialization script:

```bash
npx ts-node scripts/init-devnet.ts
```

Or manually call the init methods from your program.

## Frontend Integration

The frontend `.env` file is already configured:
```
VITE_SOLANA_RPC_URL=https://api.devnet.solana.com
VITE_SOLANA_CLUSTER=devnet
VITE_PROGRAM_ID=3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa
VITE_ARCIUM_CLUSTER_OFFSET=456
```

## Testing on Devnet

```bash
# Build first
arcium build

# Run tests
yarn test
```

## Troubleshooting

### "Only N nodes found for key recovery"
- The cluster doesn't have enough recovery nodes
- Try cluster offset 456 (recommended)
- Contact Arcium team if persists

### Transaction Failures
- Use a reliable RPC provider (Helius, QuickNode)
- Add `--rpc-url https://devnet.helius-rpc.com/?api-key=YOUR_KEY`

### Partial Deployment
- If program deployed but init failed: `--skip-deploy`
- If init succeeded but deploy failed: `--skip-init`

