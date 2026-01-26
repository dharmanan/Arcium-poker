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

const ensurePlayerState = async (program: Program, provider: AnchorProvider, programId: PublicKey, gamePda: PublicKey, bot: Keypair) => {
  const playerStatePda = derivePlayerStatePda(programId, gamePda, bot.publicKey);
  const account = await provider.connection.getAccountInfo(playerStatePda);
  if (!account) {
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
    const account = await (program as any).account.playerState.fetch(playerStatePda);
    if (account.entryPaid ?? account.entry_paid) {
      return true;
    }
    await sleep(3000);
  }
  return false;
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
) => {
  let gameAccount: any;
  try {
    gameAccount = await (program as any).account.game.fetch(gamePda);
  } catch (error) {
    console.error(`[${provider.publicKey.toBase58()}] game fetch failed`, error);
    return;
  }

  const status = normalizeStatus(gameAccount.status);
  if (!["preflop", "flop", "turn", "river"].includes(status)) {
    return;
  }

  const currentPlayerIndex = Number(gameAccount.currentPlayerIndex ?? gameAccount.current_player_index ?? 0);
  const players: PublicKey[] = gameAccount.players ?? [];
  const currentPlayer = players[currentPlayerIndex];
  if (!currentPlayer || currentPlayer.toBase58() !== provider.publicKey.toBase58()) {
    return;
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
  
  // Simple bot strategy based on game state and pot odds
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
      'preflop': 0.15,
      'flop': 0.25,
      'turn': 0.35,
      'river': 0.45,
    };
    const baseAggression = stageAggression[status] ?? 0.2;
    
    // Stack-based decisions
    const stackRatio = chips / (pot + 1);
    
    // Decision logic:
    // 1. If free to check (callAmount = 0), sometimes raise
    if (callAmount === 0) {
      if (luck < baseAggression && chips >= bigBlind * 2) {
        // Bet: 50-100% of pot, min 2x big blind
        const betSize = Math.min(
          Math.max(Math.floor(pot * (0.5 + luck * 0.5)), bigBlind * 2),
          Math.max(bigBlind * 4, Math.floor(chips / 6))
        );
        return { action: 'raise', raiseAmount: betSize };
      }
      return { action: 'call', raiseAmount: 0 }; // Check
    }
    
    // 2. Facing a bet - evaluate
    // Fold if pot odds are bad and we're not feeling lucky
    if (potOdds > 0.4 && luck < 0.3) {
      return { action: 'fold', raiseAmount: 0 };
    }
    
    // 3. Sometimes raise instead of just calling (bluff or value)
    if (luck < baseAggression * 0.7 && chips >= callAmount + bigBlind * 2 && stackRatio > 1) {
      // Raise: 2-3x current bet
      const raiseMultiplier = 2 + Math.random();
      const raiseSize = Math.min(
        Math.floor(Math.max(currentBet, bigBlind) * raiseMultiplier),
        Math.max(bigBlind * 4, Math.floor(chips / 6))
      );
      return { action: 'raise', raiseAmount: raiseSize };
    }
    
    // 4. Default: call
    return { action: 'call', raiseAmount: 0 };
  };
  
  const decision = makeDecision();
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
      return;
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
      return;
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
  } catch (error) {
    const errMsg = String(error);
    if (errMsg.includes('BorrowMutError') || errMsg.includes('already borrowed')) {
      console.log(`[${provider.publicKey.toBase58()}] BorrowMutError - will retry next cycle`);
    } else {
      console.error(`[${provider.publicKey.toBase58()}] bet failed`, error);
    }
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
    const gamePda = deriveGamePda(programId, targetHost, targetGameId);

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
      const playerState = await (program as any).account.playerState.fetch(playerStatePda);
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
          } catch (error) {
            console.error(`[${bot.label}] bypass failed`, error);
          }
        } else {
          console.log(`[${bot.label}] queue prove entry fee`);
          await queueProveEntryFee(program, bot.provider, programId, playerStatePda, clusterOffset);
          await waitForEntryPaid(program, playerStatePda);
        }
      }
      await joinGameIfNeeded(program, bot.provider, gamePda, playerStatePda, buyInLamports, programId, idl);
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
    do {
      if (stopRequested()) return;
      for (const bot of providers) {
        const program = getProgram(idl, programId, bot.provider);
        const gameAccount = await (program as any).account.game.fetch(gamePda);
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
        console.log(`[BOT] ${bot.keypair.publicKey.toBase58().slice(0,8)} status=${status} currentIdx=${currentPlayerIndex} currentPlayer=${currentPlayer?.toBase58()?.slice(0,8) ?? 'none'}`);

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

          // On devnet, MPC callback may not arrive. Use showdown directly.
          try {
            const hostProgram = getProgram(idl, programId, buildProvider(connection, hostKeypair));
            await (hostProgram.methods as any)
              .showdown()
              .accounts({
                game: gamePda,
              })
              .remainingAccounts(allPlayerStates.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
              .signers([hostKeypair])
              .rpc();
            lastShowdownQueuedKey.set(resetKey, showdownKey);
            lastShowdownQueuedAt.set(resetKey, now);
            console.log("[BOT] showdown sent (devnet bypass)");
          } catch (error) {
            const errMsg = String(error);
            if (errMsg.includes("NotShowdownTime") || errMsg.includes("InvalidGameState")) {
              // Game state changed, skip
              continue;
            }
            console.error("[BOT] showdown failed", error);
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
        const turnKey = `${status}:${currentPlayerIndex}:${gameAccount.currentBet?.toString?.() ?? gameAccount.current_bet?.toString?.() ?? "0"}`;
        const cacheKey = bot.keypair.publicKey.toBase58();
        if (lastTurns.get(cacheKey) === turnKey) {
          continue;
        }
        lastTurns.set(cacheKey, turnKey);
        await placeBotBet(
          program,
          bot.provider,
          gamePda,
          derivePlayerStatePda(programId, gamePda, bot.keypair.publicKey),
          remainingPlayerStates
        );
        // Wait after each bot action to avoid BorrowMutError
        await sleep(3000);
        if (stopRequested()) return;
      }
      await sleep(3000);
    } while (!once);
    console.log("[BOT] one-shot cycle complete");
  };

  let desiredTarget: { host: PublicKey; gameId: number } | null = null;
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
          const host = payload.host as string | undefined;
          const newGameId = Number(payload.gameId);
          if (!host || !newGameId) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "host and gameId are required" }));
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
