# Texas Hold'em İşleyiş TODO Listesi

## Hedef İşleyiş (Kesin Akış)
1. **Oyuncuların Katılması ve Blinds (Kör Bahisler)**
   - Küçük kör bahis (small blind) ve büyük kör bahis (big blind) alınır.
   - Blinds, kartlar dağıtılmadan önce yatırılır.
2. **Kart Dağıtımı**
   - Her oyuncuya iki kapalı kart (hole cards) verilir.
3. **İlk Bahis Turu (Pre-Flop)**
   - Bahis sırası big blind’ın solundan başlar, saat yönünde devam eder.
   - Fold / Call / Raise / Check seçenekleri uygulanır.
4. **Flop**
   - Üç ortak kart masaya açılır.
5. **İkinci Bahis Turu (Flop sonrası)**
   - Saat yönünde bahis turu (Fold/Call/Raise/Check).
6. **Turn Kartı**
   - Dördüncü ortak kart açılır.
7. **Üçüncü Bahis Turu (Turn sonrası)**
   - Saat yönünde bahis turu (Fold/Call/Raise/Check).
8. **River Kartı**
   - Beşinci ortak kart açılır.
9. **Son Bahis Turu (River sonrası)**
   - Saat yönünde bahis turu (Fold/Call/Raise/Check).
10. **Showdown (Ellerin Gösterilmesi)**
    - En iyi 5 kart kombinasyonunu yapan oyuncu kazanır.
11. **Kazananı Belirleme**
    - Tek kazanan potu alır; eşitlikte pot eşit paylaşılır.
12. **Oyun Sonrası**
    - El kapanır, yeni el için aynı süreç yeniden başlar.

---

## Plan ve Eylem Listesi (İşaretlenecek)

### A) Blinds ve Başlangıç Sırası
- [x] `start_game` içinde small/big blind kesintisi yap.
- [x] İlk bahis oyuncusunu big blind’ın soluna ayarla.
- [ ] Frontend’de blind değerlerini ve ilk oyuncuyu göster.

### B) Kart Dağıtımı (MPC)
 [x] Circuit rebuild + upload + finalize (MPC comp def).

- [ ] `evaluate_hand_v2` circuit: tüm oyuncu el + community ile winner belirle.
- [x] `queue_evaluate_hand` instruction ekle.
- [x] Callback: pot dağıtımı (geçici split).
- [x] Frontend: showdown MPC kuyruğa alma.
- [ ] Bot worker: MPC sonuç bekleme/sonuç loglama.
- [ ] Evaluate-hand çıktısını gerçek kazanana bağla.

### E) Oyun Sonu ve Yeni El
- [ ] El bitince `game` state temizliği (pot/bet/hand reset).
- [ ] Dealer index rotasyonu ve yeni el başlangıcı.

---

## Notlar
- Bu liste adım adım işaretlenecek.
- MPC circuit değişiklikleri ek maliyet ve zaman getirebilir.
- `arcium build` sırasında **stack offset** hatası alındı; SBF build için stack küçültme gerekiyor.
