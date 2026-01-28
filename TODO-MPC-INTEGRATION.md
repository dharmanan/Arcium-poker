# MPC Gizlilik Entegrasyonu - TODO Listesi

## Mevcut Durum ✅
- [x] `prove_entry_fee` circuit çalışıyor
- [x] Arcium devnet cluster (offset 456) bağlantısı aktif
- [x] MPC callback mekanizması çalışıyor
- [x] Frontend akışı tamamlandı (Create Game → Private Entry → Enter Table)

## Güncel Tespitler (28 Ocak 2026)
- [ ] **Showdown akışı eksik:** `evaluate_hand_v2` Rust tarafında yok (lib.rs içinde `queue_evaluate_hand` ve callback bulunmuyor).
- [ ] **Reset/Resolve instruction eksik:** Frontend `resetHand` ve `resolveShowdown` çağırıyor ama program tarafında instruction yok.
- [ ] **Bot betleri takılıyor:** Bot raise miktarı bazen mevcut chip'i aşıyor → `InsufficientChips` ile tur kilitleniyor.
- [ ] **UI senkronu eksik:** On-chain `player_state` (chips/current_bet/has_folded) UI oyuncularına yansımıyor → çağrı miktarları ve bakiyeler yanlış görünüyor.
- [ ] **Devnet executor/callback sorunu:** Computation finalize oluyor ama callback submit edilmiyor → devnet'te gerçek MPC sonucu gelmiyor. UI fallback zorunlu.

## Yapılacaklar 🚀

### 1. `shuffle_and_deal_cards_v3` Circuit Entegrasyonu
**Amaç:** Kartları gizli olarak karıştır ve dağıt

#### 1.1 Circuit Durumunu Kontrol Et
- [x] `build/shuffle_and_deal_cards_v3.arcis` dosyasını kontrol et
- [x] CompDef initialize edilmiş mi kontrol et
- [x] Circuit finalize edilmiş mi kontrol et

#### 1.2 Program Tarafı (Rust)
- [x] `queue_shuffle_and_deal_cards` instruction'ını incele (`programs/crypto-bluff/src/lib.rs`)
- [x] Circuit input parametrelerini doğrula:
  - `deck_seed` (random seed for shuffling)
  - `player_count` (oyuncu sayısı)
  - `cards_per_player` (her oyuncuya kaç kart)
- [x] Callback function'ı incele (`shuffle_and_deal_cards_callback`)
- [x] Şifreli kartları `PlayerState.hand` alanına kaydet

#### 1.3 Frontend Tarafı
- [x] `solanaGameService.ts`'e `queueShuffleAndDealCards` fonksiyonu ekle
- [x] "Start Hand" butonuna MPC kart dağıtım akışı ekle
- [~] Her oyuncunun kendi kartlarını decrypt etmesi için UI ekle (hero + community görünür; multi-player reveal eksik)

#### 1.4 Test
- [ ] Kart dağıtım transaction'ını test et
- [ ] Explorer'da şifreli kart datası görünmeli
- [ ] Her oyuncu sadece kendi kartlarını görebilmeli

---

### 2. `evaluate_hand_v2` Circuit Entegrasyonu
**Amaç:** Showdown'da elleri gizli olarak karşılaştır

#### 2.1 Circuit Durumunu Kontrol Et
- [ ] `build/evaluate_hand_v2.arcis` dosyasını kontrol et
- [ ] CompDef initialize edilmiş mi kontrol et
- [ ] Circuit finalize edilmiş mi kontrol et

#### 2.2 Program Tarafı (Rust)
- [x] `queue_evaluate_hand` instruction'ı eklendi
- [ ] Circuit input parametrelerini doğrula:
  - `encrypted_hands[]` (şifreli eller)
  - `community_cards[]` (ortak kartlar - varsa)
- [x] Callback function'ı eklendi (`evaluate_hand_callback`)
- [~] Kazananı belirle ve pot'u dağıt (devnet fallback: aktif oyunculara split; gerçek MPC sonucu localnet)

#### 2.3 Frontend Tarafı
- [ ] `solanaGameService.ts`'e `queueEvaluateHand` fonksiyonu ekle
- [ ] "Showdown" butonuna MPC el değerlendirme akışı ekle
- [ ] Kazanan announcement UI'ı ekle

#### 2.4 Test
- [ ] El değerlendirme transaction'ını test et
- [ ] Kazanan doğru belirlenmeli
- [ ] Kaybedenlerin elleri görünmemeli (opsiyonel reveal)

---

### 3. Tam Oyun Akışı Entegrasyonu

#### 3.1 Oyun Durumu Yönetimi
- [ ] `GameStatus` enum'una yeni durumlar ekle:
  - `ShufflingCards` - Kartlar karıştırılıyor
  - `WaitingForMPC` - MPC callback bekleniyor
- [ ] Her MPC işlemi için timeout/retry mekanizması

#### 3.4 Eksik Instruction'lar
- [x] `reset_hand` instruction (pot/current_bet/hand reset + next hand)
- [x] `resolve_showdown` instruction (winners + chips dağıtımı)

#### 3.2 Multi-Player Desteği
- [ ] Host olmayan oyuncular için `joinGame` akışı test et
- [ ] Her oyuncunun kendi private key'i ile decrypt yapması
- [ ] Oyuncu senkronizasyonu (herkes hazır mı?)

#### 3.3 Betting Round Entegrasyonu
- [ ] Bet/Call/Raise/Fold aksiyonları MPC ile mi olacak?
- [ ] Chip bakiyesi gizli mi olacak?
- [ ] Bot/Frontend bet miktarı için on-chain `player_state` senkronu

---

### 4. UI/UX İyileştirmeleri

#### 4.1 MPC Durumu Göstergesi
- [ ] "MPC Processing..." animasyonu
- [ ] Tahmini bekleme süresi göster
- [ ] Hata durumunda retry butonu

#### 4.2 Kart Görselleştirme
- [ ] Şifreli kartlar için "?" veya arka yüz göster
- [ ] Kendi kartların açık görünsün
- [ ] Showdown animasyonu

#### 4.3 Privacy İndikatörü
- [ ] "🔒 Privacy Protected by Arcium MPC" badge'i
- [ ] Hangi verilerin gizli olduğunu gösteren tooltip

---

### 5. Hackathon Demo Hazırlığı

#### 5.1 Demo Senaryosu
1. Cüzdan bağla
2. Chip satın al (0.1 SOL → 5000 chips)
3. Oyun oluştur (MPC entry proof)
4. Kart dağıtımı (MPC shuffle)
5. Betting round
6. Showdown (MPC evaluate)
7. Kazanan açıklanır

#### 5.2 Dokümantasyon
- [ ] README.md güncelle - MPC akışını açıkla (devnet fallback + localnet gerçek MPC)
- [ ] Mimari diyagram ekle
- [ ] Video demo kaydet

#### 5.3 Fallback Planı
- [ ] MPC timeout durumunda demo mode
- [ ] Devnet sorunlarında lokalnet alternatifi

---

## Teknik Notlar

### Circuit Input Formatları

**shuffle_and_deal_cards:**
```
Input 0 (Mxe): { mxe_nonce: u128 }
Input 1 (Shared): { client_pubkey: x25519, client_nonce: u128, deck_seed: u256 }
```

**evaluate_hand_v2:**
```
Input 0 (Mxe): { mxe_nonce: u128 }
Input 1 (Shared): { player_hands: [[u8; 5]; N], community_cards: [u8; 5] }
```

### Önemli Adresler
- **Program ID:** `3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa`
- **Arcium Program:** `Arcj82pX7HxYKLR92qvgZUAd7vGS1k4hQvAFcPATFdEQ`
- **Cluster Offset:** `456`
- **RPC:** `https://api.devnet.solana.com`

### Dosya Konumları
- Circuits: `encrypted-ixs/`
- Build output: `build/`
- Program: `programs/crypto-bluff/src/`
- Frontend: `frontend/`
- Scripts: `scripts/`

---

## Öncelik Sırası
1. **shuffle_and_deal_cards** - En önemli, poker'in özü
2. **evaluate_hand** - Showdown için gerekli
3. **UI/UX** - Demo için görsellik
4. **Dokümantasyon** - Hackathon jürisi için

---

**Son Güncelleme:** 25 Ocak 2026
**Sonraki Adım:** Localnet/MXE kurulum dokümantasyonu + gerçek MPC callback demo

## Demo Modları (Net Açıklama)
- **Devnet:** MPC queue TX'leri gönderilir, ancak executor callback submit etmediği için sonuç gelmez. UI fallback ile akış sürer.
- **Localnet/MXE:** Executor çalıştırılır, gerçek MPC callback gelir ve showdown sonuçlanır.
