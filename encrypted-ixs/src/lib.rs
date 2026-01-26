use arcis::*;

#[encrypted]
mod circuits {
    use arcis::*;

    const INITIAL_DECK: [u8; 52] = [
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
        24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45,
        46, 47, 48, 49, 50, 51,
    ];

    /// Shuffle a standard deck and deal cards - V3 (matches uploaded circuit on devnet)
    #[instruction]
    pub fn shuffle_and_deal_cards_v3(
        mxe: Mxe,
        client: Shared,
    ) -> (
        Enc<Mxe, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
    ) {
        let mut deck = INITIAL_DECK;
        ArcisRNG::shuffle(&mut deck);

        let dealer_card = deck[0];
        let player_card_1 = deck[1];
        let player_card_2 = deck[2];
        let community_1 = deck[3];
        let community_2 = deck[4];
        let community_3 = deck[5];
        let community_4 = deck[6];
        let community_5 = deck[7];

        let client_pubkey = client.public_key;
        let client_2 = Shared::new(client_pubkey);
        let client_3 = Shared::new(client_pubkey);
        let client_4 = Shared::new(client_pubkey);
        let client_5 = Shared::new(client_pubkey);
        let client_6 = Shared::new(client_pubkey);
        let client_7 = Shared::new(client_pubkey);

        (
            mxe.from_arcis(dealer_card),
            client.from_arcis(player_card_1),
            client_2.from_arcis(player_card_2),
            client_3.from_arcis(community_1),
            client_4.from_arcis(community_2),
            client_5.from_arcis(community_3),
            client_6.from_arcis(community_4),
            client_7.from_arcis(community_5),
        )
    }

    /// Shuffle a standard deck and deal cards - V4 with fixed output struct
    #[instruction]
    pub fn shuffle_and_deal_cards_v4(
        mxe: Mxe,
        client: Shared,
    ) -> (
        Enc<Mxe, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
        Enc<Shared, u8>,
    ) {
        let mut deck = INITIAL_DECK;
        ArcisRNG::shuffle(&mut deck);

        let dealer_card = deck[0];
        let player_card_1 = deck[1];
        let player_card_2 = deck[2];
        let community_1 = deck[3];
        let community_2 = deck[4];
        let community_3 = deck[5];
        let community_4 = deck[6];
        let community_5 = deck[7];

        let client_pubkey = client.public_key;
        let client_2 = Shared::new(client_pubkey);
        let client_3 = Shared::new(client_pubkey);
        let client_4 = Shared::new(client_pubkey);
        let client_5 = Shared::new(client_pubkey);
        let client_6 = Shared::new(client_pubkey);
        let client_7 = Shared::new(client_pubkey);

        (
            mxe.from_arcis(dealer_card),
            client.from_arcis(player_card_1),
            client_2.from_arcis(player_card_2),
            client_3.from_arcis(community_1),
            client_4.from_arcis(community_2),
            client_5.from_arcis(community_3),
            client_6.from_arcis(community_4),
            client_7.from_arcis(community_5),
        )
    }

    /// Placeholder for hand evaluation. Returns an encrypted winner index (0 = dealer, 1 = player).
    #[instruction]
    pub fn evaluate_hand_v2(mxe: Mxe) -> Enc<Mxe, u8> {
        mxe.from_arcis(1u8)
    }

    /// Placeholder private entry-fee proof. Returns 1 when accepted.
    #[instruction]
    pub fn prove_entry_fee(mxe: Mxe, _client: Shared) -> Enc<Mxe, u8> {
        // TODO: replace with real FHE/MPC proof logic.
        mxe.from_arcis(1u8)
    }
}
