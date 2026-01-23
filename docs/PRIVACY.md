# Privacy

## Goals
- Cards are visible only to their owners.
- Hidden information (cards, deck) is never revealed during the game.
- Shuffling is verifiable and tamper-resistant.

## Threat Model (Summary)
- On-chain state is public.
- If card data is plaintext, the game is broken.
- Trusting a single server is unacceptable.

## Approach
- **MPC Shuffle/Deal**: Cards are generated encrypted via confidential instructions.
- **Selective Decryption**: A player decrypts only their own cards using a private key.
- **Encrypted State**: Card data is stored on-chain encrypted.

## Verifiable Randomness
MPC shuffle produces randomness that is verifiable and resistant to manipulation. Fairness holds as long as at least one node is honest.

## Disclosure Rules
- Only permitted cards are revealed during preflop/flop/turn/river.
- At showdown, only the minimum information required to verify the winner is disclosed.

## Storage Considerations
Because cards are small values ($0$–$51$), packed/base-64-style encoding reduces ciphertext size. This is critical for Solana transaction limits.
