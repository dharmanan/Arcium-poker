# Deployment

## Network Selection
The hackathon accepts devnet or mainnet, but Arcium currently runs only on devnet. Therefore **devnet** is required.

## Current Deployment
- **Program ID:** `3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa`
- **Cluster Offset:** `456` (Arcium v0.6.3)

## Requirements
- Solana CLI
- Rust toolchain
- Arcium CLI + arcup (v0.6.0)
- Node.js 18+

## Setup Steps (Summary)
1. Install Solana CLI and switch to devnet
2. Create a devnet wallet and request SOL
3. Install Arcium CLI and select version 0.6.0
4. Build the program
5. Deploy to devnet with correct parameters
6. Record the program ID

## Solana CLI
```bash
sh -c "$(curl -sSfL https://release.solana.com/v1.18.0/install)"
solana config set --url https://api.devnet.solana.com
solana config get
```

## Wallet + Airdrop
```bash
solana-keygen new --outfile ~/.config/solana/devnet-wallet.json
solana config set --keypair ~/.config/solana/devnet-wallet.json
solana address
solana airdrop 2
solana balance
```

## Arcium CLI
```bash
cargo install --git https://github.com/arcium-hq/arcium --tag v0.6.0 arcium-cli
cargo install --git https://github.com/arcium-hq/arcium arcup
arcup install
arcup use 0.6.0
arcium --version
```

## Build
```bash
arcium build
```

## Deploy (Devnet)

### ✅ CORRECT Command
```bash
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  -u d
```

### ❌ WRONG (DO NOT USE!)
```bash
# These commands are broken/deprecated!
arcium deploy --devnet
arcium deploy --network devnet
```

### Parameter Explanation
| Parameter | Value | Description |
|-----------|-------|-------------|
| `--cluster-offset` | `456` | Arcium v0.6.3 cluster (recommended) |
| `--recovery-set-size` | `4` | Required for key recovery nodes |
| `-u d` | devnet | Shorthand for devnet |

Update the program ID in the following files after deploy:
- [Anchor.toml](../Anchor.toml)
- [programs/crypto-bluff/src/lib.rs](../programs/crypto-bluff/src/lib.rs)

## Troubleshooting

### "Only N nodes found for key recovery"
Use `--recovery-set-size 4` and `--cluster-offset 456` (has more available nodes).

### RPC failures
Use a reliable RPC like Helius:
```bash
arcium deploy --cluster-offset 456 --recovery-set-size 4 --keypair-path .keys/devnet.json \
  --rpc-url https://devnet.helius-rpc.com/?api-key=YOUR_KEY
```

## Frontend Deploy (Optional)
See [deployment-guide.md](../deployment-guide.md) Phase 7.
