import { AnchorProvider, BN, Program, type Idl } from '@coral-xyz/anchor';
import { PublicKey, SystemProgram, type Connection } from '@solana/web3.js';
import type { AnchorWallet } from '@solana/wallet-adapter-react';
import {
  getClusterAccAddress,
  getCompDefAccAddress,
  getCompDefAccOffset,
  getComputationAccAddress,
  getExecutingPoolAccAddress,
  getMXEAccAddress,
  getMempoolAccAddress
} from '@arcium-hq/client';

const IDL = {
  version: '0.1.0',
  name: 'crypto_bluff',
  address: '11111111111111111111111111111111',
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
    },
    {
      name: 'queue_prove_entry_fee',
      discriminator: [128, 236, 62, 30, 144, 193, 3, 115],
      accounts: [
        { name: 'payer', writable: true, signer: true },
        { name: 'sign_pda_account', writable: true, signer: false },
        { name: 'mxe_account', writable: false, signer: false },
        { name: 'mempool_account', writable: true, signer: false },
        { name: 'executing_pool', writable: true, signer: false },
        { name: 'computation_account', writable: true, signer: false },
        { name: 'comp_def_account', writable: false, signer: false },
        { name: 'cluster_account', writable: true, signer: false },
        { name: 'pool_account', writable: true, signer: false },
        { name: 'clock_account', writable: true, signer: false },
        { name: 'system_program', writable: false, signer: false },
        { name: 'arcium_program', writable: false, signer: false },
        { name: 'player_state', writable: true, signer: false }
      ],
      args: [
        { name: 'computation_offset', type: 'u64' },
        { name: 'client_pubkey', type: { array: ['u8', 32] } }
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
  const idlWithAddress = { ...IDL, address: programId.toBase58() } as Idl;
  return new (Program as any)(idlWithAddress, provider) as Program;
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
      playerState: playerStatePda,
      systemProgram: SystemProgram.programId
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
      playerState: playerStatePda,
      systemProgram: SystemProgram.programId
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
      playerState: playerStatePda,
      systemProgram: SystemProgram.programId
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
      playerState: playerStatePda,
      player
    })
    .rpc();

  return { signature };
};

const ARCIUM_PROGRAM_ID = new PublicKey('Arcj82pX7HxYKLR92qvgZUAd7vGS1k4hQvAFcPATFdEQ');
const ARCIUM_POOL_ACCOUNT = new PublicKey('G2sRWJvi3xoyh5k2gY49eG9L8YhAEWQPtNb1zb1GXTtC');
const ARCIUM_CLOCK_ACCOUNT = new PublicKey('7EbMUTLo5DjdzbN7s8BXeZwXzEwNQb1hScfRvWg8a6ot');

const getSignPdaAccount = (programId: PublicKey) => {
  return PublicKey.findProgramAddressSync([
    Buffer.from('ArciumSignerAccount')
  ], programId)[0];
};

export const queueProveEntryFee = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  playerStatePda: PublicKey;
  clusterOffset: number;
  clientPubkey: Uint8Array;
}) => {
  const { connection, wallet, programId, playerStatePda, clusterOffset, clientPubkey } = params;
  const program = getProgram(connection, wallet, programId);
  const payer = wallet.publicKey as PublicKey;

  const compDefOffsetBytes = getCompDefAccOffset('prove_entry_fee');
  const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);

  const computationOffset = new BN(Date.now());

  const signPdaAccount = getSignPdaAccount(programId);
  const mxeAccount = getMXEAccAddress(programId);
  const mempoolAccount = getMempoolAccAddress(clusterOffset);
  const executingPool = getExecutingPoolAccAddress(clusterOffset);
  const computationAccount = getComputationAccAddress(clusterOffset, computationOffset);
  const compDefAccount = getCompDefAccAddress(programId, compDefOffset);
  const clusterAccount = getClusterAccAddress(clusterOffset);

  const compDefInfo = await connection.getAccountInfo(compDefAccount);
  if (!compDefInfo) {
    throw new Error('Computation definition not initialized. Run scripts/init-devnet.ts');
  }

  const signature = await (program.methods as any)
    .queueProveEntryFee(computationOffset, Array.from(clientPubkey))
    .accounts({
      payer,
      signPdaAccount: signPdaAccount,
      mxeAccount: mxeAccount,
      mempoolAccount: mempoolAccount,
      executingPool: executingPool,
      computationAccount: computationAccount,
      compDefAccount: compDefAccount,
      clusterAccount: clusterAccount,
      poolAccount: ARCIUM_POOL_ACCOUNT,
      clockAccount: ARCIUM_CLOCK_ACCOUNT,
      systemProgram: SystemProgram.programId,
      arciumProgram: ARCIUM_PROGRAM_ID,
      playerState: playerStatePda
    })
    .rpc();

  return { signature, computationOffset };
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
