# Solana Privacy Hackathon - Deployment & Submission Guide

## Network Choice
**Requirement**: Programs must be deployed to Solana **devnet** or **mainnet**.

**Arcium requirement**: Arcium currently runs on **devnet only**.

✅ **Use devnet**.

## Current Deployment
- **Program ID:** `3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa`
- **Cluster Offset:** `456` (Arcium v0.6.3)
- **Explorer:** https://explorer.solana.com/address/3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa?cluster=devnet

## Phase 1: Solana CLI Setup
```bash
sh -c "$(curl -sSfL https://release.solana.com/v1.18.0/install)"
solana config set --url https://api.devnet.solana.com
solana config get
```

## Phase 2: Wallet + Devnet SOL
```bash
solana-keygen new --outfile ~/.config/solana/devnet-wallet.json
solana config set --keypair ~/.config/solana/devnet-wallet.json
solana address
solana airdrop 2
solana balance
```

## Phase 3: Arcium CLI Setup
```bash
cargo install --git https://github.com/arcium-hq/arcium --tag v0.6.0 arcium-cli
cargo install --git https://github.com/arcium-hq/arcium arcup
arcup install
arcup use 0.6.0
arcium --version
```

## Phase 4: Build
```bash
arcium build
```

## Phase 5: Deploy to Devnet

### ✅ CORRECT Command
```bash
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  -u d
```

### ❌ WRONG Command (DO NOT USE!)
```bash
# This is broken/deprecated!
arcium deploy --devnet
```

### Required Parameters
- `--cluster-offset 456` - Arcium v0.6.3 cluster (recommended)
- `--recovery-set-size 4` - Required for threshold key recovery
- `--keypair-path <path>` - Your deployment wallet
- `-u d` - Devnet shorthand (or use `--rpc-url`)

### Available Cluster Offsets (Devnet)
| Offset | Version | Status |
|--------|---------|--------|
| 123 | v0.5.4 | Available |
| **456** | **v0.6.3** | **Recommended** |

Save the Program ID and update:
- [Anchor.toml](Anchor.toml)
- [programs/crypto-bluff/src/lib.rs](programs/crypto-bluff/src/lib.rs)

## Phase 6: Initialize Computation Definitions
After deployment, initialize the circuit definitions:

```bash
npx ts-node scripts/init-devnet.ts
```

## Phase 7: Frontend Deploy (Optional)
```bash
cat > frontend/.env << EOF
VITE_SOLANA_RPC_URL=https://api.devnet.solana.com
VITE_SOLANA_CLUSTER=devnet
VITE_PROGRAM_ID=3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa
VITE_ARCIUM_CLUSTER_OFFSET=456
EOF

cd frontend && npm run build
```

Deploy via Vercel or Netlify.

## Troubleshooting

### "Only N nodes found for key recovery"
This error means the cluster doesn't have enough recovery nodes. Solution:
1. Use cluster offset `456` (recommended, has more nodes)
2. Ensure `--recovery-set-size 4` is specified
3. Contact Arcium Discord if issue persists

### Transaction Failures on Deployment
Use a reliable RPC provider:
```bash
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  --rpc-url https://devnet.helius-rpc.com/?api-key=YOUR_KEY
```

### Partial Deployment Recovery
If deployment fails midway:
- Program deployed but MXE init failed: Add `--skip-deploy`
- MXE init succeeded but program failed: Add `--skip-init`

### 🚨 CRITICAL: MXE Keys Finalization

**This is the most commonly missed step!** After `arcium deploy`, MPC will NOT work until MXE keys are finalized.

#### MXE Lifecycle
```
1. arcium deploy        → Program deploy + MXE account init + keygen queued
2. Cluster nodes        → Keygen computation (0/2 → 1/2 → 2/2)
3. finalize-mxe-keys    → Activate the keys ← OFTEN FORGOTTEN!
4. MPC ready            → MPC operations now work
```

#### Check MXE Key Status
```bash
arcium mxe-keys -u devnet <PROGRAM_ID>
```

| Output | Action Needed |
|--------|---------------|
| `Pending confirmations: 0/2` | Run `requeue-mxe-keygen` |
| `Pending confirmations: 1/2` | Wait for cluster nodes |
| `Pending confirmations: 2/2` | Run `finalize-mxe-keys` NOW! |
| Shows x25519, ed25519, elgamal | ✅ Done! |

#### If Stuck at 0/2
```bash
arcium requeue-mxe-keygen \
  -u devnet \
  -o 456 \
  -k .keys/devnet.json \
  <PROGRAM_ID>
```

#### Finalize Keys (REQUIRED!)
```bash
arcium finalize-mxe-keys \
  -u devnet \
  -o 456 \
  -k .keys/devnet.json \
  <PROGRAM_ID>
```

#### Verify
```bash
arcium mxe-keys -u devnet <PROGRAM_ID>
# Must show: x25519_pubkey, ed25519_verifying_key, elgamal_pubkey
```

> ⚠️ **Without finalization, ALL MPC operations fail with `MxeKeysNotSet` error!**

## Submission Checklist
- Public GitHub repo
- README with demo link + Program ID
- Devnet explorer link
- 3-minute demo video

## Tests
```bash
arcium test
```

## Docs Structure
```
docs/
├── ARCHITECTURE.md
├── PRIVACY.md
├── DEPLOYMENT.md
└── API.md
```# Solana Privacy Hackathon - Deployment & Submission Guide

## 🎯 NET NET: Hangi Network?

### Hackathon Requirement (Resmi)

```
"All programs must be deployed to Solana devnet or mainnet"
```

**Açık Tercih**: DEVNET veya MAINNET (ikisi de kabul)

### Arcium Requirement

```
Arcium Public Testnet: Solana DEVNET
```

**Arcium şu anda sadece DEVNET'te çalışıyor**

---

## ✅ CEVAP: DEVNET Kullan!

### Neden DEVNET?

1. ✅ **Hackathon kabul ediyor** ("devnet or mainnet")
2. ✅ **Arcium sadece devnet'te** (testnet = devnet on Solana)
3. ✅ **Ücretsiz SOL** (faucet'ten alabilirsin)
4. ✅ **Risk yok** (gerçek para değil)
5. ✅ **Hızlı test** (mainnet kadar kalabalık değil)

### MAINNET Kullanmalı mıyım?

❌ **HAYIR** - Şu sebeplerle:
- Arcium henüz mainnet'te değil (Mainnet Alpha yakında)
- Gerçek SOL gerekir (pahalı)
- Hackathon için gerek yok
- Risk var (bug olursa gerçek para kaybı)

**Özet**: DEVNET ile gidiyorsun, sorun yok! 🎯

---

## 🛠️ DEVNET Deployment - Adım Adım

### Faz 1: Solana CLI Setup

```bash
# Solana CLI kur (eğer yoksa)
sh -c "$(curl -sSfL https://release.solana.com/v1.18.0/install)"

# Devnet'e geç
solana config set --url https://api.devnet.solana.com

# Confirm
solana config get
# Output: RPC URL: https://api.devnet.solana.com
```

### Faz 2: Wallet Oluştur & SOL Al

```bash
# Yeni keypair oluştur
solana-keygen new --outfile ~/.config/solana/devnet-wallet.json

# Veya mevcut wallet'ı kullan
solana config set --keypair ~/.config/solana/devnet-wallet.json

# Address'ini göster
solana address

# DEVNET SOL al (ücretsiz!)
solana airdrop 2

# Eğer airdrop çalışmazsa:
# Web faucet kullan: https://faucet.solana.com/
# Address'ini gir, 2 SOL iste

# Balance kontrol et
solana balance
# Output: 2 SOL
```

**NOT**: Devnet SOL gerçek para değil, test için!

### Faz 3: Arcium CLI Setup

```bash
# Arcium CLI kur
cargo install --git https://github.com/arcium-hq/arcium --tag v0.6.0 arcium-cli

# Arcium version manager
cargo install --git https://github.com/arcium-hq/arcium arcup
arcup install

# Version seç
arcup use 0.6.0

# Confirm
arcium --version
# Output: arcium-cli 0.6.0
```

### Faz 4: Proje Build

```bash
cd crypto-bluff

# Build Solana program
arcium build

# Output:
# - target/deploy/crypto_bluff.so (program binary)
# - target/idl/crypto_bluff.json (interface)
```

### Faz 5: Deploy to DEVNET

#### ✅ CORRECT Command
```bash
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  -u d
```

#### ❌ WRONG (DO NOT USE!)
```bash
# These commands are broken/deprecated!
arcium deploy --devnet
arcium deploy --network devnet
```

```bash
# Output (örnek):
# Program Id: 3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa
# Transaction signature: 5tY...3pQ

# Program ID'ni kaydet (önemli!)
export PROGRAM_ID=3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa
```

### Faz 6: MXE (Arcium) Setup

```bash
# Arcium için keypair'ler oluştur
solana-keygen new --outfile arcium-node-keypair.json
solana-keygen new --outfile arcium-callback-keypair.json
openssl genpkey -algorithm Ed25519 -out arcium-identity.pem

# SOL yükle (callback için daha fazla gerekir)
solana airdrop 5 $(solana address --keypair arcium-callback-keypair.json) -u devnet
solana airdrop 2 $(solana address --keypair arcium-node-keypair.json) -u devnet

# Arcium node setup (optional, ama MXE için gerekli)
# node-config.toml oluştur
cat > node-config.toml << EOF
[node]
offset = $(shuf -i 10000000-99999999 -n 1)
hardware_claim = 0
starting_epoch = 0
ending_epoch = 9223372036854775807

[network]
address = "0.0.0.0"

[solana]
endpoint_rpc = "https://api.devnet.solana.com"
endpoint_wss = "wss://api.devnet.solana.com"
cluster = "Devnet"
commitment.commitment = "confirmed"
EOF

# Arcium accounts initialize et
arcium init-arx-accs \
  --keypair-path arcium-node-keypair.json \
  --callback-keypair-path arcium-callback-keypair.json \
  --peer-keypair-path arcium-identity.pem \
  --node-offset $(shuf -i 10000000-99999999 -n 1) \
  --ip-address $(curl -s https://ipecho.net/plain) \
  --rpc-url https://api.devnet.solana.com
```

### Faz 7: Frontend Deploy

```bash
cd app

# Environment variables (.env.local)
cat > .env.local << EOF
NEXT_PUBLIC_SOLANA_NETWORK=devnet
NEXT_PUBLIC_PROGRAM_ID=$PROGRAM_ID
NEXT_PUBLIC_MXE_PROGRAM_ID=<arcium-mxe-id>
NEXT_PUBLIC_RPC_URL=https://api.devnet.solana.com
EOF

# Build
npm run build

# Deploy (Vercel kullanarak)
npm install -g vercel
vercel --prod

# Veya Netlify
npm install -g netlify-cli
netlify deploy --prod

# Output: https://your-app.vercel.app
```

---

## 📝 Submission Requirements Checklist

### 1. Code (GitHub)

```bash
# GitHub repo oluştur
git init
git add .
git commit -m "Initial commit: BlöfChain - Privacy Poker"

# Remote ekle
git remote add origin https://github.com/YOUR_USERNAME/blofchain.git
git push -u origin main

# Public yap (Settings > General > Change visibility)
```

**README.md** (mutlaka ekle):

```markdown
# BlöfChain - On-Chain Poker with Privacy

Privacy-preserving poker game built with Arcium on Solana.

## 🎮 Live Demo
https://blofchain.vercel.app

## 🔗 Devnet Deployment
- Program ID: `3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa`
- Cluster Offset: `456` (Arcium v0.6.3)
- Network: Solana Devnet
- Explorer: https://explorer.solana.com/address/3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa?cluster=devnet

## 🚀 Setup

### Prerequisites
- Node.js 18+
- Rust 1.70+
- Solana CLI
- Arcium CLI v0.6.0

### Installation
```bash
# Clone repo
git clone https://github.com/YOUR_USERNAME/blofchain.git
cd blofchain

# Install Solana program dependencies
arcium build

# Install frontend dependencies
cd app
npm install
```

### Run Locally
```bash
# Terminal 1: Local validator
solana-test-validator

# Terminal 2: Deploy program (localnet)
arcium deploy

# Terminal 3: Run frontend
cd app
npm run dev
```

### Deploy to Devnet
```bash
# ✅ CORRECT Command
arcium deploy \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --keypair-path .keys/devnet.json \
  -u d
```

## 🏗️ Architecture

[Diagram buraya]

- **Solana Program**: Game state management (Anchor)
- **Arcium MPC**: Card dealing, hand evaluation (private)
- **Frontend**: Next.js + TypeScript + Tailwind

## 🔐 Privacy Features

- Cards remain encrypted until showdown
- Only card owner can decrypt their cards
- Verifiable randomness for shuffling
- No information leakage

## 📜 License
MIT
```

### 2. Demo Video (3 dakika MAX)

**Script**:

```
[0:00-0:30] Hook & Problem
"Ever wanted to play poker on-chain? 
But transparency = no private cards = no game.
BlöfChain solves this with Arcium."

[0:30-1:30] Solution Demo
[Live demo: Create game, join, deal cards, bet, showdown]

[1:30-2:30] Technical Highlights
"Arcium's MPC keeps cards encrypted.
Only you can see your cards.
Provably fair shuffling.
MEV-protected betting."

[2:30-3:00] Impact & CTA
"First truly private poker on-chain.
Try it at blofchain.vercel.app
Built with Arcium on Solana Devnet."
```

**Tools**:
- Screen recording: OBS Studio (free)
- Video editing: DaVinci Resolve (free)
- Upload: YouTube (unlisted)

**Video Requirements**:
- ✅ 3 minutes max
- ✅ 1080p minimum
- ✅ Clear audio
- ✅ Show live demo
- ✅ Include program ID on screen

### 3. Deployment Proof

**Explorer Screenshot**:

1. Go to: https://explorer.solana.com/address/3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa?cluster=devnet
2. Screenshot program info
3. Include in README.md

**Transaction Example**:

```bash
# Test transaction yap
solana transfer <recipient> 0.01 --allow-unfunded-recipient

# Transaction ID'yi kaydet
# Explorer'da görüntüle:
https://explorer.solana.com/tx/YOUR_TX_ID?cluster=devnet
```

### 4. Documentation

**docs/** folder structure:

```
docs/
├── ARCHITECTURE.md     # System design
├── PRIVACY.md          # Privacy features explained
├── DEPLOYMENT.md       # How we deployed
└── API.md              # Program API reference
```

---

## 🔍 Test Etme (Önemli!)

### Solana Program Test

```bash
# Unit tests
arcium test

# Integration test
arcium test --skip-local-validator
```

### Frontend Test

```bash
cd app

# Run development server
npm run dev

# Test scenarios:
# 1. Connect wallet (Phantom devnet)
# 2. Create game
# 3. Join game (farklı wallet)
# 4. Deal cards
# 5. Place bets
# 6. Showdown
# 7. Check winner
```

### MPC Test

```bash
# Arcium MPC test
arcium test-mpc --computation shuffle-deck
arcium test-mpc --computation deal-cards
arcium test-mpc --computation evaluate-hand
```

---

## 🐛 Common Issues & Fixes

### Issue 1: Airdrop Çalışmıyor

```bash
# Solution 1: Web faucet kullan
# https://faucet.solana.com/

# Solution 2: RPC değiştir
solana config set --url https://rpc.ankr.com/solana_devnet
solana airdrop 2
```

### Issue 2: Program Deploy Failed

```bash
# Error: "Insufficient funds"
# Solution: Daha fazla SOL al
solana airdrop 5

# Error: "Program too large"
# Solution: Optimize build
cargo build-sbf --release
```

### Issue 3: Arcium Node Çalışmıyor

```bash
# Check logs
docker logs arx-node

# Restart node
docker restart arx-node

# Re-initialize
arcium init-arx-accs [options]
```

---

## 📤 Final Submission

### 1. GitHub Link

```
https://github.com/YOUR_USERNAME/blofchain
```

### 2. Demo Video Link

```
https://youtube.com/watch?v=YOUR_VIDEO_ID
```

### 3. Live Demo Link

```
https://blofchain.vercel.app
```

### 4. Program ID

```
Program ID: 3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa
Cluster Offset: 456 (Arcium v0.6.3)
Network: Solana Devnet
Explorer: https://explorer.solana.com/address/3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa?cluster=devnet
```

### 5. Additional Info

```
- Track: Arcium Bounty ($10,000)
- Category: Best Overall App / Most Encrypted Potential
- Privacy Tech: Arcium MPC
- Frontend: Next.js + TypeScript + Tailwind
- Smart Contract: Rust + Anchor + Arcis
```

### Submit Via

**Solana Typeform**:
https://solanafoundation.typeform.com/privacyhack

**Deadline**: February 1, 2026

---

## ✅ Pre-Submission Checklist

**Code**:
- [ ] Code on GitHub (public)
- [ ] README.md (setup instructions)
- [ ] LICENSE file (MIT recommended)
- [ ] Clean code (no console.logs)
- [ ] Comments in code

**Deployment**:
- [ ] Program deployed to devnet
- [ ] Frontend deployed (Vercel/Netlify)
- [ ] MXE configured
- [ ] All transactions verified on explorer

**Demo**:
- [ ] 3-minute video recorded
- [ ] Uploaded to YouTube
- [ ] Quality check (audio, video)
- [ ] Show program ID in video

**Documentation**:
- [ ] Architecture diagram
- [ ] Privacy features explained
- [ ] Setup instructions clear
- [ ] API documented

**Testing**:
- [ ] Program tests pass
- [ ] Frontend tested (multiple wallets)
- [ ] MPC computations work
- [ ] No critical bugs

---

## 🎯 Judge'ların Ne Bakacak?

### Technical Excellence (40%)
- Code quality
- Architecture design
- Privacy implementation
- Error handling
- Test coverage

### Innovation (30%)
- Novel use case
- Creative privacy solution
- Beyond basic examples
- Unique approach

### User Experience (20%)
- UI/UX quality
- Easy to use
- Clear instructions
- Responsive design

### Presentation (10%)
- Demo video quality
- Documentation clarity
- README completeness

---

## 💰 Hangi Bounty'ye Başvuracaksın?

**Arcium Bounty Kategorileri**:

1. **Best overall app** ($5,000)
   - En iyi genel uygulama
   - Technical + UX + Innovation

2. **Best integration into existing app** ($3,000)
   - Mevcut uygulamaya entegrasyon
   - (Senin projene uymuyor)

3. **Most <encrypted> potential** ($1,000 x 2)
   - En çok privacy potansiyeli
   - Privacy showcase

**Senin İçin**: 1 veya 3 (ikisine de başvurabilirsin!)

---

## 🚀 Son Tavsiyeler

### 1. Erken Deploy Et

Hackathon bitiminden 2-3 gün önce deploy et. Son gün server çökebilir.

### 2. Backup Al

```bash
# Program keypair backup
cp ~/.config/solana/devnet-wallet.json ~/backup/

# Arcium keypairs backup
cp arcium-*.json ~/backup/
cp *.pem ~/backup/
```

### 3. Documentation > Code

Judge'lar kodu okumadan önce README'yi okur. README'nin mükemmel olması çok önemli.

### 4. Video = Satış

Demo video senin satış sunumun. Hikaye anlat, problem-solution göster, excitement yarat.

### 5. Community'de Aktif Ol

Discord'da aktif ol, sorular sor, diğer projelerle konuş. Networking önemli.

---

## 📊 Deployment Timeline

```
Gün 1-10: Development
Gün 11-12: Local testing
Gün 13: Devnet deployment
Gün 14: Frontend deployment
Gün 15-16: End-to-end testing
Gün 17: Bug fixing
Gün 18: Demo video çekimi
Gün 19: Documentation yazma
Gün 20: Final submission

Deadline: February 1
```

---

## 🔗 Önemli Linkler

| Kaynak | Link |
|--------|------|
| Solana Devnet Explorer | https://explorer.solana.com/?cluster=devnet |
| Devnet Faucet | https://faucet.solana.com/ |
| Arcium Docs | https://docs.arcium.com/developers |
| Arcium Testnet | https://www.arcium.com/testnet |
| Hackathon Submission | https://solanafoundation.typeform.com/privacyhack |
| Solana Docs | https://solana.com/docs |

---

## ❓ FAQ

**Q: Devnet SOL gerçek mi?**
A: Hayır, test için. Gerçek değeri yok.

**Q: Mainnet'e de deploy etmeliyim?**
A: Hayır, gerek yok. Devnet yeterli ve Arcium sadece devnet'te.

**Q: Program ID nasıl paylaşırım?**
A: README.md'ye yaz, demo video'da göster, submission form'a gir.

**Q: Arcium node çalıştırmalı mıyım?**
A: Opsiyonel. Arcium'un public testnet node'ları kullanabilirsin. Ama kendi node'unu çalıştırırsan bonus puan alabilirsin.

**Q: Frontend deploy etmeden submit edebilir miyim?**
A: Teknik olarak evet ama şiddetle tavsiye edilmez. Judge'lar canlı demo görmek ister.

**Q: Video 3 dakikayı geçerse?**
A: Disqualify edilebilirsin. 2:55'te kes, güvenli tarafta kal.

---

**ÖZET**: DEVNET kullan, erken deploy et, iyi dokümantasyon yaz, mükemmel demo video çek. Başarılar! 🚀

---

*Bu guide crypto-project-analyst skill'i kullanılarak hazırlanmıştır.*
