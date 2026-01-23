# Architecture

## Overview
The poker/bluff game has three layers: on-chain game state, MPC-based confidential computation, and the client interface.

## Components
- **Solana Program (Anchor)**
	- Game/Player state
	- Betting rounds and turn management
	- Pot accounting and payout rules
- **Arcium MPC (confidential instructions)**
	- Shuffle and deal
	- Hand evaluation
	- Encrypted card materialization
- **Client / Frontend**
	- Wallet connection
	- Selective decryption (only own cards)
	- Game flow UI/UX

## Data Flow (High-Level)
1. **Game Init**: Host creates game → MPC shuffle is queued.
2. **Deal**: MPC produces encrypted cards → stored on player accounts.
3. **Betting Rounds**: On-chain state updates (Fold/Call/Raise).
4. **Showdown**: MPC evaluates hands → winner determined.
5. **Payout**: Pot transferred to winner.

## On-Chain State
- `Game`: state machine, pot, current bet, player list
- `PlayerState`: encrypted hand, chips, fold flag

## MPC State
- Encrypted deck after shuffle
- Player hand and community cards
- Hand evaluation result (winner)

## Trust Model
- Shuffle/deal are verified through MPC.
- Card data is stored on-chain in encrypted form.
- Only the correct key holder can decrypt.
