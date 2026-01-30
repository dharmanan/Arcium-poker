import { AnchorProvider, Program, Wallet, type Idl } from "@coral-xyz/anchor";
import { BN } from "bn.js";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { createServer } from "http";
import {
  getClusterAccAddress,
  getCompDefAccAddress,
  getCompDefAccOffset,
  getComputationAccAddress,
  getExecutingPoolAccAddress,
  getMXEAccAddress,
  getMempoolAccAddress,
  x25519,
} from "@arcium-hq/client";
import fs from "fs";
import path from "path";

// Load bot.env file manually
const loadBotEnv = (filePath: string) => {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
};
loadBotEnv(path.resolve(__dirname, "../bot.env"));

const ARCIUM_PROGRAM_ID = new PublicKey("Arcj82pX7HxYKLR92qvgZUAd7vGS1k4hQvAFcPATFdEQ");
const ARCIUM_POOL_ACCOUNT = new PublicKey("G2sRWJvi3xoyh5k2gY49eG9L8YhAEWQPtNb1zb1GXTtC");
const ARCIUM_CLOCK_ACCOUNT = new PublicKey("7EbMUTLo5DjdzbN7s8BXeZwXzEwNQb1hScfRvWg8a6ot");

const DEFAULT_RPC = "https://api.devnet.solana.com";

const getSignPdaAccount = (programId: PublicKey) => {
  return PublicKey.findProgramAddressSync([Buffer.from("ArciumSignerAccount")], programId)[0];
};

const deriveGamePda = (programId: PublicKey, host: PublicKey, gameId: number) => {
  const bn = new BN(gameId);
  const gameIdBytes = bn.toArrayLike(Buffer, "le", 8);
  return PublicKey.findProgramAddressSync([Buffer.from("game"), host.toBuffer(), gameIdBytes], programId)[0];
};

const derivePlayerStatePda = (programId: PublicKey, game: PublicKey, player: PublicKey) => {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("player_state"), game.toBuffer(), player.toBuffer()],
    programId
  )[0];
};

const parseBotEnv = (filePath: string) => {
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  const secrets: Record<string, string> = {};
  const configs: Record<string, string> = {};
  for (const line of lines) {
    const match = line.match(/^(BOT_\d+)_SECRET_BASE64=(.+)$/);
    if (match) {
      secrets[match[1]] = match[2].trim();
    }
    const configMatch = line.match(/^(BOT_[A-Z_]+)=(.+)$/);
    if (configMatch) {
      configs[configMatch[1]] = configMatch[2].trim();
    }
  }
  return { secrets, configs };
};

const normalizeStatus = (status: unknown) => toStatusKey(status).toLowerCase();

const toStatusKey = (status: unknown) => {
  if (status && typeof status === "object") {
    const keys = Object.keys(status as Record<string, unknown>);
    if (keys.length > 0) return keys[0];
  }
  return String(status ?? "Unknown");
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const loadIdl = () => {
  const candidates = [
    path.resolve(__dirname, "../target/idl/crypto_bluff.json"),
    path.resolve(__dirname, "../frontend/idl/crypto_bluff.json"),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, "utf8")) as Idl;
    }
  }
  throw new Error("IDL not found. Run arcium build first.");
};

const getProgram = (idl: Idl, programId: PublicKey, provider: AnchorProvider) => {
  const idlWithAddress = { ...idl, address: programId.toBase58() } as Idl;
  return new (Program as any)(idlWithAddress, provider) as Program;
};

const findLatestGame = async (
  program: Program,
  statusFilter?: string[],
  hostFilter?: PublicKey
) => {
  const games = await (program as any).account.game.all();
  if (!games?.length) {
    return null;
  }
  const normalizedFilter = statusFilter?.map((status) => status.toLowerCase());
  const sorted = games
    .map((g: any) => ({
      pubkey: g.publicKey as PublicKey,
      account: g.account,
    }))
    .filter((g) => {
      if (!normalizedFilter?.length) return true;
      const status = toStatusKey(g.account.status).toLowerCase();
      return normalizedFilter.includes(status);
    })
    .filter((g) => {
      if (!hostFilter) return true;
      const host = g.account.host as PublicKey | undefined;
      return host?.toBase58?.() === hostFilter.toBase58();
    })
    .sort((a, b) => {
      const aId = Number(a.account.gameId ?? a.account.game_id ?? 0);
      const bId = Number(b.account.gameId ?? b.account.game_id ?? 0);
      return bId - aId;
    });
  const latest = sorted[0];
  if (!latest) {
    return null;
  }
  return {
    host: latest.account.host as PublicKey,
    gameId: Number(latest.account.gameId ?? latest.account.game_id ?? 0),
  };
};

const buildProvider = (connection: Connection, keypair: Keypair) => {
  const wallet = new Wallet(keypair);
  return new AnchorProvider(connection, wallet, { commitment: "confirmed" });
};

const ensurePlayerState = async (
  program: Program,
  provider: AnchorProvider,
  programId: PublicKey,
  gamePda: PublicKey,
  bot: Keypair
) => {
  const playerStatePda = derivePlayerStatePda(programId, gamePda, bot.publicKey);
  const account = await provider.connection.getAccountInfo(playerStatePda);
  let needsInit = !account;
  if (account?.data) {
    try {
      (program as any).coder.accounts.decode("PlayerState", account.data);
    } catch {
      needsInit = true;
    }
  }
  if (needsInit) {
    await (program.methods as any)
      .initPlayerState()
      .accounts({
        player: bot.publicKey,
        game: gamePda,
        playerState: playerStatePda,
        systemProgram: SystemProgram.programId,
      })
      .signers([bot])
      .rpc();
  }
  return playerStatePda;
};

const queueProveEntryFee = async (
  program: Program,
  provider: AnchorProvider,
  programId: PublicKey,
  playerStatePda: PublicKey,
  clusterOffset: number
) => {
  const compDefOffsetBytes = getCompDefAccOffset("prove_entry_fee");
  const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);
  const computationOffset = new BN(Date.now());

  const signPdaAccount = getSignPdaAccount(programId);
  const mxeAccount = getMXEAccAddress(programId);
  const mempoolAccount = getMempoolAccAddress(clusterOffset);
  const executingPool = getExecutingPoolAccAddress(clusterOffset);
  const computationAccount = getComputationAccAddress(clusterOffset, computationOffset);
  const compDefAccount = getCompDefAccAddress(programId, compDefOffset);
  const clusterAccount = getClusterAccAddress(clusterOffset);

  const compDefInfo = await provider.connection.getAccountInfo(compDefAccount);
  if (!compDefInfo) {
    throw new Error("Computation definition not initialized. Run scripts/init-devnet.ts");
  }

  const privateKey = x25519.utils.randomPrivateKey();
  const clientPubkey = x25519.getPublicKey(privateKey);
  const clientNonceBytes = crypto.getRandomValues(new Uint8Array(16));
  const clientNonce = BigInt("0x" + Array.from(clientNonceBytes).map((b) => b.toString(16).padStart(2, "0")).join(""));

  // Entry fee amount - use a default value (5000 chips = 5000 lamports equivalent)
  const entryFee = BigInt(5000);

  await (program.methods as any)
    .queueProveEntryFee(
      computationOffset,
      new BN(entryFee.toString()),
      Array.from(clientPubkey),
      new BN(clientNonce.toString())
    )
    .accounts({
      payer: provider.publicKey,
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
      playerState: playerStatePda,
    })
    .rpc();
};

const queueEvaluateHand = async (
  program: Program,
  provider: AnchorProvider,
  programId: PublicKey,
  gamePda: PublicKey,
  remainingPlayerStates: PublicKey[],
  clusterOffset: number
) => {
  const compDefOffsetBytes = getCompDefAccOffset("evaluate_hand_v2");
  const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);
  const computationOffset = new BN(Date.now());

  const signPdaAccount = getSignPdaAccount(programId);
  const mxeAccount = getMXEAccAddress(programId);
  const mempoolAccount = getMempoolAccAddress(clusterOffset);
  const executingPool = getExecutingPoolAccAddress(clusterOffset);
  const computationAccount = getComputationAccAddress(clusterOffset, computationOffset);
  const compDefAccount = getCompDefAccAddress(programId, compDefOffset);
  const clusterAccount = getClusterAccAddress(clusterOffset);

  const compDefInfo = await provider.connection.getAccountInfo(compDefAccount);
  if (!compDefInfo) {
    throw new Error("Computation definition not initialized. Run scripts/init-devnet.ts");
  }

  const mxeNonceBytes = crypto.getRandomValues(new Uint8Array(16));
  const mxeNonce = BigInt("0x" + Array.from(mxeNonceBytes).map((b) => b.toString(16).padStart(2, "0")).join(""));

  await (program.methods as any)
    .queueEvaluateHand(computationOffset, new BN(mxeNonce.toString()))
    .accounts({
      payer: provider.publicKey,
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
    })
    .remainingAccounts(remainingPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
    .rpc();
};

const waitForEntryPaid = async (program: Program, playerStatePda: PublicKey) => {
  const start = Date.now();
  while (Date.now() - start < 120000) {
    try {
      const account = await (program as any).account.playerState.fetch(playerStatePda);
      if (account.entryPaid ?? account.entry_paid) {
        return true;
      }
    } catch (error) {
      const message = String(error);
      if (!message.includes("Account does not exist")) {
        console.error("[BOT] waitForEntryPaid fetch failed", error);
      }
    }
    await sleep(3000);
  }
  return false;
};

const fetchPlayerStateSafe = async (
  program: Program,
  playerStatePda: PublicKey,
  maxRetries = 5
) => {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await (program as any).account.playerState.fetch(playerStatePda);
    } catch (error) {
      lastError = error;
      const message = String(error);
      if (!message.includes("Account does not exist") && !message.includes("has no data")) {
        throw error;
      }
      await sleep(1000 + attempt * 1000);
    }
  }
  throw lastError;
};

const devnetBypassShuffleAndDeal = async (
  program: Program,
  hostKeypair: Keypair,
  gamePda: PublicKey
) => {
  await (program.methods as any)
    .devnetBypassShuffleAndDeal()
    .accounts({
      host: hostKeypair.publicKey,
      game: gamePda,
    })
    .signers([hostKeypair])
    .rpc();
};

const joinGameIfNeeded = async (
  program: Program,
  provider: AnchorProvider,
  gamePda: PublicKey,
  playerStatePda: PublicKey,
  buyInLamports: number,
  programId: PublicKey,
  idl: Idl
) => {
  const gameAccount = await (program as any).account.game.fetch(gamePda);
  const status = normalizeStatus(gameAccount.status);
  const players: PublicKey[] = gameAccount.players ?? [];
  console.log(`[${provider.publicKey.toBase58()}] game status=${status} players=${players.length}`);
  if (status !== "waitingforplayers" && status !== "waiting_for_players") {
    return;
  }
  if (players.some((p) => p.toBase58() === provider.publicKey.toBase58())) {
    console.log(`[${provider.publicKey.toBase58()}] already joined`);
    return;
  }
  const safeBuyIn = Number.isFinite(buyInLamports) && buyInLamports > 0 ? buyInLamports : 1_000_000;
  try {
    await (program.methods as any)
      .joinGame(new BN(safeBuyIn))
      .accounts({
        player: provider.publicKey,
        game: gamePda,
        playerState: playerStatePda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log(`[${provider.publicKey.toBase58()}] joined game`);
  } catch (error) {
    const message = String(error);
    if (message.includes("Unknown action")) {
      console.warn(`[${provider.publicKey.toBase58()}] joinGame retry with fresh IDL`);
      const refreshedProgram = getProgram(idl, programId, provider);
      try {
        await (refreshedProgram.methods as any)
          .joinGame(new BN(safeBuyIn))
          .accounts({
            player: provider.publicKey,
            game: gamePda,
            playerState: playerStatePda,
            systemProgram: SystemProgram.programId,
          })
          .rpc();
        console.log(`[${provider.publicKey.toBase58()}] joined game (retry)`);
        return;
      } catch (retryError) {
        console.error(`[${provider.publicKey.toBase58()}] joinGame failed (retry)`, retryError);
      }
    }
    console.error(`[${provider.publicKey.toBase58()}] joinGame failed`, error);
  }
};

const startGameIfNeeded = async (
  program: Program,
  hostKeypair: Keypair | null,
  programId: PublicKey,
  gamePda: PublicKey
) => {
  if (!hostKeypair) return;
  const gameAccount = await (program as any).account.game.fetch(gamePda);
  const status = normalizeStatus(gameAccount.status);
  console.log(`[BOT] start_game check status=${status}`);
  if (status !== "waitingforplayers" && status !== "waiting_for_players") {
    return;
  }
  const players: PublicKey[] = gameAccount.players ?? [];
  const playerStateAccounts = players.map((p) => derivePlayerStatePda(programId, gamePda, p));
  try {
    await (program.methods as any)
      .startGame()
      .accounts({
        game: gamePda,
        host: hostKeypair.publicKey,
      })
      .remainingAccounts(playerStateAccounts.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
      .signers([hostKeypair])
      .rpc();
    console.log("[BOT] start_game sent");
  } catch (error) {
    console.error("[BOT] start_game failed", error);
  }
};

const placeBotBet = async (
  program: Program,
  provider: AnchorProvider,
  gamePda: PublicKey,
  playerStatePda: PublicKey,
  remainingPlayerStates: PublicKey[]
): Promise<boolean> => {
  let gameAccount: any;
  try {
    gameAccount = await (program as any).account.game.fetch(gamePda);
  } catch (error) {
    console.error(`[${provider.publicKey.toBase58()}] game fetch failed`, error);
    return false;
  }

  const status = normalizeStatus(gameAccount.status);
  if (!["preflop", "flop", "turn", "river"].includes(status)) {
    return false;
  }

  const currentPlayerIndex = Number(gameAccount.currentPlayerIndex ?? gameAccount.current_player_index ?? 0);
  const players: PublicKey[] = gameAccount.players ?? [];
  const currentPlayer = players[currentPlayerIndex];
  if (!currentPlayer || currentPlayer.toBase58() !== provider.publicKey.toBase58()) {
    return false;
  }

  let playerAccount: any | null = null;
  try {
    playerAccount = await (program as any).account.playerState.fetch(playerStatePda);
  } catch (error) {
    const errMsg = String(error);
    if (errMsg.includes("Invalid account discriminator") || errMsg.includes("AccountDiscriminatorMismatch")) {
      console.log(`[${provider.publicKey.toBase58()}] invalid player_state - repairing`);
      try {
        await (program.methods as any)
          .repairPlayerState()
          .accounts({
            player: provider.publicKey,
            game: gamePda,
            playerState: playerStatePda,
          })
          .rpc();
        playerAccount = await (program as any).account.playerState.fetch(playerStatePda);
      } catch (repairError) {
        console.error(`[${provider.publicKey.toBase58()}] repair failed`, repairError);
        return;
      }
    } else {
      console.error(`[${provider.publicKey.toBase58()}] player fetch failed`, error);
      return;
    }
  }

  if (playerAccount.hasFolded ?? playerAccount.has_folded) {
    return;
  }

  const currentBet = Number(gameAccount.currentBet ?? gameAccount.current_bet ?? 0);
  const playerCurrentBet = Number(playerAccount.currentBet ?? playerAccount.current_bet ?? 0);
  const callAmount = Math.max(0, currentBet - playerCurrentBet);
  const chips = Number(playerAccount.chips ?? 0);
  const pot = Number(gameAccount.pot ?? 0);
  const bigBlindRaw = Number(gameAccount.bigBlind ?? gameAccount.big_blind ?? 0);
  const bigBlind = bigBlindRaw > 0 ? bigBlindRaw : Math.max(10, currentBet || 100);
  
  // Advanced bot strategy with position awareness and bluff logic
  const makeDecision = (): { action: 'fold' | 'call' | 'raise'; raiseAmount: number } => {
    // Can't afford to call - fold
    if (callAmount > chips) {
      return { action: 'fold', raiseAmount: 0 };
    }
    
    // Calculate pot odds (simplified)
    const potOdds = callAmount / (pot + callAmount + 1);
    
    // Random factor for unpredictability (0.0 - 1.0)
    const luck = Math.random();
    
    // Aggression increases as game progresses
    const status = normalizeStatus(gameAccount.status);
    const stageAggression: Record<string, number> = {
      'preflop': 0.20,
      'flop': 0.30,
      'turn': 0.40,
      'river': 0.50,
    };
    const baseAggression = stageAggression[status] ?? 0.25;
    
    // Stack-based decisions
    const stackRatio = chips / (pot + 1);
    
    // Position awareness - later position = more aggressive
    const playerCount = gameAccount.players?.filter((p: any) => p && !p.equals?.(PublicKey.default)).length ?? 4;
    const currentIdx = Number(gameAccount.currentPlayerIndex ?? gameAccount.current_player_index ?? 0);
    const positionBonus = (currentIdx / playerCount) * 0.15; // 0-15% bonus for late position
    
    // Bluff frequency - higher when pot is small or in late position
    const bluffChance = (pot < bigBlind * 4 ? 0.25 : 0.12) + positionBonus;
    
    // Calculate effective aggression
    const effectiveAggression = Math.min(baseAggression + positionBonus, 0.60);
    
    // Decision logic:
    // 1. If free to check (callAmount = 0), often bet for value or bluff
    if (callAmount === 0) {
      // Continuation bet / value bet / bluff
      if (luck < effectiveAggression && chips >= bigBlind * 2) {
        // Bet sizing: 40-80% of pot
        const betPercent = 0.4 + luck * 0.4;
        const betSize = Math.min(
          Math.max(Math.floor(pot * betPercent), bigBlind * 2),
          Math.max(bigBlind * 6, Math.floor(chips / 4))
        );
        return { action: 'raise', raiseAmount: betSize };
      }
      return { action: 'call', raiseAmount: 0 }; // Check
    }
    
    // 2. Facing a bet - evaluate with improved logic
    
    // Big bet (> 60% pot) - be more selective
    const betToPotRatio = callAmount / (pot + 1);
    
    // Semi-bluff / re-raise opportunity
    if (luck < bluffChance && chips >= callAmount * 3 && stackRatio > 2) {
      // Re-raise as a bluff or semi-bluff
      const raiseSize = Math.min(
        Math.floor(callAmount * (2.5 + luck)),
        Math.max(bigBlind * 8, Math.floor(chips / 3))
      );
      return { action: 'raise', raiseAmount: raiseSize };
    }
    
    // Fold if facing big bet and not getting odds
    if (betToPotRatio > 0.5 && potOdds > 0.35 && luck < 0.40) {
      return { action: 'fold', raiseAmount: 0 };
    }
    
    // 3. Value raise when we're feeling strong
    if (luck < effectiveAggression * 0.6 && chips >= callAmount + bigBlind * 3 && stackRatio > 1.5) {
      // Raise: 2.2-3.5x current bet
      const raiseMultiplier = 2.2 + Math.random() * 1.3;
      const raiseSize = Math.min(
        Math.floor(Math.max(currentBet, bigBlind) * raiseMultiplier),
        Math.max(bigBlind * 6, Math.floor(chips / 4))
      );
      return { action: 'raise', raiseAmount: raiseSize };
    }
    
    // 4. Call more often in later streets (implied odds)
    const callBonus = status === 'river' ? 0.15 : (status === 'turn' ? 0.10 : 0);
    if (luck < 0.65 + callBonus || potOdds < 0.25) {
      return { action: 'call', raiseAmount: 0 };
    }
    
    // 5. Occasionally fold even with decent pot odds (balance)
    if (luck < 0.20 && betToPotRatio > 0.3) {
      return { action: 'fold', raiseAmount: 0 };
    }
    
    // 6. Default: call
    return { action: 'call', raiseAmount: 0 };
  };
  
  let decision = makeDecision();
  if (decision.action === 'raise') {
    const maxRaise = Math.max(0, chips);
    if (decision.raiseAmount > maxRaise) {
      decision = {
        action: callAmount > maxRaise ? 'fold' : 'call',
        raiseAmount: 0
      };
    }
  }
  if (decision.action === 'call' && callAmount > chips) {
    decision = { action: 'fold', raiseAmount: 0 };
  }
  const shortAddr = provider.publicKey.toBase58().slice(0, 8);

  try {
    if (decision.action === 'fold') {
      await (program.methods as any)
        .bet(new BN(0), { fold: {} })
        .accounts({
          game: gamePda,
          playerState: playerStatePda,
          player: provider.publicKey,
        })
        .remainingAccounts(remainingPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
        .rpc();
      console.log(`[${shortAddr}] FOLD (callAmount=${callAmount}, chips=${chips})`);
      return true;
    }
    
    if (decision.action === 'raise') {
      await (program.methods as any)
        .bet(new BN(decision.raiseAmount), { raise: {} })
        .accounts({
          game: gamePda,
          playerState: playerStatePda,
          player: provider.publicKey,
        })
        .remainingAccounts(remainingPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
        .rpc();
      console.log(`[${shortAddr}] RAISE ${decision.raiseAmount} (pot=${pot}, chips=${chips})`);
      return true;
    }

    await (program.methods as any)
      .bet(new BN(0), { call: {} })
      .accounts({
        game: gamePda,
        playerState: playerStatePda,
        player: provider.publicKey,
      })
      .remainingAccounts(remainingPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
      .rpc();
    console.log(`[${shortAddr}] CALL (callAmount=${callAmount}, pot=${pot})`);
    return true;
  } catch (error) {
    const errMsg = String(error);
    if (errMsg.includes('BorrowMutError') || errMsg.includes('already borrowed')) {
      console.log(`[${provider.publicKey.toBase58()}] BorrowMutError - will retry next cycle`);
    } else {
      console.error(`[${provider.publicKey.toBase58()}] bet failed`, error);
    }
    return false;
  }
};

const main = async () => {
  const rpcUrl = process.env.BOT_RPC_URL || process.env.RPC_URL || DEFAULT_RPC;
  const programId = new PublicKey(process.env.BOT_PROGRAM_ID || process.env.VITE_PROGRAM_ID || "3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");
  const clusterOffset = Number(process.env.BOT_CLUSTER_OFFSET || process.env.VITE_ARCIUM_CLUSTER_OFFSET || 456);
  let hostPublicKey = process.env.BOT_HOST_PUBLIC_KEY || process.env.HOST_PUBLIC_KEY;
  let gameId = Number(process.env.BOT_GAME_ID || process.env.GAME_ID || 0);
  const buyInLamports = Number(process.env.BOT_BUY_IN_LAMPORTS || 1_000_000);
  const once = (process.env.BOT_ONCE || "false").toLowerCase() === "true";
  const requireWaiting = (process.env.BOT_REQUIRE_WAITING ?? "true").toLowerCase() === "true";
  const requireTrigger = (process.env.BOT_REQUIRE_TRIGGER ?? "false").toLowerCase() === "true";
  const workerPort = Number(process.env.BOT_WORKER_PORT || 8787);
  const workerSecret = process.env.BOT_WORKER_SECRET || "";

  const idl = loadIdl();
  const connection = new Connection(rpcUrl, { commitment: "confirmed" });
  const tempProvider = buildProvider(connection, Keypair.generate());
  const tempProgram = getProgram(idl, programId, tempProvider);

  const { secrets, configs } = parseBotEnv(path.resolve(__dirname, "../bot.env"));
  const bypassEnabled = (configs.BOT_BYPASS_ENTRY_FEE ?? "false").toLowerCase() === "true";
  const bypassShuffle = (configs.BOT_BYPASS_SHUFFLE ?? "true").toLowerCase() === "true";
  const hostKeypairPath = configs.BOT_HOST_KEYPAIR_PATH || path.resolve(__dirname, "../.keys/devnet.json");
  const hostKeypair = bypassEnabled && fs.existsSync(hostKeypairPath)
    ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(hostKeypairPath, "utf8"))))
    : null;

  if (!hostPublicKey && hostKeypair) {
    hostPublicKey = hostKeypair.publicKey.toBase58();
  }

  if (!hostPublicKey || !gameId) {
    if (requireTrigger) {
      console.log("[BOT] waiting for trigger (BOT_REQUIRE_TRIGGER=true)");
    }
    const hostFilter = hostPublicKey ? new PublicKey(hostPublicKey) : undefined;
    while (!requireTrigger) {
      const latest = await findLatestGame(
        tempProgram,
        requireWaiting ? ["WaitingForPlayers"] : undefined,
        hostFilter
      );
      if (latest) {
        hostPublicKey = latest.host.toBase58();
        gameId = latest.gameId;
        break;
      }
      try {
        const games = await (tempProgram as any).account.game.all();
        const statuses = games
          .map((g: any) => toStatusKey(g.account.status))
          .reduce((acc: Record<string, number>, status: string) => {
            acc[status] = (acc[status] ?? 0) + 1;
            return acc;
          }, {});
        console.log("[BOT] waiting for a new game in WaitingForPlayers...", statuses);
      } catch (error) {
        console.log("[BOT] waiting for a new game in WaitingForPlayers...");
      }
      await sleep(4000);
    }
  }


  const botKeypairs = Object.entries(secrets).map(([key, b64]) => {
    const secret = Uint8Array.from(Buffer.from(b64, "base64"));
    return { label: key, keypair: Keypair.fromSecretKey(secret) };
  });

  const providers = botKeypairs.map(({ label, keypair }) => ({
    label,
    keypair,
    provider: buildProvider(connection, keypair),
  }));

  const runForTarget = async (
    targetHost: PublicKey,
    targetGameId: number,
    stopRequested: () => boolean
  ) => {
    const targetKey = `${targetHost.toBase58()}:${targetGameId}`;
    activeTargetKey = targetKey;
    const gamePda = deriveGamePda(programId, targetHost, targetGameId);
    let sawActiveHand = false;

    console.log("Bot worker started");
    console.log("RPC:", rpcUrl);
    console.log("Program:", programId.toBase58());
    console.log("Host:", targetHost.toBase58());
    console.log("Game:", gamePda.toBase58(), "(ID:", targetGameId, ")");
    console.log("Bots:", botKeypairs.map((b) => b.keypair.publicKey.toBase58()).join(", "));
    console.log("Require WaitingForPlayers:", requireWaiting);

    for (const bot of providers) {
      const program = getProgram(idl, programId, bot.provider);
      const playerStatePda = await ensurePlayerState(program, bot.provider, programId, gamePda, bot.keypair);
      const playerState = await fetchPlayerStateSafe(program, playerStatePda);
      if (!(playerState.entryPaid ?? playerState.entry_paid)) {
        if (bypassEnabled && hostKeypair && hostKeypair.publicKey.toBase58() === targetHost.toBase58()) {
          console.log(`[${bot.label}] devnet bypass entry fee`);
          try {
            await (program.methods as any)
              .devnetBypassEntryFee()
              .accounts({
                host: hostKeypair.publicKey,
                player: bot.keypair.publicKey,
                game: gamePda,
                playerState: playerStatePda,
              })
              .signers([bot.keypair, hostKeypair])
              .rpc();
            console.log(`[${bot.label}] entry fee bypassed`);
            await waitForEntryPaid(program, playerStatePda);
          } catch (error) {
            console.error(`[${bot.label}] bypass failed`, error);
            console.log(`[${bot.label}] retrying initPlayerState and bypass...`);
            const refreshedPlayerState = await ensurePlayerState(program, bot.provider, programId, gamePda, bot.keypair);
            try {
              await (program.methods as any)
                .devnetBypassEntryFee()
                .accounts({
                  host: hostKeypair.publicKey,
                  player: bot.keypair.publicKey,
                  game: gamePda,
                  playerState: refreshedPlayerState,
                })
                .signers([bot.keypair, hostKeypair])
                .rpc();
              console.log(`[${bot.label}] entry fee bypassed (retry)`);
              await waitForEntryPaid(program, refreshedPlayerState);
            } catch (retryError) {
              console.error(`[${bot.label}] bypass retry failed`, retryError);
              console.log(`[${bot.label}] falling back to prove entry fee`);
              await queueProveEntryFee(program, bot.provider, programId, refreshedPlayerState, clusterOffset);
              await waitForEntryPaid(program, refreshedPlayerState);
            }
          }
        } else {
          console.log(`[${bot.label}] queue prove entry fee`);
          await queueProveEntryFee(program, bot.provider, programId, playerStatePda, clusterOffset);
          await waitForEntryPaid(program, playerStatePda);
        }
      }
      try {
        await joinGameIfNeeded(program, bot.provider, gamePda, playerStatePda, buyInLamports, programId, idl);
      } catch (joinError) {
        const errMsg = String(joinError);
        if (errMsg.includes("EntryFeeNotPaid")) {
          console.log(`[${bot.label}] joinGame failed: entry not paid. Waiting and retrying...`);
          await waitForEntryPaid(program, playerStatePda);
          await joinGameIfNeeded(program, bot.provider, gamePda, playerStatePda, buyInLamports, programId, idl);
        } else {
          throw joinError;
        }
      }
      if (stopRequested()) return;
    }

    await startGameIfNeeded(
      getProgram(idl, programId, buildProvider(connection, hostKeypair ?? Keypair.generate())),
      hostKeypair && hostKeypair.publicKey.toBase58() === targetHost.toBase58() ? hostKeypair : null,
      programId,
      gamePda
    );

    const lastTurns = new Map<string, string>();
    const lastShowdownQueuedKey = new Map<string, string>();
    const lastShowdownQueuedAt = new Map<string, number>();
    const lastShuffleBypassAt = new Map<string, number>();
    try {
    do {
      if (stopRequested()) return;
      for (const bot of providers) {
        const program = getProgram(idl, programId, bot.provider);
        let gameAccount: any;
        try {
          gameAccount = await (program as any).account.game.fetch(gamePda);
        } catch (error) {
          console.error("[BOT] game fetch failed, stopping", error);
          return;
        }
        const players: PublicKey[] = gameAccount.players ?? [];
        const allCandidates = players.map((p) => derivePlayerStatePda(programId, gamePda, p));
        const allPlayerStates = (await Promise.all(
          allCandidates.map(async (pda) => {
            const acc = await bot.provider.connection.getAccountInfo(pda);
            if (!acc?.data) return null;
            try {
              (program as any).coder.accounts.decode("PlayerState", acc.data);
              return pda;
            } catch {
              return null;
            }
          })
        )).filter((pda): pda is PublicKey => Boolean(pda));
        const remainingPlayerStates = allPlayerStates.filter(
          (pda) => !pda.equals(derivePlayerStatePda(programId, gamePda, bot.keypair.publicKey))
        );
        const currentPlayerIndex = Number(gameAccount.currentPlayerIndex ?? gameAccount.current_player_index ?? 0);
        const status = normalizeStatus(gameAccount.status);
        const currentPlayer = players[currentPlayerIndex];
        const turnKey = `${status}:${currentPlayerIndex}:${gameAccount.currentBet?.toString?.() ?? gameAccount.current_bet?.toString?.() ?? "0"}`;
        const cacheKey = bot.keypair.publicKey.toBase58();
        console.log(`[BOT] ${bot.keypair.publicKey.toBase58().slice(0,8)} status=${status} currentIdx=${currentPlayerIndex} currentPlayer=${currentPlayer?.toBase58()?.slice(0,8) ?? 'none'}`);

        if (["preflop", "flop", "turn", "river", "showdown", "dealing", "shuffling"].includes(status)) {
          sawActiveHand = true;
        }

        if (sawActiveHand && (status === "waitingforplayers" || status === "waiting_for_players")) {
          console.log("[BOT] hand finished, returning to waiting state - stopping bots");
          return;
        }

        if (status === "finished") {
          console.log("[BOT] game finished, stopping bots");
          return;
        }

        // Check if current player (host) is folded and needs turn skipped
        if (["preflop", "flop", "turn", "river"].includes(status) && currentPlayer) {
          const currentPlayerPda = derivePlayerStatePda(programId, gamePda, currentPlayer);
          try {
            const currentPlayerState = await (program as any).account.playerState.fetch(currentPlayerPda);
            const isFolded = currentPlayerState.hasFolded ?? currentPlayerState.has_folded;
            const isHost = currentPlayer.toBase58() === targetHost.toBase58();
            const isBot = currentPlayer.toBase58() === bot.keypair.publicKey.toBase58();
            if (isFolded && isHost && hostKeypair) {
              console.log(`[BOT] Host is folded, using host keypair to skip turn`);
              const hostProgram = getProgram(idl, programId, buildProvider(connection, hostKeypair));
              const hostPlayerStatePda = derivePlayerStatePda(programId, gamePda, hostKeypair.publicKey);
              const otherPlayerStates = allPlayerStates.filter(
                (pda) => !pda.equals(hostPlayerStatePda)
              );
              try {
                await (hostProgram.methods as any)
                  .bet(new BN(0), { fold: {} })
                  .accounts({
                    game: gamePda,
                    playerState: hostPlayerStatePda,
                    player: hostKeypair.publicKey,
                  })
                  .remainingAccounts(otherPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
                  .signers([hostKeypair])
                  .rpc();
                console.log(`[BOT] Host folded turn skipped successfully`);
              } catch (foldErr) {
                console.error(`[BOT] Host fold skip failed`, foldErr);
              }
            } else if (isFolded && isBot) {
              if (lastTurns.get(cacheKey) === turnKey) {
                continue;
              }
              console.log(`[${bot.label}] folded but is current player - skipping turn`);
              const botPlayerStatePda = derivePlayerStatePda(programId, gamePda, bot.keypair.publicKey);
              const otherPlayerStates = allPlayerStates.filter((pda) => !pda.equals(botPlayerStatePda));
              try {
                await (program.methods as any)
                  .bet(new BN(0), { fold: {} })
                  .accounts({
                    game: gamePda,
                    playerState: botPlayerStatePda,
                    player: bot.keypair.publicKey,
                  })
                  .remainingAccounts(otherPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
                  .signers([bot.keypair])
                  .rpc();
                lastTurns.set(cacheKey, turnKey);
                console.log(`[${bot.label}] folded turn skipped successfully`);
              } catch (foldErr) {
                console.error(`[${bot.label}] folded turn skip failed`, foldErr);
              }
            }
          } catch (e) {
            // Ignore fetch errors
          }
        }

        // Handle Dealing state - MPC shuffle callback pending
        if (status === "dealing" || status === "shuffling") {
          if (
            bypassShuffle
            && hostKeypair
            && hostKeypair.publicKey.toBase58() === targetHost.toBase58()
          ) {
            const key = gamePda.toBase58();
            const last = lastShuffleBypassAt.get(key) ?? 0;
            if (Date.now() - last > 15000) {
              try {
                await devnetBypassShuffleAndDeal(
                  getProgram(idl, programId, buildProvider(connection, hostKeypair)),
                  hostKeypair,
                  gamePda
                );
                lastShuffleBypassAt.set(key, Date.now());
                console.log("[BOT] devnet bypass shuffle_and_deal applied");
              } catch (error) {
                console.error("[BOT] devnet bypass shuffle failed", error);
              }
            }
          } else {
            console.log("[BOT] Waiting for MPC shuffle callback (devnet may not process)...");
          }
          continue;
        }

        if (status === "showdown" && hostKeypair && hostKeypair.publicKey.toBase58() === targetHost.toBase58()) {
          const resetKey = gamePda.toBase58();
          const now = Date.now();
          const gameId = Number(gameAccount.gameId ?? gameAccount.game_id ?? 0);
          const dealerIndex = Number(gameAccount.dealerIndex ?? gameAccount.dealer_index ?? 0);
          const potValue = gameAccount.pot?.toString?.() ?? gameAccount.pot?.toString?.() ?? "0";
          const communityLen = Number(
            (gameAccount.communityCards ?? gameAccount.community_cards ?? []).length ?? 0
          );
          const deckLen = Number((gameAccount.deckState ?? gameAccount.deck_state ?? []).length ?? 0);
          const showdownKey = `${gameId}:${dealerIndex}:${potValue}:${communityLen}:${deckLen}`;

          if (lastShowdownQueuedKey.get(resetKey) === showdownKey) {
            continue;
          }
          if ((now - (lastShowdownQueuedAt.get(resetKey) ?? 0)) < 5000) {
            continue;
          }

          // On devnet, MPC callback may not arrive. Resolve showdown directly.
          try {
            const hostProgram = getProgram(idl, programId, buildProvider(connection, hostKeypair));
            await (hostProgram.methods as any)
              .resolveShowdown()
              .accounts({
                game: gamePda,
                host: hostKeypair.publicKey,
              })
              .remainingAccounts(allPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
              .signers([hostKeypair])
              .rpc();
            lastShowdownQueuedKey.set(resetKey, showdownKey);
            lastShowdownQueuedAt.set(resetKey, now);
            console.log("[BOT] resolve_showdown sent (devnet bypass)");
          } catch (error) {
            const errMsg = String(error);
            if (errMsg.includes("InstructionFallbackNotFound")) {
              // Program does not include resolve_showdown yet; avoid calling showdown again (requires River).
              lastShowdownQueuedKey.set(resetKey, showdownKey);
              lastShowdownQueuedAt.set(resetKey, now);
              console.warn("[BOT] resolve_showdown not available on-chain. Deploy updated program to finish showdown.");
              continue;
            }
            if (errMsg.includes("NotShowdownTime") || errMsg.includes("InvalidGameState")) {
              // Game state changed, skip
              continue;
            }
            console.error("[BOT] resolve_showdown failed", error);
          }
          continue;
        }

        if ((status === "waitingforplayers" || status === "waiting_for_players") && hostKeypair && hostKeypair.publicKey.toBase58() === targetHost.toBase58() && players.length >= 2) {
          try {
            const playerStateAccounts = players.map((p) => derivePlayerStatePda(programId, gamePda, p));
            await (program.methods as any)
              .startGame()
              .accounts({
                game: gamePda,
                host: hostKeypair.publicKey,
              })
              .remainingAccounts(playerStateAccounts.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
              .signers([hostKeypair])
              .rpc();
            console.log("[BOT] start_game sent (loop)");
          } catch (error) {
            console.error("[BOT] start_game failed (loop)", error);
          }
          continue;
        }

        // Check if game is stuck on river (all players have equal bets but game didn't advance)
        if (status === "river" && hostKeypair && hostKeypair.publicKey.toBase58() === targetHost.toBase58()) {
          const currentBet = Number(gameAccount.currentBet ?? gameAccount.current_bet ?? 0);
          // Check if all non-folded players have matched the current bet
          let allPlayersMatched = true;
          let nonFoldedCount = 0;
          for (const pda of allPlayerStates) {
            try {
              const ps = await (program as any).account.playerState.fetch(pda);
              const playerBet = Number(ps.currentBet ?? ps.current_bet ?? 0);
              const isFolded = ps.hasFolded ?? ps.has_folded;
              if (!isFolded) {
                nonFoldedCount++;
                if (playerBet < currentBet) {
                  allPlayersMatched = false;
                  break;
                }
              }
            } catch {
              // ignore
            }
          }
          // If all players matched and we have at least 2 non-folded, try to force showdown
          if (allPlayersMatched && nonFoldedCount >= 1) {
            console.log(`[BOT] River stuck - all bets matched (currentBet=${currentBet}, nonFolded=${nonFoldedCount}). Attempting resolve_showdown...`);
            try {
              const hostProgram = getProgram(idl, programId, buildProvider(connection, hostKeypair));
              await (hostProgram.methods as any)
                .resolveShowdown()
                .accounts({
                  game: gamePda,
                  host: hostKeypair.publicKey,
                })
                .remainingAccounts(allPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
                .signers([hostKeypair])
                .rpc();
              console.log("[BOT] resolve_showdown sent (river stuck fix)");
              continue;
            } catch (showdownErr) {
              const errMsg = String(showdownErr);
              if (!errMsg.includes("NotShowdownTime") && !errMsg.includes("InvalidGameState")) {
                console.error("[BOT] resolve_showdown failed (river stuck)", showdownErr);
              }
            }
          }
        }

        if (lastTurns.get(cacheKey) === turnKey) {
          continue;
        }
        
        // Only mark turn as processed AFTER successful bet
        const betSuccess = await placeBotBet(
          program,
          bot.provider,
          gamePda,
          derivePlayerStatePda(programId, gamePda, bot.keypair.publicKey),
          remainingPlayerStates
        );
        
        if (betSuccess) {
          lastTurns.set(cacheKey, turnKey);
        }
        
        // Wait after each bot action to avoid BorrowMutError and reduce RPC rate limits
        await sleep(5000);
        if (stopRequested()) return;
        // Additional per-bot throttle to avoid rate limits
        await sleep(1500);
      }
      await sleep(8000);
    } while (!once);
    } finally {
      if (activeTargetKey === targetKey) {
        activeTargetKey = null;
      }
    }
    console.log("[BOT] one-shot cycle complete");
  };

  let desiredTarget: { host: PublicKey; gameId: number } | null = null;
  let activeTargetKey: string | null = null;
  const triggerWindowMs = Number(process.env.BOT_TRIGGER_WINDOW_MS ?? 10_000);
  const triggerMax = Number(process.env.BOT_TRIGGER_MAX ?? 3);
  const lastTriggerByIp = new Map<string, { windowStart: number; count: number }>();
  const lastTriggerByGame = new Map<string, number>();
  if (hostPublicKey && gameId) {
    desiredTarget = { host: new PublicKey(hostPublicKey), gameId };
  }

  let running = false;
  const runLoop = async () => {
    if (running) return;
    running = true;
    try {
      while (desiredTarget) {
        const current = desiredTarget;
        const currentKey = `${current.host.toBase58()}:${current.gameId}`;
        await runForTarget(current.host, current.gameId, () => {
          if (!desiredTarget) return true;
          return `${desiredTarget.host.toBase58()}:${desiredTarget.gameId}` !== currentKey;
        });
        if (desiredTarget && `${desiredTarget.host.toBase58()}:${desiredTarget.gameId}` === currentKey && once) {
          desiredTarget = null;
        }
      }
    } finally {
      running = false;
    }
  };

  if (requireTrigger || process.env.BOT_WORKER_PORT || process.env.BOT_WORKER_SECRET) {
    createServer((req, res) => {
      // CORS headers for browser requests
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");

      // Handle preflight OPTIONS request
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method !== "POST") {
        res.writeHead(405, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        try {
          const payload = JSON.parse(body || "{}");
          if (workerSecret && payload.secret !== workerSecret) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Unauthorized" }));
            return;
          }
          const forwardedFor = req.headers["x-forwarded-for"];
          const forwardedString = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
          const forwardedIp = forwardedString?.split(",")[0]?.trim();
          const ip = forwardedIp || (req.headers["x-real-ip"] as string | undefined) || req.socket.remoteAddress || "unknown";
          const now = Date.now();
          const ipWindow = lastTriggerByIp.get(ip) ?? { windowStart: now, count: 0 };
          const inWindow = now - ipWindow.windowStart <= triggerWindowMs;
          const nextWindow = inWindow ? ipWindow.windowStart : now;
          const nextCount = (inWindow ? ipWindow.count : 0) + 1;
          lastTriggerByIp.set(ip, { windowStart: nextWindow, count: nextCount });
          if (nextCount > triggerMax) {
            res.writeHead(429, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Too many requests" }));
            return;
          }
          const host = payload.host as string | undefined;
          const newGameId = Number(payload.gameId);
          if (!host || !newGameId) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "host and gameId are required" }));
            return;
          }
          const targetKey = `${host}:${newGameId}`;
          const lastGameTriggerAt = lastTriggerByGame.get(targetKey) ?? 0;
          if (Date.now() - lastGameTriggerAt < 5000) {
            res.writeHead(429, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Duplicate trigger" }));
            return;
          }
          lastTriggerByGame.set(targetKey, Date.now());
          if (activeTargetKey && activeTargetKey !== targetKey) {
            res.writeHead(409, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Worker busy" }));
            return;
          }
          desiredTarget = { host: new PublicKey(host), gameId: newGameId };
          void runLoop();
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          console.log("[BOT] trigger received", host, newGameId);
        } catch (error) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid JSON" }));
        }
      });
    }).listen(workerPort, () => {
      console.log(`[BOT] HTTP trigger listening on :${workerPort}`);
    });
  }

  if (desiredTarget && !requireTrigger) {
    await runLoop();
  }
};

main().catch((error) => {
  console.error("Bot worker error:", error);
  process.exit(1);
});
