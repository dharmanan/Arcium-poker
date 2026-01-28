import { AnchorProvider, Program } from "@coral-xyz/anchor";
import BN from "bn.js";
import type { Idl } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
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

const PROGRAM_ID = new PublicKey("3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");
const CLUSTER_OFFSET = 456;
const RPC_URL = "https://api.devnet.solana.com";
const ARCIUM_PROGRAM_ID = new PublicKey("Arcj82pX7HxYKLR92qvgZUAd7vGS1k4hQvAFcPATFdEQ");
const ARCIUM_POOL_ACCOUNT = new PublicKey("G2sRWJvi3xoyh5k2gY49eG9L8YhAEWQPtNb1zb1GXTtC");
const ARCIUM_CLOCK_ACCOUNT = new PublicKey("7EbMUTLo5DjdzbN7s8BXeZwXzEwNQb1hScfRvWg8a6ot");

const getSignPdaAccount = (programId: PublicKey) => {
  return PublicKey.findProgramAddressSync([Buffer.from("ArciumSignerAccount")], programId)[0];
};

const loadIdl = () => {
  const idlPath = path.resolve(__dirname, "../target/idl/crypto_bluff.json");
  return JSON.parse(fs.readFileSync(idlPath, "utf8")) as Idl;
};

const loadWallet = () => {
  const keypairPath = path.resolve(__dirname, "../.keys/devnet.json");
  const keypairData = JSON.parse(fs.readFileSync(keypairPath, "utf8"));
  return Keypair.fromSecretKey(Uint8Array.from(keypairData));
};

const buildProvider = (connection: Connection, keypair: Keypair) => {
  const wallet = {
    publicKey: keypair.publicKey,
    signTransaction: async (tx: any) => {
      tx.partialSign(keypair);
      return tx;
    },
    signAllTransactions: async (txs: any[]) => {
      txs.forEach((tx) => tx.partialSign(keypair));
      return txs;
    },
  } as any;
  return new AnchorProvider(connection, wallet, { commitment: "confirmed" });
};

const main = async () => {
  const connection = new Connection(RPC_URL, { commitment: "confirmed" });
  const wallet = loadWallet();
  const provider = buildProvider(connection, wallet);
  const idl = loadIdl();
  const program = new Program(idl as Idl, provider);

  const games = await (program as any).account.game.all();
  if (!games.length) {
    console.error("No games found on-chain.");
    return;
  }
  const latest = games
    .map((g: any) => ({
      pubkey: g.publicKey as PublicKey,
      account: g.account,
      gameId: Number(g.account.gameId ?? g.account.game_id ?? 0),
    }))
    .sort((a, b) => b.gameId - a.gameId)[0];

  const gamePda = latest.pubkey;
  const gameId = latest.gameId;

  console.log("Queueing shuffle for game:", gamePda.toBase58(), "gameId:", gameId);

  const compDefOffsetBytes = getCompDefAccOffset("shuffle_and_deal_cards_v3");
  const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);

  const computationOffset = new BN(Date.now());
  const signPdaAccount = getSignPdaAccount(PROGRAM_ID);
  const mxeAccount = getMXEAccAddress(PROGRAM_ID);
  const mempoolAccount = getMempoolAccAddress(CLUSTER_OFFSET);
  const executingPool = getExecutingPoolAccAddress(CLUSTER_OFFSET);
  const computationAccount = getComputationAccAddress(CLUSTER_OFFSET, computationOffset);
  const compDefAccount = getCompDefAccAddress(PROGRAM_ID, compDefOffset);
  const clusterAccount = getClusterAccAddress(CLUSTER_OFFSET);

  const shuffleSeedBytes = crypto.getRandomValues(new Uint8Array(16));
  const shuffleSeed = BigInt("0x" + Array.from(shuffleSeedBytes).map((b) => b.toString(16).padStart(2, "0")).join(""));

  const clientPriv = x25519.utils.randomPrivateKey();
  const clientPub = x25519.getPublicKey(clientPriv);
  const clientNonceBytes = crypto.getRandomValues(new Uint8Array(16));
  const clientNonce = BigInt("0x" + Array.from(clientNonceBytes).map((b) => b.toString(16).padStart(2, "0")).join(""));

  const signature = await (program.methods as any)
    .queueShuffleAndDealCardsV3(
      computationOffset,
      new BN(gameId),
      new BN(shuffleSeed.toString()),
      Array.from(clientPub),
      new BN(clientNonce.toString())
    )
    .accounts({
      payer: wallet.publicKey,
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
    .rpc();

  console.log("Queue signature:", signature);
  console.log("Computation account:", computationAccount.toBase58());

  const start = Date.now();
  while (Date.now() - start < 120000) {
    const game = await (program as any).account.game.fetch(gamePda);
    const status = Object.keys(game.status ?? {})[0] ?? String(game.status);
    const community = game.communityCards ?? game.community_cards ?? [];
    console.log("Status:", status, "community len:", community.length);
    if (status === "PreFlop" || status === "Flop" || community.length > 0) {
      console.log("MPC callback observed.");
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
};

main().catch((err) => {
  console.error("MPC test failed:", err);
  process.exit(1);
});
