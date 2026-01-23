import { AnchorProvider, BN, Program, type Idl } from '@coral-xyz/anchor';
import { PublicKey, SystemProgram, type Connection } from '@solana/web3.js';
import type { AnchorWallet } from '@solana/wallet-adapter-react';

const IDL = {
  version: '0.1.0',
  name: 'crypto_bluff',
  instructions: [
    {
      name: 'create_game',
      discriminator: [124, 69, 75, 66, 184, 220, 72, 206],
      accounts: [
        { name: 'host', writable: true, signer: true },
        { name: 'game', writable: true, signer: false },
        { name: 'player_state', writable: true, signer: false },
        { name: 'system_program', writable: false, signer: false }
      ],
      args: [
        { name: 'game_id', type: 'u64' },
        { name: 'buy_in', type: 'u64' }
      ]
    },
    {
      name: 'init_player_state',
      discriminator: [122, 206, 224, 44, 104, 232, 240, 123],
      accounts: [
        { name: 'player', writable: true, signer: true },
        { name: 'game', writable: true, signer: false },
        { name: 'player_state', writable: true, signer: false },
        { name: 'system_program', writable: false, signer: false }
      ],
      args: []
    },
    {
      name: 'join_game',
      discriminator: [107, 112, 18, 38, 56, 173, 60, 128],
      accounts: [
        { name: 'player', writable: true, signer: true },
        { name: 'game', writable: true, signer: false },
        { name: 'player_state', writable: true, signer: false },
        { name: 'system_program', writable: false, signer: false }
      ],
      args: [
        { name: 'buy_in', type: 'u64' }
      ]
    },
    {
      name: 'bet',
      discriminator: [94, 203, 166, 126, 20, 243, 169, 82],
      accounts: [
        { name: 'game', writable: true, signer: false },
        { name: 'player_state', writable: true, signer: false },
        { name: 'player', writable: false, signer: true }
      ],
      args: [
        { name: 'amount', type: 'u64' },
        { name: 'action', type: { defined: { name: 'BetAction' } } }
      ]
    }
  ],
  types: [
    {
      name: 'BetAction',
      type: {
        kind: 'enum',
        variants: [{ name: 'Fold' }, { name: 'Call' }, { name: 'Raise' }]
      }
    }
  ]
} as unknown as Idl;

export type BetActionVariant = 'fold' | 'call' | 'raise';

export interface OnChainGame {
  gameId: string;
  host: string;
  players: string[];
  status: string;
  pot: string;
  currentBet: string;
  dealerIndex: number;
  currentPlayerIndex: number;
}

export interface OnChainPlayerState {
  game: string;
  player: string;
  chips: string;
  currentBet: string;
  hasFolded: boolean;
}

const getProvider = (connection: Connection, wallet: AnchorWallet) => {
  return new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
};

const getProgram = (connection: Connection, wallet: AnchorWallet, programId: PublicKey) => {
  const provider = getProvider(connection, wallet);
  return new (Program as any)(IDL, programId, provider) as Program;
};

const enumToString = (value: unknown) => {
  if (value && typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>);
    if (keys.length > 0) {
      return keys[0];
    }
  }
  return String(value ?? 'Unknown');
};

const toStringValue = (value: unknown) => {
  if (value && typeof value === 'object' && 'toString' in value) {
    return (value as { toString: () => string }).toString();
  }
  if (typeof value === 'number') {
    return value.toString();
  }
  return String(value ?? '0');
};

const toNumberValue = (value: unknown) => {
  if (typeof value === 'number') {
    return value;
  }
  if (value && typeof value === 'object' && 'toNumber' in value) {
    try {
      return (value as { toNumber: () => number }).toNumber();
    } catch {
      return 0;
    }
  }
  return Number(value ?? 0);
};

const u64ToBuffer = (value: number) => {
  const bn = new BN(value);
  return bn.toArrayLike(Buffer, 'le', 8);
};

export const deriveGamePda = (programId: PublicKey, host: PublicKey, gameId: number) => {
  return PublicKey.findProgramAddressSync([Buffer.from('game'), host.toBuffer(), u64ToBuffer(gameId)], programId);
};

export const derivePlayerStatePda = (programId: PublicKey, game: PublicKey, player: PublicKey) => {
  return PublicKey.findProgramAddressSync([
    Buffer.from('player_state'),
    game.toBuffer(),
    player.toBuffer()
  ], programId);
};

export const createGame = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gameId: number;
  buyInLamports: number;
}) => {
  const { connection, wallet, programId, gameId, buyInLamports } = params;
  const program = getProgram(connection, wallet, programId);
  const host = wallet.publicKey as PublicKey;
  const [gamePda] = deriveGamePda(programId, host, gameId);
  const [playerStatePda] = derivePlayerStatePda(programId, gamePda, host);

  const signature = await program.methods
    .createGame(new BN(gameId), new BN(buyInLamports))
    .accounts({
      host,
      game: gamePda,
      player_state: playerStatePda,
      system_program: SystemProgram.programId
    })
    .rpc();

  return { signature, gamePda, playerStatePda };
};

export const joinGame = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
  buyInLamports: number;
}) => {
  const { connection, wallet, programId, gamePda, buyInLamports } = params;
  const program = getProgram(connection, wallet, programId);
  const player = wallet.publicKey as PublicKey;
  const [playerStatePda] = derivePlayerStatePda(programId, gamePda, player);

  const signature = await program.methods
    .joinGame(new BN(buyInLamports))
    .accounts({
      player,
      game: gamePda,
      player_state: playerStatePda,
      system_program: SystemProgram.programId
    })
    .rpc();

  return { signature, playerStatePda };
};

export const initPlayerState = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
}) => {
  const { connection, wallet, programId, gamePda } = params;
  const program = getProgram(connection, wallet, programId);
  const player = wallet.publicKey as PublicKey;
  const [playerStatePda] = derivePlayerStatePda(programId, gamePda, player);

  const signature = await program.methods
    .initPlayerState()
    .accounts({
      player,
      game: gamePda,
      player_state: playerStatePda,
      system_program: SystemProgram.programId
    })
    .rpc();

  return { signature, playerStatePda };
};

export const placeBet = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
  playerStatePda: PublicKey;
  amountLamports: number;
  action: BetActionVariant;
}) => {
  const { connection, wallet, programId, gamePda, playerStatePda, amountLamports, action } = params;
  const program = getProgram(connection, wallet, programId);
  const player = wallet.publicKey as PublicKey;

  const signature = await program.methods
    .bet(new BN(amountLamports), { [action]: {} })
    .accounts({
      game: gamePda,
      player_state: playerStatePda,
      player
    })
    .rpc();

  return { signature };
};

export const fetchGame = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
}): Promise<OnChainGame> => {
  const { connection, wallet, programId, gamePda } = params;
  const program = getProgram(connection, wallet, programId);
  const account = await (program.account as any).game.fetch(gamePda);

  const gameId = account.gameId ?? account.game_id;
  const host = account.host;
  const players = account.players ?? [];
  const status = account.status;
  const pot = account.pot;
  const currentBet = account.currentBet ?? account.current_bet;
  const dealerIndex = account.dealerIndex ?? account.dealer_index;
  const currentPlayerIndex = account.currentPlayerIndex ?? account.current_player_index;

  return {
    gameId: toStringValue(gameId),
    host: host?.toBase58 ? host.toBase58() : String(host ?? ''),
    players: (players ?? []).map((p: PublicKey) => (p?.toBase58 ? p.toBase58() : String(p))),
    status: enumToString(status),
    pot: toStringValue(pot),
    currentBet: toStringValue(currentBet),
    dealerIndex: toNumberValue(dealerIndex),
    currentPlayerIndex: toNumberValue(currentPlayerIndex)
  };
};

export const fetchPlayerState = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  playerStatePda: PublicKey;
}): Promise<OnChainPlayerState> => {
  const { connection, wallet, programId, playerStatePda } = params;
  const program = getProgram(connection, wallet, programId);
  const account = await (program.account as any).playerState.fetch(playerStatePda);

  const game = account.game;
  const player = account.player;
  const chips = account.chips;
  const currentBet = account.currentBet ?? account.current_bet;
  const hasFolded = account.hasFolded ?? account.has_folded;

  return {
    game: game?.toBase58 ? game.toBase58() : String(game ?? ''),
    player: player?.toBase58 ? player.toBase58() : String(player ?? ''),
    chips: toStringValue(chips),
    currentBet: toStringValue(currentBet),
    hasFolded: Boolean(hasFolded)
  };
};
