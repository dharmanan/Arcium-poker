use anchor_lang::prelude::*;

pub const MAX_PLAYERS: usize = 4;
pub const MAX_COMMUNITY_CARDS: usize = 5;
pub const MAX_DECK_STATE: usize = 512;

#[account]
pub struct Game {
    pub game_id: u64,
    pub host: Pubkey,
    pub players: Vec<Pubkey>,
    pub status: GameStatus,
    pub pot: u64,
    pub current_bet: u64,
    pub dealer_index: u8,
    pub current_player_index: u8,
    pub community_cards: Vec<u8>,
    pub deck_state: Vec<u8>,
    pub bump: u8,
}

impl Game {
    pub const INIT_SPACE: usize = 8
        + 8
        + 32
        + 4 + (MAX_PLAYERS * 32)
        + 1
        + 8
        + 8
        + 1
        + 1
        + 4 + MAX_COMMUNITY_CARDS
        + 4 + MAX_DECK_STATE
        + 1;
}

#[account]
pub struct PlayerState {
    pub game: Pubkey,
    pub player: Pubkey,
    pub hand: Vec<u8>,
    pub chips: u64,
    pub current_bet: u64,
    pub has_folded: bool,
    pub entry_paid: bool,
    pub bump: u8,
}

impl PlayerState {
    pub const INIT_SPACE: usize = 8
        + 32
        + 32
        + 4 + 256
        + 8
        + 8
        + 1
    + 1
        + 1;
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Eq)]
pub enum GameStatus {
    WaitingForPlayers,
    Shuffling,
    Dealing,
    PreFlop,
    Flop,
    Turn,
    River,
    Showdown,
    Finished,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq)]
pub enum BetAction {
    Fold,
    Call,
    Raise,
}
