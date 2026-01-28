use anchor_lang::prelude::*;
use arcium_anchor::prelude::*;
use arcium_client::idl::arcium::types::CallbackAccount;

mod errors;
mod instructions;
mod state;

use errors::ErrorCode;
use instructions::*;
use state::{BetAction, Game, GameStatus, PlayerState};

// NOTE: Circuit names must match the actual uploaded circuit names!
// shuffle_and_deal_cards_v3 is the actual circuit name in encrypted-ixs
const COMP_DEF_OFFSET_SHUFFLE_AND_DEAL_CARDS: u32 = comp_def_offset("shuffle_and_deal_cards_v3");
const COMP_DEF_OFFSET_PROVE_ENTRY_FEE: u32 = comp_def_offset("prove_entry_fee");
const COMP_DEF_OFFSET_EVALUATE_HAND_V2: u32 = comp_def_offset("evaluate_hand_v2");

declare_id!("3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");

#[arcium_program]
pub mod crypto_bluff {
    use super::*;

    pub fn create_game(ctx: Context<CreateGame>, game_id: u64, buy_in: u64) -> Result<()> {
        instructions::create_game(ctx, game_id, buy_in)
    }

    pub fn join_game(ctx: Context<JoinGame>, buy_in: u64) -> Result<()> {
        instructions::join_game(ctx, buy_in)
    }

    pub fn init_player_state(ctx: Context<InitPlayerState>) -> Result<()> {
        instructions::init_player_state(ctx)
    }

    pub fn devnet_bypass_entry_fee(ctx: Context<DevnetBypassEntryFee>) -> Result<()> {
        instructions::devnet_bypass_entry_fee(ctx)
    }

    pub fn devnet_bypass_shuffle_and_deal(
        ctx: Context<DevnetBypassShuffleAndDeal>,
    ) -> Result<()> {
        instructions::devnet_bypass_shuffle_and_deal(ctx)
    }

    pub fn devnet_sync_chips(ctx: Context<DevnetSyncChips>, amount: u64) -> Result<()> {
        instructions::devnet_sync_chips(ctx, amount)
    }

    pub fn start_game(ctx: Context<StartGame>) -> Result<()> {
        instructions::start_game(ctx)
    }

    pub fn bet(ctx: Context<Bet>, amount: u64, action: BetAction) -> Result<()> {
        instructions::bet(ctx, amount, action)
    }

    pub fn showdown(ctx: Context<Showdown>) -> Result<()> {
        instructions::showdown(ctx)
    }

    pub fn resolve_showdown(ctx: Context<ResolveShowdown>) -> Result<()> {
        instructions::resolve_showdown(ctx)
    }

    pub fn reset_hand(ctx: Context<ResetHand>) -> Result<()> {
        instructions::reset_hand(ctx)
    }

    pub fn init_shuffle_and_deal_cards_v3_comp_def(
        ctx: Context<InitShuffleAndDealCardsV3CompDef>,
    ) -> Result<()> {
        init_comp_def(ctx.accounts, None, None)?;
        Ok(())
    }

    pub fn init_prove_entry_fee_comp_def(
        ctx: Context<InitProveEntryFeeCompDef>,
    ) -> Result<()> {
        init_comp_def(ctx.accounts, None, None)?;
        Ok(())
    }

    pub fn init_evaluate_hand_v2_comp_def(
        ctx: Context<InitEvaluateHandV2CompDef>,
    ) -> Result<()> {
        init_comp_def(ctx.accounts, None, None)?;
        Ok(())
    }

    pub fn queue_shuffle_and_deal_cards_v3(
        ctx: Context<QueueShuffleAndDealCardsV3>,
        computation_offset: u64,
        _game_id: u64,
        shuffle_seed: u128,
        client_pubkey: [u8; 32],
        client_nonce: u128,
    ) -> Result<()> {
        // Circuit expects: 1) shuffle_seed (u128), 2) client_pubkey + client_nonce
        let args = ArgBuilder::new()
            .plaintext_u128(shuffle_seed)
            .x25519_pubkey(client_pubkey)
            .plaintext_u128(client_nonce)
            .build();

        ctx.accounts.sign_pda_account.bump = ctx.bumps.sign_pda_account;

        queue_computation(
            ctx.accounts,
            computation_offset,
            args,
            None,
            vec![ShuffleAndDealCardsV3Callback::callback_ix(
                computation_offset,
                &ctx.accounts.mxe_account,
                &[CallbackAccount {
                    pubkey: ctx.accounts.game.key(),
                    is_writable: true,
                }],
            )?],
            1,
            0,
        )?;
        Ok(())
    }

    pub fn queue_prove_entry_fee(
        ctx: Context<QueueProveEntryFee>,
        computation_offset: u64,
        entry_fee: u128,
        client_pubkey: [u8; 32],
        client_nonce: u128,
    ) -> Result<()> {
        // Circuit expects: 1) entry_fee (u128), 2) client_pubkey + client_nonce
        let args = ArgBuilder::new()
            .plaintext_u128(entry_fee)
            .x25519_pubkey(client_pubkey)
            .plaintext_u128(client_nonce)
            .build();

        ctx.accounts.sign_pda_account.bump = ctx.bumps.sign_pda_account;

        queue_computation(
            ctx.accounts,
            computation_offset,
            args,
            None,
            vec![ProveEntryFeeCallback::callback_ix(
                computation_offset,
                &ctx.accounts.mxe_account,
                &[CallbackAccount {
                    pubkey: ctx.accounts.player_state.key(),
                    is_writable: true,
                }],
            )?],
            1,
            0,
        )?;
        Ok(())
    }

        pub fn queue_evaluate_hand(
            ctx: Context<QueueEvaluateHand>,
            computation_offset: u64,
            mxe_nonce: u128,
        ) -> Result<()> {
            let args = ArgBuilder::new()
                .plaintext_u128(mxe_nonce)
                .build();

            ctx.accounts.sign_pda_account.bump = ctx.bumps.sign_pda_account;

            let mut callback_accounts = vec![CallbackAccount {
                pubkey: ctx.accounts.game.key(),
                is_writable: true,
            }];
            for acc in ctx.remaining_accounts.iter() {
                callback_accounts.push(CallbackAccount {
                    pubkey: acc.key(),
                    is_writable: true,
                });
            }

            queue_computation(
                ctx.accounts,
                computation_offset,
                args,
                None,
                vec![EvaluateHandV2Callback::callback_ix(
                    computation_offset,
                    &ctx.accounts.mxe_account,
                    &callback_accounts,
                )?],
                1,
                0,
            )?;
            Ok(())
        }

    #[arcium_callback(encrypted_ix = "shuffle_and_deal_cards_v3")]
    pub fn shuffle_and_deal_cards_v3_callback(
        ctx: Context<ShuffleAndDealCardsV3Callback>,
        output: SignedComputationOutputs<ShuffleAndDealCardsV3Output>,
    ) -> Result<()> {
        let o = match output.verify_output(
            &ctx.accounts.cluster_account,
            &ctx.accounts.computation_account,
        ) {
            Ok(ShuffleAndDealCardsV3Output {
                field_0:
                    ShuffleAndDealCardsV3OutputStruct0 {
                        field_0: dealer_card,
                        field_1: player_card_1,
                        field_2: player_card_2,
                        field_3: community_1,
                        field_4: community_2,
                        field_5: community_3,
                        field_6: community_4,
                        field_7: community_5,
                    },
            }) => (dealer_card, player_card_1, player_card_2, community_1, community_2, community_3, community_4, community_5),
            Err(_) => return Err(ErrorCode::AbortedComputation.into()),
        };

        // Store dealer card (encrypted for MXE)
        let dealer_ciphertext = o.0.ciphertexts[0];
        
        // Store player hole cards (encrypted for player)
        let player_card_1_ct = o.1.ciphertexts[0];
        let player_card_2_ct = o.2.ciphertexts[0];
        
        // Store community cards (encrypted for player to reveal later)
        let community_1_ct = o.3.ciphertexts[0];
        let community_2_ct = o.4.ciphertexts[0];
        let community_3_ct = o.5.ciphertexts[0];
        let community_4_ct = o.6.ciphertexts[0];
        let community_5_ct = o.7.ciphertexts[0];

        let game = &mut ctx.accounts.game;
        // Store dealer's hidden card in deck_state
        game.deck_state = dealer_ciphertext.to_vec();
        
        // Store all encrypted cards: player cards + community cards
        // Format: [player1, player2, community1-5] - each 32 bytes
        let mut all_cards = Vec::with_capacity(7 * 32);
        all_cards.extend_from_slice(&player_card_1_ct);
        all_cards.extend_from_slice(&player_card_2_ct);
        all_cards.extend_from_slice(&community_1_ct);
        all_cards.extend_from_slice(&community_2_ct);
        all_cards.extend_from_slice(&community_3_ct);
        all_cards.extend_from_slice(&community_4_ct);
        all_cards.extend_from_slice(&community_5_ct);
        game.community_cards = all_cards;
        
        game.status = GameStatus::PreFlop;

        Ok(())
    }

    #[arcium_callback(encrypted_ix = "prove_entry_fee")]
    pub fn prove_entry_fee_callback(
        ctx: Context<ProveEntryFeeCallback>,
        output: SignedComputationOutputs<ProveEntryFeeOutput>,
    ) -> Result<()> {
        let o = match output.verify_output(
            &ctx.accounts.cluster_account,
            &ctx.accounts.computation_account,
        ) {
            Ok(ProveEntryFeeOutput { field_0 }) => field_0,
            Err(_) => return Err(ErrorCode::AbortedComputation.into()),
        };

        let _ = o;
        // TODO: verify decrypted proof once MPC circuit is finalized.
        let is_paid = true;
        let player_state = &mut ctx.accounts.player_state;
        player_state.entry_paid = is_paid;

        Ok(())
    }

    #[arcium_callback(encrypted_ix = "evaluate_hand_v2")]
    pub fn evaluate_hand_v2_callback(
        ctx: Context<EvaluateHandV2Callback>,
        output: SignedComputationOutputs<EvaluateHandV2Output>,
    ) -> Result<()> {
        let _o = match output.verify_output(
            &ctx.accounts.cluster_account,
            &ctx.accounts.computation_account,
        ) {
            Ok(EvaluateHandV2Output { field_0 }) => field_0,
            Err(_) => return Err(ErrorCode::AbortedComputation.into()),
        };

        let game = &mut ctx.accounts.game;
        let pot = game.pot;
        let mut active_players: Vec<Pubkey> = Vec::new();

        for acc in ctx.remaining_accounts.iter() {
            let data = acc.try_borrow_data()?;
            if let Ok(state) = PlayerState::try_deserialize(&mut data.as_ref()) {
                if state.game == game.key() && !state.has_folded {
                    active_players.push(state.player);
                }
            }
        }

        if active_players.is_empty() {
            active_players = game.players.clone();
        }

        if active_players.is_empty() {
            return Ok(());
        }

        let share = pot / active_players.len() as u64;
        let remainder = pot % active_players.len() as u64;
        let mut paid_first = false;

        for acc in ctx.remaining_accounts.iter() {
            let data = acc.try_borrow_data()?;
            let mut state = match PlayerState::try_deserialize(&mut data.as_ref()) {
                Ok(s) => s,
                Err(_) => continue,
            };
            if state.game != game.key() {
                continue;
            }
            if active_players.contains(&state.player) {
                let payout = share + if !paid_first { remainder } else { 0 };
                if !paid_first {
                    paid_first = true;
                }
                state.chips = state.chips.saturating_add(payout);
            }
            state.current_bet = 0;
            let mut data_mut = acc.try_borrow_mut_data()?;
            let mut cursor = std::io::Cursor::new(data_mut.as_mut());
            state.try_serialize(&mut cursor)?;
        }

        game.pot = 0;
        game.current_bet = 0;
        game.status = GameStatus::Finished;

        Ok(())
    }
}

#[init_computation_definition_accounts("shuffle_and_deal_cards_v3", payer)]
#[derive(Accounts)]
pub struct InitShuffleAndDealCardsV3CompDef<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        mut,
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Box<Account<'info, MXEAccount>>,
    #[account(mut)]
    /// CHECK: comp_def_account, checked by the arcium program.
    pub comp_def_account: UncheckedAccount<'info>,
    pub arcium_program: Program<'info, Arcium>,
    pub system_program: Program<'info, System>,
}

#[init_computation_definition_accounts("prove_entry_fee", payer)]
#[derive(Accounts)]
pub struct InitProveEntryFeeCompDef<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        mut,
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Box<Account<'info, MXEAccount>>,
    #[account(mut)]
    /// CHECK: comp_def_account, checked by the arcium program.
    pub comp_def_account: UncheckedAccount<'info>,
    pub arcium_program: Program<'info, Arcium>,
    pub system_program: Program<'info, System>,
}

#[init_computation_definition_accounts("evaluate_hand_v2", payer)]
#[derive(Accounts)]
pub struct InitEvaluateHandV2CompDef<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        mut,
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Box<Account<'info, MXEAccount>>,
    #[account(mut)]
    /// CHECK: comp_def_account, checked by the arcium program.
    pub comp_def_account: UncheckedAccount<'info>,
    pub arcium_program: Program<'info, Arcium>,
    pub system_program: Program<'info, System>,
}

#[queue_computation_accounts("shuffle_and_deal_cards_v3", payer)]
#[derive(Accounts)]
#[instruction(computation_offset: u64, _game_id: u64)]
pub struct QueueShuffleAndDealCardsV3<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init_if_needed,
        space = 9,
        payer = payer,
        seeds = [&SIGN_PDA_SEED],
        bump,
        address = derive_sign_pda!(),
    )]
    pub sign_pda_account: Account<'info, ArciumSignerAccount>,
    #[account(
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Box<Account<'info, MXEAccount>>,
    #[account(
        mut,
        address = derive_mempool_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: mempool_account, checked by the arcium program.
    pub mempool_account: UncheckedAccount<'info>,
    #[account(
        mut,
        address = derive_execpool_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: executing_pool, checked by the arcium program.
    pub executing_pool: UncheckedAccount<'info>,
    #[account(
        mut,
        address = derive_comp_pda!(computation_offset, mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: computation_account, checked by the arcium program.
    pub computation_account: UncheckedAccount<'info>,
    #[account(
        address = derive_comp_def_pda!(COMP_DEF_OFFSET_SHUFFLE_AND_DEAL_CARDS)
    )]
    pub comp_def_account: Box<Account<'info, ComputationDefinitionAccount>>,
    #[account(
        mut,
        address = derive_cluster_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    pub cluster_account: Box<Account<'info, Cluster>>,
    #[account(
        mut,
        address = ARCIUM_FEE_POOL_ACCOUNT_ADDRESS,
    )]
    pub pool_account: Box<Account<'info, FeePool>>,
    #[account(
        mut,
        address = ARCIUM_CLOCK_ACCOUNT_ADDRESS,
    )]
    pub clock_account: Box<Account<'info, ClockAccount>>,
    pub system_program: Program<'info, System>,
    pub arcium_program: Program<'info, Arcium>,
    #[account(mut)]
    pub game: Account<'info, Game>,
}

#[queue_computation_accounts("prove_entry_fee", payer)]
#[derive(Accounts)]
#[instruction(computation_offset: u64)]
pub struct QueueProveEntryFee<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init_if_needed,
        space = 9,
        payer = payer,
        seeds = [&SIGN_PDA_SEED],
        bump,
        address = derive_sign_pda!(),
    )]
    pub sign_pda_account: Account<'info, ArciumSignerAccount>,
    #[account(
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Box<Account<'info, MXEAccount>>,
    #[account(
        mut,
        address = derive_mempool_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: mempool_account, checked by the arcium program.
    pub mempool_account: UncheckedAccount<'info>,
    #[account(
        mut,
        address = derive_execpool_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: executing_pool, checked by the arcium program.
    pub executing_pool: UncheckedAccount<'info>,
    #[account(
        mut,
        address = derive_comp_pda!(computation_offset, mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: computation_account, checked by the arcium program.
    pub computation_account: UncheckedAccount<'info>,
    #[account(
        address = derive_comp_def_pda!(COMP_DEF_OFFSET_PROVE_ENTRY_FEE)
    )]
    pub comp_def_account: Box<Account<'info, ComputationDefinitionAccount>>,
    #[account(
        mut,
        address = derive_cluster_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    pub cluster_account: Box<Account<'info, Cluster>>,
    #[account(
        mut,
        address = ARCIUM_FEE_POOL_ACCOUNT_ADDRESS,
    )]
    pub pool_account: Box<Account<'info, FeePool>>,
    #[account(
        mut,
        address = ARCIUM_CLOCK_ACCOUNT_ADDRESS,
    )]
    pub clock_account: Box<Account<'info, ClockAccount>>,
    pub system_program: Program<'info, System>,
    pub arcium_program: Program<'info, Arcium>,
    #[account(mut)]
    pub player_state: Box<Account<'info, PlayerState>>,
}

#[queue_computation_accounts("evaluate_hand_v2", payer)]
#[derive(Accounts)]
#[instruction(computation_offset: u64)]
pub struct QueueEvaluateHand<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init_if_needed,
        space = 9,
        payer = payer,
        seeds = [&SIGN_PDA_SEED],
        bump,
        address = derive_sign_pda!(),
    )]
    pub sign_pda_account: Account<'info, ArciumSignerAccount>,
    #[account(
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Box<Account<'info, MXEAccount>>,
    #[account(
        mut,
        address = derive_mempool_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: mempool_account, checked by the arcium program.
    pub mempool_account: UncheckedAccount<'info>,
    #[account(
        mut,
        address = derive_execpool_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: executing_pool, checked by the arcium program.
    pub executing_pool: UncheckedAccount<'info>,
    #[account(
        mut,
        address = derive_comp_pda!(computation_offset, mxe_account, ErrorCode::ClusterNotSet)
    )]
    /// CHECK: computation_account, checked by the arcium program.
    pub computation_account: UncheckedAccount<'info>,
    #[account(
        address = derive_comp_def_pda!(COMP_DEF_OFFSET_EVALUATE_HAND_V2)
    )]
    pub comp_def_account: Box<Account<'info, ComputationDefinitionAccount>>,
    #[account(
        mut,
        address = derive_cluster_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    pub cluster_account: Box<Account<'info, Cluster>>,
    #[account(
        mut,
        address = ARCIUM_FEE_POOL_ACCOUNT_ADDRESS,
    )]
    pub pool_account: Box<Account<'info, FeePool>>,
    #[account(
        mut,
        address = ARCIUM_CLOCK_ACCOUNT_ADDRESS,
    )]
    pub clock_account: Box<Account<'info, ClockAccount>>,
    pub system_program: Program<'info, System>,
    pub arcium_program: Program<'info, Arcium>,
    #[account(mut)]
    pub game: Account<'info, Game>,
}

#[callback_accounts("shuffle_and_deal_cards_v3")]
#[derive(Accounts)]
pub struct ShuffleAndDealCardsV3Callback<'info> {
    pub arcium_program: Program<'info, Arcium>,
    #[account(
        address = derive_comp_def_pda!(COMP_DEF_OFFSET_SHUFFLE_AND_DEAL_CARDS)
    )]
    pub comp_def_account: Account<'info, ComputationDefinitionAccount>,
    #[account(
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Account<'info, MXEAccount>,
    /// CHECK: computation_account, checked by the arcium program via constraints in the callback context.
    pub computation_account: UncheckedAccount<'info>,
    #[account(
        address = derive_cluster_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    pub cluster_account: Account<'info, Cluster>,
    #[account(address = ::anchor_lang::solana_program::sysvar::instructions::ID)]
    /// CHECK: instructions_sysvar, checked by the account constraint
    pub instructions_sysvar: AccountInfo<'info>,
    #[account(mut)]
    pub game: Account<'info, Game>,
}

#[callback_accounts("prove_entry_fee")]
#[derive(Accounts)]
pub struct ProveEntryFeeCallback<'info> {
    pub arcium_program: Program<'info, Arcium>,
    #[account(
        address = derive_comp_def_pda!(COMP_DEF_OFFSET_PROVE_ENTRY_FEE)
    )]
    pub comp_def_account: Box<Account<'info, ComputationDefinitionAccount>>,
    #[account(
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Box<Account<'info, MXEAccount>>,
    /// CHECK: computation_account, checked by the arcium program via constraints in the callback context.
    pub computation_account: UncheckedAccount<'info>,
    #[account(
        address = derive_cluster_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    pub cluster_account: Box<Account<'info, Cluster>>,
    #[account(address = ::anchor_lang::solana_program::sysvar::instructions::ID)]
    /// CHECK: instructions_sysvar, checked by the account constraint
    pub instructions_sysvar: AccountInfo<'info>,
    #[account(mut)]
    pub player_state: Box<Account<'info, PlayerState>>,
}

#[callback_accounts("evaluate_hand_v2")]
#[derive(Accounts)]
pub struct EvaluateHandV2Callback<'info> {
    pub arcium_program: Program<'info, Arcium>,
    #[account(
        address = derive_comp_def_pda!(COMP_DEF_OFFSET_EVALUATE_HAND_V2)
    )]
    pub comp_def_account: Box<Account<'info, ComputationDefinitionAccount>>,
    #[account(
        address = derive_mxe_pda!()
    )]
    pub mxe_account: Box<Account<'info, MXEAccount>>,
    /// CHECK: computation_account, checked by the arcium program via constraints in the callback context.
    pub computation_account: UncheckedAccount<'info>,
    #[account(
        address = derive_cluster_pda!(mxe_account, ErrorCode::ClusterNotSet)
    )]
    pub cluster_account: Box<Account<'info, Cluster>>,
    #[account(address = ::anchor_lang::solana_program::sysvar::instructions::ID)]
    /// CHECK: instructions_sysvar, checked by the account constraint
    pub instructions_sysvar: AccountInfo<'info>,
    #[account(mut)]
    pub game: Box<Account<'info, Game>>,
}
