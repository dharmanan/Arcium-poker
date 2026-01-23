# Program API

## Instructions (Plan Reference)
- `initialize_game`: Initializes the game account and triggers MPC shuffle/deal.
- `join_game`: Player joins the game.
- `start_game`: Starts the game and begins dealing.
- `bet`: Fold/Call/Raise actions.
- `showdown`: Triggers MPC hand evaluation.

## Accounts (Plan Reference)
- `Game`
	- host, players, status
	- pot, current_bet
	- community_cards (encrypted)
	- deck_state (encrypted)
- `PlayerState`
	- player, hand (encrypted)
	- chips, current_bet
	- has_folded

## Events (Suggested)
- `CardsShuffled`
- `CardsDealt`
- `BetPlaced`
- `ShowdownResolved`

## Errors (Suggested)
- `GameAlreadyStarted`
- `GameFull`
- `NotEnoughPlayers`
- `InvalidGameState`
- `NotShowdownTime`

## Notes
This document is based on [poker-bluff-implementation-plan.md](../poker-bluff-implementation-plan.md). It will be updated when the IDL is finalized.
