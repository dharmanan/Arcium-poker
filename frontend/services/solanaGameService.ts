import { AnchorProvider, BN, Program, type Idl } from '@coral-xyz/anchor';
import { PublicKey, SystemProgram, type Connection } from '@solana/web3.js';
import type { AnchorWallet } from '@solana/wallet-adapter-react';
import idlJson from '../idl/crypto_bluff.json';
import {
  getClusterAccAddress,
  getCompDefAccAddress,
  getCompDefAccOffset,
  getComputationAccAddress,
  getExecutingPoolAccAddress,
  getMXEAccAddress,
  getMempoolAccAddress
} from '@arcium-hq/client';
import { retryWithBackoff } from '../utils/rpcRetry';

const IDL = idlJson as unknown as Idl;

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
  communityCardsLen: number;
  communityCardsData: number[];
  deckStateLen: number;
}

export interface OnChainPlayerState {
  game: string;
  player: string;
  handLen: number;
  handData: number[];
  chips: string;
  currentBet: string;
  hasFolded: boolean;
  entryPaid: boolean;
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

  // Get fresh blockhash to avoid "transaction already processed" errors
  const { blockhash, lastValidBlockHeight } = await retryWithBackoff(() => 
    connection.getLatestBlockhash('confirmed')
  );

  const signature = await program.methods
    .createGame(new BN(gameId), new BN(buyInLamports))
    .accounts({
      host,
      game: gamePda,
      playerState: playerStatePda,
      systemProgram: SystemProgram.programId
    })
    .rpc({
      skipPreflight: false,
      commitment: 'confirmed'
    });

  // Confirm the transaction
  await connection.confirmTransaction({
    signature,
    blockhash,
    lastValidBlockHeight
  }, 'confirmed');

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

  // Get fresh blockhash to avoid "transaction already processed" errors
  const { blockhash, lastValidBlockHeight } = await retryWithBackoff(() => 
    connection.getLatestBlockhash('confirmed')
  );

  const signature = await program.methods
    .joinGame(new BN(buyInLamports))
    .accounts({
      player,
      game: gamePda,
      playerState: playerStatePda,
      systemProgram: SystemProgram.programId
    })
    .rpc({
      skipPreflight: false,
      commitment: 'confirmed'
    });

  // Confirm the transaction
  await connection.confirmTransaction({
    signature,
    blockhash,
    lastValidBlockHeight
  }, 'confirmed');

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
  remainingPlayerStates?: PublicKey[];
  amountLamports: number;
  action: BetActionVariant;
}) => {
  const { connection, wallet, programId, gamePda, playerStatePda, remainingPlayerStates, amountLamports, action } = params;
  const program = getProgram(connection, wallet, programId);
  const player = wallet.publicKey as PublicKey;

  const method = program.methods
    .bet(new BN(amountLamports), { [action]: {} })
    .accounts({
      game: gamePda,
      playerState: playerStatePda,
      player
    });

  if (remainingPlayerStates?.length) {
    method.remainingAccounts(
      remainingPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }))
    );
  }

  const { blockhash, lastValidBlockHeight } = await retryWithBackoff(() => 
    connection.getLatestBlockhash('confirmed')
  );
  const signature = await method.rpc({
    skipPreflight: false,
    commitment: 'confirmed'
  });

  await connection.confirmTransaction({
    signature,
    blockhash,
    lastValidBlockHeight
  }, 'confirmed');

  return { signature };
};

export const repairPlayerState = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
  playerStatePda: PublicKey;
}) => {
  const { connection, wallet, programId, gamePda, playerStatePda } = params;
  const program = getProgram(connection, wallet, programId);
  const player = wallet.publicKey as PublicKey;

  const signature = await (program.methods as any)
    .repairPlayerState()
    .accounts({
      player,
      game: gamePda,
      playerState: playerStatePda
    })
    .rpc();

  return { signature };
};

export const resetHand = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
  remainingPlayerStates?: PublicKey[];
}) => {
  const { connection, wallet, programId, gamePda, remainingPlayerStates } = params;
  const program = getProgram(connection, wallet, programId);
  const host = wallet.publicKey as PublicKey;

  const method = program.methods
    .resetHand()
    .accounts({
      game: gamePda,
      host,
    });

  if (remainingPlayerStates?.length) {
    method.remainingAccounts(
      remainingPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }))
    );
  }

  const signature = await method.rpc();
  return { signature };
};

export const resolveShowdown = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
  remainingPlayerStates?: PublicKey[];
}) => {
  const { connection, wallet, programId, gamePda, remainingPlayerStates } = params;
  const program = getProgram(connection, wallet, programId);
  const host = wallet.publicKey as PublicKey;

  const method = program.methods
    .resolveShowdown()
    .accounts({
      game: gamePda,
      host,
    });

  if (remainingPlayerStates?.length) {
    method.remainingAccounts(
      remainingPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }))
    );
  }

  const signature = await method.rpc();
  return { signature };
};

export const queueShuffleAndDealCardsV3 = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
  gameId: number;
  clusterOffset: number;
  playerStatePda: PublicKey;
  clientPubkey: Uint8Array;
  shuffleSeed: bigint;
  clientNonce: bigint;
}) => {
  const { connection, wallet, programId, gamePda, gameId, clusterOffset, playerStatePda, clientPubkey, shuffleSeed, clientNonce } = params;
  const program = getProgram(connection, wallet, programId);
  const payer = wallet.publicKey as PublicKey;

  const compDefOffsetBytes = getCompDefAccOffset('shuffle_and_deal_cards_v3');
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

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');

  const signature = await (program.methods as any)
    .queueShuffleAndDealCardsV3(
      computationOffset,
      new BN(gameId),
      new BN(shuffleSeed.toString()),
      Array.from(clientPubkey),
      new BN(clientNonce.toString())
    )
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
      game: gamePda,
      playerState: playerStatePda
    })
    .rpc({
      skipPreflight: false,
      commitment: 'confirmed'
    });

  await connection.confirmTransaction({
    signature,
    blockhash,
    lastValidBlockHeight
  }, 'confirmed');

  return { signature };
};

export const queueEvaluateHand = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
  clusterOffset: number;
  remainingPlayerStates?: PublicKey[];
  mxeNonce: bigint;
}) => {
  const { connection, wallet, programId, gamePda, clusterOffset, remainingPlayerStates, mxeNonce } = params;
  const program = getProgram(connection, wallet, programId);
  const payer = wallet.publicKey as PublicKey;

  const compDefOffsetBytes = getCompDefAccOffset('evaluate_hand_v2');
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

  const method = (program.methods as any)
    .queueEvaluateHand(computationOffset, new BN(mxeNonce.toString()))
    .accounts({
      payer,
      signPdaAccount,
      mxeAccount,
      mempoolAccount,
      executingPool,
      computationAccount,
      compDefAccount,
      clusterAccount,
      poolAccount: ARCIUM_POOL_ACCOUNT,
      clockAccount: ARCIUM_CLOCK_ACCOUNT,
      systemProgram: SystemProgram.programId,
      arciumProgram: ARCIUM_PROGRAM_ID,
      game: gamePda,
    });

  if (remainingPlayerStates?.length) {
    method.remainingAccounts(
      remainingPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }))
    );
  }

  const signature = await method.rpc();
  return { signature };
};

export const devnetSyncChips = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  gamePda: PublicKey;
  player: PublicKey;
  amount: number;
}) => {
  const { connection, wallet, programId, gamePda, player, amount } = params;
  const program = getProgram(connection, wallet, programId);

  const [playerStatePda] = derivePlayerStatePda(programId, gamePda, player);

  const signature = await (program.methods as any)
    .devnetSyncChips(new BN(amount))
    .accounts({
      host: wallet.publicKey as PublicKey,
      player,
      game: gamePda,
      playerState: playerStatePda,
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
  entryFee: bigint;
  clientNonce: bigint;
}) => {
  const { connection, wallet, programId, playerStatePda, clusterOffset, clientPubkey, entryFee, clientNonce } = params;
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

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');

  const signature = await (program.methods as any)
    .queueProveEntryFee(
      computationOffset,
      new BN(entryFee.toString()),
      Array.from(clientPubkey),
      new BN(clientNonce.toString())
    )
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
    .rpc({
      skipPreflight: false,
      commitment: 'confirmed'
    });

  await connection.confirmTransaction({
    signature,
    blockhash,
    lastValidBlockHeight
  }, 'confirmed');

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
  if (!(program as any).account?.game?.fetch) {
    throw new Error('IDL missing account definitions for game.');
  }
  const account = await (program.account as any).game.fetch(gamePda);

  const gameId = account.gameId ?? account.game_id;
  const host = account.host;
  const players = account.players ?? [];
  const status = account.status;
  const pot = account.pot;
  const currentBet = account.currentBet ?? account.current_bet;
  const dealerIndex = account.dealerIndex ?? account.dealer_index;
  const currentPlayerIndex = account.currentPlayerIndex ?? account.current_player_index;
  const communityCards = account.communityCards ?? account.community_cards ?? [];
  const deckState = account.deckState ?? account.deck_state ?? [];

  return {
    gameId: toStringValue(gameId),
    host: host?.toBase58 ? host.toBase58() : String(host ?? ''),
    players: (players ?? []).map((p: PublicKey) => (p?.toBase58 ? p.toBase58() : String(p))),
    status: enumToString(status),
    pot: toStringValue(pot),
    currentBet: toStringValue(currentBet),
    dealerIndex: toNumberValue(dealerIndex),
    currentPlayerIndex: toNumberValue(currentPlayerIndex),
    communityCardsLen: Array.isArray(communityCards) ? communityCards.length : Number(communityCards?.length ?? 0),
    communityCardsData: Array.isArray(communityCards) ? communityCards : Array.from(communityCards ?? []),
    deckStateLen: Array.isArray(deckState) ? deckState.length : Number(deckState?.length ?? 0)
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
  if (!(program as any).account?.playerState?.fetch) {
    throw new Error('IDL missing account definitions for player_state.');
  }
  const account = await (program.account as any).playerState.fetch(playerStatePda);

  const game = account.game;
  const player = account.player;
  const hand = account.hand ?? [];
  const chips = account.chips;
  const currentBet = account.currentBet ?? account.current_bet;
  const hasFolded = account.hasFolded ?? account.has_folded;
  const entryPaid = account.entryPaid ?? account.entry_paid;

  return {
    game: game?.toBase58 ? game.toBase58() : String(game ?? ''),
    player: player?.toBase58 ? player.toBase58() : String(player ?? ''),
    handLen: Array.isArray(hand) ? hand.length : Number(hand?.length ?? 0),
    handData: Array.isArray(hand) ? hand : Array.from(hand ?? []),
    chips: toStringValue(chips),
    currentBet: toStringValue(currentBet),
    hasFolded: Boolean(hasFolded),
    entryPaid: Boolean(entryPaid)
  };
};

// Poll for MPC callback completion (entry_paid becomes true)
export const waitForEntryPaid = async (params: {
  connection: Connection;
  wallet: AnchorWallet;
  programId: PublicKey;
  playerStatePda: PublicKey;
  timeoutMs?: number;
  pollIntervalMs?: number;
  onStatusUpdate?: (status: string) => void;
}): Promise<boolean> => {
  const { 
    connection, 
    wallet, 
    programId, 
    playerStatePda, 
    timeoutMs = 60000, 
    pollIntervalMs = 3000,
    onStatusUpdate 
  } = params;

  console.log('[waitForEntryPaid] Starting poll for playerStatePda:', playerStatePda.toBase58());
  const startTime = Date.now();
  let attempts = 0;

  while (Date.now() - startTime < timeoutMs) {
    attempts++;
    console.log(`[waitForEntryPaid] Attempt ${attempts}...`);
    try {
      const state = await fetchPlayerState({ connection, wallet, programId, playerStatePda });
      console.log(`[waitForEntryPaid] State:`, state);
      if (state.entryPaid) {
        onStatusUpdate?.(`✓ MPC callback confirmed after ${attempts} attempts`);
        return true;
      }
      onStatusUpdate?.(`Waiting for MPC callback... (attempt ${attempts})`);
    } catch (error) {
      console.error(`[waitForEntryPaid] Error:`, error);
      onStatusUpdate?.(`Polling error: ${error instanceof Error ? error.message : 'Unknown'}`);
    }
    await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
  }

  onStatusUpdate?.(`⚠️ Timeout waiting for MPC callback after ${timeoutMs}ms`);
  return false;
};
