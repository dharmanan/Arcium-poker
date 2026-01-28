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
    player_state.chips = _buy_in;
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

pub fn devnet_bypass_entry_fee(ctx: Context<DevnetBypassEntryFee>) -> Result<()> {
    let player_state = &mut ctx.accounts.player_state;
    player_state.entry_paid = true;
    Ok(())
}

pub fn devnet_bypass_shuffle_and_deal(ctx: Context<DevnetBypassShuffleAndDeal>) -> Result<()> {
    let game = &mut ctx.accounts.game;
    if game.status == GameStatus::Shuffling || game.status == GameStatus::Dealing {
        game.status = GameStatus::PreFlop;
        if game.current_player_index as usize >= game.players.len() {
            game.current_player_index = 0;
        }
    }
    Ok(())
}

pub fn devnet_sync_chips(ctx: Context<DevnetSyncChips>, amount: u64) -> Result<()> {
    let player_state = &mut ctx.accounts.player_state;
    if player_state.chips < amount {
        player_state.chips = amount;
    }
    Ok(())
}

pub fn join_game(ctx: Context<JoinGame>, buy_in: u64) -> Result<()> {
    let game = &mut ctx.accounts.game;
    require!(game.status == GameStatus::WaitingForPlayers, ErrorCode::GameAlreadyStarted);
    require!(game.players.len() < MAX_PLAYERS, ErrorCode::GameFull);
    require!(ctx.accounts.player_state.entry_paid, ErrorCode::EntryFeeNotPaid);
    require!(!game.players.contains(&ctx.accounts.player.key()), ErrorCode::InvalidGameState);

    game.players.push(ctx.accounts.player.key());
    let player_state = &mut ctx.accounts.player_state;
    player_state.chips = player_state.chips.saturating_add(buy_in);

    Ok(())
}

pub fn start_game(ctx: Context<StartGame>) -> Result<()> {
    let game = &mut ctx.accounts.game;
    require!(game.players.len() >= 2, ErrorCode::NotEnoughPlayers);
    require!(game.status == GameStatus::WaitingForPlayers, ErrorCode::InvalidGameState);

    // Apply blinds before dealing
    let small_blind: u64 = 50;
    let big_blind: u64 = 100;
    let players = game.players.clone();
    let player_count = players.len();

    if player_count > 0 {
        let small_idx = (game.dealer_index as usize + 1) % player_count;
        let big_idx = (game.dealer_index as usize + 2) % player_count;
        let mut pot_add = 0u64;

        for acc in ctx.remaining_accounts.iter() {
            let data = acc.try_borrow_data()?;
            let mut player_state = PlayerState::try_deserialize(&mut data.as_ref())?;
            if player_state.game != game.key() {
                continue;
            }
            if player_state.player == players[small_idx] {
                let paid = player_state.chips.min(small_blind);
                player_state.chips = player_state.chips.saturating_sub(paid);
                player_state.current_bet = player_state.current_bet.saturating_add(paid);
                pot_add = pot_add.saturating_add(paid);
            } else if player_state.player == players[big_idx] {
                let paid = player_state.chips.min(big_blind);
                player_state.chips = player_state.chips.saturating_sub(paid);
                player_state.current_bet = player_state.current_bet.saturating_add(paid);
                pot_add = pot_add.saturating_add(paid);
            }

            drop(data);
            let mut data_mut = acc.try_borrow_mut_data()?;
            let mut cursor = std::io::Cursor::new(data_mut.as_mut());
            player_state.try_serialize(&mut cursor)?;
        }

        game.current_bet = big_blind;
        game.pot = game.pot.saturating_add(pot_add);
        game.current_player_index = ((big_idx + 1) % player_count) as u8;
    }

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

    let players_len = game.players.len();
    if players_len > 0 {
        let next_index = (game.current_player_index as usize + 1) % players_len;
        game.current_player_index = next_index as u8;
    }

    let mut other_states: Vec<(AccountInfo, PlayerState)> = Vec::new();
    for acc in ctx.remaining_accounts.iter() {
        let data = acc.try_borrow_data()?;
        if let Ok(state) = PlayerState::try_deserialize(&mut data.as_ref()) {
            if state.game == game.key() {
                other_states.push((acc.clone(), state));
            }
        }
    }

    let mut all_matched = true;
    let mut any_active = false;
    if !player_state.has_folded {
        any_active = true;
        if player_state.current_bet != game.current_bet {
            all_matched = false;
        }
    }
    for (_, state) in other_states.iter() {
        if state.has_folded {
            continue;
        }
        any_active = true;
        if state.current_bet != game.current_bet {
            all_matched = false;
        }
    }

    if any_active && all_matched && players_len > 0 {
        let dealer_index = game.dealer_index as usize;
        let first_to_act = match game.status {
            GameStatus::PreFlop => (dealer_index + 3) % players_len,
            GameStatus::Flop | GameStatus::Turn | GameStatus::River => (dealer_index + 1) % players_len,
            _ => (dealer_index + 1) % players_len,
        } as u8;

        if game.current_player_index != first_to_act {
            return Ok(());
        }

        game.current_bet = 0;
        player_state.current_bet = 0;
        for (acc, mut state) in other_states.into_iter() {
            state.current_bet = 0;
            let mut data_mut = acc.try_borrow_mut_data()?;
            let mut cursor = std::io::Cursor::new(data_mut.as_mut());
            state.try_serialize(&mut cursor)?;
        }

        game.status = match &game.status {
            GameStatus::PreFlop => GameStatus::Flop,
            GameStatus::Flop => GameStatus::Turn,
            GameStatus::Turn => GameStatus::River,
            GameStatus::River => GameStatus::Showdown,
            other => other.clone(),
        };

        game.current_player_index = match game.status {
            GameStatus::Flop | GameStatus::Turn | GameStatus::River => ((dealer_index + 1) % players_len) as u8,
            GameStatus::Showdown => game.current_player_index,
            _ => ((dealer_index + 3) % players_len) as u8,
        };
    }

    Ok(())
}

pub fn showdown(ctx: Context<Showdown>) -> Result<()> {
    let game = &mut ctx.accounts.game;
    require!(game.status == GameStatus::River, ErrorCode::NotShowdownTime);
    game.status = GameStatus::Showdown;
    Ok(())
}

pub fn resolve_showdown(ctx: Context<ResolveShowdown>) -> Result<()> {
    let game = &mut ctx.accounts.game;
    require!(game.status == GameStatus::Showdown, ErrorCode::NotShowdownTime);

    let mut active_players: Vec<Pubkey> = Vec::new();
    for acc in ctx.remaining_accounts.iter() {
        let data = acc.try_borrow_data()?;
        if let Ok(state) = PlayerState::try_deserialize(&mut data.as_ref()) {
            if state.game == game.key() && !state.has_folded {
                active_players.push(state.player);
            }
        }
    }

    let winner_count = active_players.len().max(1) as u64;
    let share = game.pot / winner_count;
    let remainder = game.pot % winner_count;

    let mut paid_first = false;
    for acc in ctx.remaining_accounts.iter() {
        let state = {
            let data = acc.try_borrow_data()?;
            match PlayerState::try_deserialize(&mut data.as_ref()) {
                Ok(s) => s,
                Err(_) => continue,
            }
        };
        if state.game != game.key() {
            continue;
        }
        let mut updated = state.clone();
        if active_players.contains(&updated.player) {
            let payout = share + if !paid_first { remainder } else { 0 };
            if !paid_first {
                paid_first = true;
            }
            updated.chips = updated.chips.saturating_add(payout);
        }
        updated.current_bet = 0;
        let mut data_mut = acc.try_borrow_mut_data()?;
        let mut cursor = std::io::Cursor::new(data_mut.as_mut());
        updated.try_serialize(&mut cursor)?;
    }

    game.pot = 0;
    game.current_bet = 0;
    game.status = GameStatus::Finished;
    Ok(())
}

pub fn reset_hand(ctx: Context<ResetHand>) -> Result<()> {
    let game = &mut ctx.accounts.game;
    require!(game.status == GameStatus::Finished || game.status == GameStatus::Showdown, ErrorCode::InvalidGameState);

    let players_len = game.players.len().max(1) as u8;
    game.community_cards.clear();
    game.deck_state.clear();
    game.pot = 0;
    game.current_bet = 0;
    game.dealer_index = (game.dealer_index + 1) % players_len;
    game.current_player_index = (game.dealer_index + 1) % players_len;
    game.status = GameStatus::WaitingForPlayers;

    for acc in ctx.remaining_accounts.iter() {
        let state = {
            let data = acc.try_borrow_data()?;
            match PlayerState::try_deserialize(&mut data.as_ref()) {
                Ok(s) => s,
                Err(_) => continue,
            }
        };
        if state.game != game.key() {
            continue;
        }
        let mut updated = state.clone();
        updated.hand.clear();
        updated.current_bet = 0;
        updated.has_folded = false;
        let mut data_mut = acc.try_borrow_mut_data()?;
        let mut cursor = std::io::Cursor::new(data_mut.as_mut());
        updated.try_serialize(&mut cursor)?;
    }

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
pub struct DevnetBypassEntryFee<'info> {
    pub host: Signer<'info>,
    pub player: SystemAccount<'info>,
    #[account(mut, has_one = host)]
    pub game: Account<'info, Game>,
    #[account(
        mut,
        has_one = player,
        has_one = game,
        seeds = [b"player_state", game.key().as_ref(), player.key().as_ref()],
        bump
    )]
    pub player_state: Account<'info, PlayerState>,
}

#[derive(Accounts)]
pub struct DevnetBypassShuffleAndDeal<'info> {
    pub host: Signer<'info>,
    #[account(mut, has_one = host)]
    pub game: Account<'info, Game>,
}

#[derive(Accounts)]
pub struct DevnetSyncChips<'info> {
    pub host: Signer<'info>,
    pub player: SystemAccount<'info>,
    #[account(mut, has_one = host)]
    pub game: Account<'info, Game>,
    #[account(
        mut,
        has_one = player,
        has_one = game,
        seeds = [b"player_state", game.key().as_ref(), player.key().as_ref()],
        bump
    )]
    pub player_state: Account<'info, PlayerState>,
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

#[derive(Accounts)]
pub struct ResolveShowdown<'info> {
    #[account(mut, has_one = host)]
    pub game: Account<'info, Game>,
    pub host: Signer<'info>,
}

#[derive(Accounts)]
pub struct ResetHand<'info> {
    #[account(mut, has_one = host)]
    pub game: Account<'info, Game>,
    pub host: Signer<'info>,
}
