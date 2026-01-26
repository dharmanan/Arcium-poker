use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Game already started")]
    GameAlreadyStarted,
    #[msg("Game is full")]
    GameFull,
    #[msg("Not enough players")]
    NotEnoughPlayers,
    #[msg("Invalid game state")]
    InvalidGameState,
    #[msg("Not showdown time")]
    NotShowdownTime,
    #[msg("Insufficient chips")]
    InsufficientChips,
    #[msg("Cluster not set")]
    ClusterNotSet,
    #[msg("Aborted computation")]
    AbortedComputation,
    #[msg("Entry fee not paid")]
    EntryFeeNotPaid,
    #[msg("Missing player state accounts")]
    MissingPlayerStateAccounts,
    #[msg("Not player's turn")]
    NotPlayersTurn,
}
