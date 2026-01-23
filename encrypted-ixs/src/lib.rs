use arcis::*;

#[encrypted]
mod circuits {
    use arcis::*;

    const INITIAL_DECK: [u8; 52] = [
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
        24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45,
        46, 47, 48, 49, 50, 51,
    ];

    /// Shuffle a standard deck and deal a single card to the client.
    #[instruction]
    pub fn shuffle_and_deal_cards(mxe: Mxe, client: Shared) -> (Enc<Mxe, u8>, Enc<Shared, u8>) {
        let mut deck = INITIAL_DECK;
        ArcisRNG::shuffle(&mut deck);

        let dealer_card = deck[0];
        let player_card = deck[1];

        (mxe.from_arcis(dealer_card), client.from_arcis(player_card))
    }

    /// Placeholder for hand evaluation. Returns an encrypted winner index (0 = dealer, 1 = player).
    #[instruction]
    pub fn evaluate_hand(mxe: Mxe) -> Enc<Mxe, u8> {
        mxe.from_arcis(1u8)
    }

    /// Placeholder private entry-fee proof. Returns 1 when accepted.
    #[instruction]
    pub fn prove_entry_fee(mxe: Mxe, _client: Shared) -> Enc<Mxe, u8> {
        // TODO: replace with real FHE/MPC proof logic.
        mxe.from_arcis(1u8)
    }
}
