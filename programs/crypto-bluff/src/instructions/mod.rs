use anchor_lang::prelude::*;

use crate::errors::ErrorCode;
use crate::state::{BetAction, Game, GameStatus, PlayerState, MAX_PLAYERS};

pub fn create_game(ctx: Context<CreateGame>, game_id: u64, _buy_in: u64) -> Result<()> {
    let game = &mut ctx.accounts.game;
    game.game_id = game_id;
    game.host = ctx.accounts.host.key();
    game.players = vec![ctx.accounts.host.key()];
    game.status = GameStatus::WaitingForPlayers;
    game.pot = 0;
    game.current_bet = 0;
    game.dealer_index = 0;
    game.current_player_index = 0;
    game.community_cards = Vec::new();
    game.deck_state = Vec::new();
    game.bump = ctx.bumps.game;

    let player_state = &mut ctx.accounts.player_state;
    player_state.game = game.key();
    player_state.player = ctx.accounts.host.key();
    player_state.hand = Vec::new();
    player_state.chips = 0;
    player_state.current_bet = 0;
    player_state.has_folded = false;
    player_state.entry_paid = true;
    player_state.bump = ctx.bumps.player_state;

    Ok(())
}

pub fn init_player_state(ctx: Context<InitPlayerState>) -> Result<()> {
    let player_state = &mut ctx.accounts.player_state;
    player_state.game = ctx.accounts.game.key();
    player_state.player = ctx.accounts.player.key();
    player_state.hand = Vec::new();
    player_state.chips = 0;
    player_state.current_bet = 0;
    player_state.has_folded = false;
    player_state.entry_paid = false;
    player_state.bump = ctx.bumps.player_state;

    Ok(())
}

pub fn join_game(ctx: Context<JoinGame>, buy_in: u64) -> Result<()> {
    let game = &mut ctx.accounts.game;
    require!(game.status == GameStatus::WaitingForPlayers, ErrorCode::GameAlreadyStarted);
    require!(game.players.len() < MAX_PLAYERS, ErrorCode::GameFull);
    require!(ctx.accounts.player_state.entry_paid, ErrorCode::EntryFeeNotPaid);
    require!(!game.players.contains(&ctx.accounts.player.key()), ErrorCode::InvalidGameState);

    game.players.push(ctx.accounts.player.key());
    let _ = buy_in; // Privacy-first: buy_in handled via MPC in a future step.

    Ok(())
}

pub fn start_game(ctx: Context<StartGame>) -> Result<()> {
    let game = &mut ctx.accounts.game;
    require!(game.players.len() >= 2, ErrorCode::NotEnoughPlayers);
    require!(game.status == GameStatus::WaitingForPlayers, ErrorCode::InvalidGameState);

    game.status = GameStatus::Dealing;

    Ok(())
}

pub fn bet(ctx: Context<Bet>, amount: u64, action: BetAction) -> Result<()> {
    let game = &mut ctx.accounts.game;
    let player_state = &mut ctx.accounts.player_state;

    require!(game.status != GameStatus::Finished, ErrorCode::InvalidGameState);

    match action {
        BetAction::Fold => {
            player_state.has_folded = true;
        }
        BetAction::Call => {
            let call_amount = game.current_bet.saturating_sub(player_state.current_bet);
            require!(player_state.chips >= call_amount, ErrorCode::InsufficientChips);
            player_state.chips = player_state.chips.saturating_sub(call_amount);
            player_state.current_bet = game.current_bet;
            game.pot = game.pot.saturating_add(call_amount);
        }
        BetAction::Raise => {
            require!(player_state.chips >= amount, ErrorCode::InsufficientChips);
            player_state.chips = player_state.chips.saturating_sub(amount);
            game.current_bet = player_state.current_bet.saturating_add(amount);
            player_state.current_bet = game.current_bet;
            game.pot = game.pot.saturating_add(amount);
        }
    }

    Ok(())
}

pub fn showdown(ctx: Context<Showdown>) -> Result<()> {
    let game = &mut ctx.accounts.game;
    require!(game.status == GameStatus::River, ErrorCode::NotShowdownTime);
    game.status = GameStatus::Showdown;
    Ok(())
}

#[derive(Accounts)]
#[instruction(game_id: u64)]
pub struct CreateGame<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(
        init,
        payer = host,
        space = Game::INIT_SPACE,
        seeds = [b"game", host.key().as_ref(), &game_id.to_le_bytes()],
        bump
    )]
    pub game: Account<'info, Game>,
    #[account(
        init,
        payer = host,
        space = PlayerState::INIT_SPACE,
        seeds = [b"player_state", game.key().as_ref(), host.key().as_ref()],
        bump
    )]
    pub player_state: Account<'info, PlayerState>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct JoinGame<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut)]
    pub game: Account<'info, Game>,
    #[account(
        mut,
        has_one = player,
        has_one = game,
        seeds = [b"player_state", game.key().as_ref(), player.key().as_ref()],
        bump
    )]
    pub player_state: Account<'info, PlayerState>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitPlayerState<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut)]
    pub game: Account<'info, Game>,
    #[account(
        init,
        payer = player,
        space = PlayerState::INIT_SPACE,
        seeds = [b"player_state", game.key().as_ref(), player.key().as_ref()],
        bump
    )]
    pub player_state: Account<'info, PlayerState>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct StartGame<'info> {
    #[account(mut, has_one = host)]
    pub game: Account<'info, Game>,
    pub host: Signer<'info>,
}

#[derive(Accounts)]
pub struct Bet<'info> {
    #[account(mut)]
    pub game: Account<'info, Game>,
    #[account(mut, has_one = player)]
    pub player_state: Account<'info, PlayerState>,
    pub player: Signer<'info>,
}

#[derive(Accounts)]
pub struct Showdown<'info> {
    #[account(mut)]
    pub game: Account<'info, Game>,
}
