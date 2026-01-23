# Arcium Poker / Bluff

Privacy-first poker game built on Solana using Arcium's Multi-Party Computation (MPC) framework. All sensitive game data (cards, shuffling, hand evaluation) is processed through confidential computations.

## Communication Rule
- We always converse in Turkish.
- The application and all content (code, docs, UI copy) are in English.

## Structure
- `programs/crypto-bluff`: Anchor on-chain program with Arcium MPC integration
- `encrypted-ixs`: Arcium confidential instructions (circuits)
- `frontend`: React-based poker table UI
- `tests`: Anchor/Arcium tests
- `scripts`: Deployment and initialization scripts
- `build`: Compiled Arcium circuits (.arcis files)

## Quick Start
```bash
# Install dependencies
yarn install

# Build the program and circuits
arcium build

# Run tests (localnet)
arcium test
```

## Devnet Deployment

### Current Deployment
- **Program ID:** `FWDcJPGqsYyAcU9ic2CX8ndwhYoys24bVUeHTNNNHaYA`
- **Cluster Offset:** `456` (Arcium v0.6.3)
- **Explorer:** https://explorer.solana.com/address/FWDcJPGqsYyAcU9ic2CX8ndwhYoys24bVUeHTNNNHaYA?cluster=devnet

### Deploy Command
```bash
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  -u d
```

### Available Cluster Offsets (Devnet)
| Offset | Version | Status |
|--------|---------|--------|
| 123 | v0.5.4 | Available |
| 456 | v0.6.3 | **Recommended** |

---

## ⚠️ Important: Deployment Troubleshooting

### The `--devnet` Flag Mistake

**WRONG (Old/Deprecated):**
```bash
# DO NOT USE - This flag doesn't work as expected!
arcium deploy --devnet
```

**CORRECT:**
```bash
# Use --cluster-offset and --recovery-set-size explicitly
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  -u d
```

### Recovery Node Requirement

When deploying to devnet, you MUST specify `--recovery-set-size 4`. This is the number of nodes required for threshold cryptography key recovery. 

If you see this error:
```
Error: Only 3 nodes outside the cluster were found for key recovery, but 4 were requested
```

It means:
1. The cluster doesn't have enough recovery nodes available
2. Try a different cluster offset (456 is recommended)
3. Contact Arcium team if the issue persists

### RPC Reliability

The default Solana RPC can be unreliable. For better results, use a dedicated RPC provider:
```bash
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  --rpc-url https://devnet.helius-rpc.com/?api-key=YOUR_KEY
```

### Partial Deployment Recovery

If deployment fails midway:
- Program deployed but MXE init failed: Use `--skip-deploy`
- MXE init succeeded but program failed: Use `--skip-init`

```bash
# Skip program deployment, only init MXE
arcium deploy --cluster-offset 456 --recovery-set-size 4 --keypair-path .keys/devnet.json -u d --skip-deploy

# Skip MXE init, only deploy program
arcium deploy --cluster-offset 456 --recovery-set-size 4 --keypair-path .keys/devnet.json -u d --skip-init
```

---

## Circuits (Confidential Instructions)

| Circuit | Description | File Size |
|---------|-------------|-----------|
| `shuffle_and_deal_cards` | Secure card shuffling and dealing | 6.4 MB |
| `evaluate_hand` | Poker hand strength evaluation | 85 KB |
| `prove_entry_fee` | Entry fee verification | 85 KB |

### Initialize Computation Definitions (After Deploy)
```bash
npx ts-node scripts/init-devnet.ts
```

---

## Frontend

```bash
cd frontend
npm install
npm run dev
```

Environment variables (`.env`):
```
VITE_SOLANA_RPC_URL=https://api.devnet.solana.com
VITE_SOLANA_CLUSTER=devnet
VITE_PROGRAM_ID=FWDcJPGqsYyAcU9ic2CX8ndwhYoys24bVUeHTNNNHaYA
VITE_ARCIUM_CLUSTER_OFFSET=456
```

---

## Hackathon Checklist
See [docs/HACKATHON_CHECKLIST.md](docs/HACKATHON_CHECKLIST.md).

## Detailed Deployment Guide
See [DEVNET_DEPLOYMENT.md](DEVNET_DEPLOYMENT.md) for full deployment information.

---

## Key Files

| File | Purpose |
|------|---------|
| `Anchor.toml` | Anchor framework configuration |
| `Arcium.toml` | Arcium localnet configuration |
| `.keys/devnet.json` | Deployment wallet keypair |
| `programs/crypto-bluff/src/lib.rs` | Main program with `declare_id!` |
| `encrypted-ixs/*.arcis` | Source circuits |
| `build/*.arcis` | Compiled circuits |
| `frontend/.env` | Frontend environment config |
