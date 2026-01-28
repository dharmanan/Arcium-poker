import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  uploadCircuit,
  getArciumAccountBaseSeed,
  getArciumProgram,
  getArciumProgramId,
  getCompDefAccAddress,
  getCompDefAccOffset,
  buildFinalizeCompDefTx,
} from "@arcium-hq/client";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Program ID from the deployed contract
const PROGRAM_ID = new PublicKey("3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");

// Use Helius RPC for better rate limits (free tier)
// Get your API key from https://dev.helius.xyz/
const RPC_URL = process.env.HELIUS_RPC_URL || "https://api.devnet.solana.com";

// Circuit names to upload - start with smallest
const DEFAULT_CIRCUITS = [
  "prove_entry_fee",  // 83 KB - smallest
  "evaluate_hand_v2",    // 83 KB
  "shuffle_and_deal_cards_v3", // 6.3 MB - largest, do last
];

const CIRCUITS = (process.env.CIRCUITS
  ? process.env.CIRCUITS.split(',').map((name) => name.trim()).filter(Boolean)
  : DEFAULT_CIRCUITS);

const UPLOAD_CHUNK_SIZE = Number(process.env.UPLOAD_CHUNK_SIZE ?? 10);
const MAX_REALLOC_PER_IX = 10240;
const MAX_EMBIGGEN_IX_PER_TX = 18;
const MAX_UPLOAD_PER_TX_BYTES = 814;
const MAX_ACCOUNT_SIZE = 10485760;
const RAW_CIRCUIT_ACC_SEED = getArciumAccountBaseSeed('ComputationDefinitionRaw');

const optionalLog = (enabled: boolean, message: string) => {
  if (enabled) {
    console.log(`  ${message}`);
  }
};

const getRawCircuitAccAddress = (compDefAcc: PublicKey, rawCircuitIndex: number) => {
  return PublicKey.findProgramAddressSync(
    [RAW_CIRCUIT_ACC_SEED, compDefAcc.toBuffer(), Buffer.from([rawCircuitIndex])],
    getArciumProgramId()
  )[0];
};

const buildResizeTx = async (
  program: ReturnType<typeof getArciumProgram>,
  signer: PublicKey,
  compDefOffset: number,
  mxeProgramId: PublicKey,
  rawCircuitIndex: number,
  currentSize: number,
  requiredSize: number
) => {
  const ix = await program.methods
    .embiggenRawCircuitAcc(compDefOffset, mxeProgramId, rawCircuitIndex)
    .accounts({ signer })
    .instruction();

  const resizeSize = Math.min(requiredSize - currentSize, MAX_EMBIGGEN_IX_PER_TX * MAX_REALLOC_PER_IX);
  const ixCount = Math.ceil(resizeSize / MAX_REALLOC_PER_IX);
  const tx = new Transaction();
  for (let i = 0; i < ixCount; i++) {
    tx.add(ix);
  }
  return { tx, ixCount };
};

const buildUploadCircuitTx = async (
  program: ReturnType<typeof getArciumProgram>,
  signer: PublicKey,
  compDefOffset: number,
  mxeProgramId: PublicKey,
  rawCircuitIndex: number,
  bytes: Uint8Array,
  circuitOffset: number
) => {
  let bytesInner = bytes;
  if (bytesInner.length < MAX_UPLOAD_PER_TX_BYTES) {
    const paddedBytes = Buffer.allocUnsafe(MAX_UPLOAD_PER_TX_BYTES);
    paddedBytes.set(bytesInner);
    bytesInner = paddedBytes;
  }

  return program.methods
    .uploadCircuit(compDefOffset, mxeProgramId, rawCircuitIndex, Array.from(bytesInner), circuitOffset)
    .accounts({ signer })
    .transaction();
};

const uploadCircuitResumable = async (params: {
  provider: AnchorProvider;
  circuitName: string;
  mxeProgramId: PublicKey;
  rawCircuit: Uint8Array;
  logging?: boolean;
  chunkSize?: number;
}) => {
  const { provider, circuitName, mxeProgramId, rawCircuit, logging = true, chunkSize = 10 } = params;
  const program = getArciumProgram(provider);
  const compDefOffsetBytes = getCompDefAccOffset(circuitName);
  const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);
  const compDefAcc = getCompDefAccAddress(mxeProgramId, compDefOffset);

  const numAccs = Math.ceil(rawCircuit.length / (MAX_ACCOUNT_SIZE - 9));
  const sigs: string[] = [];

  for (let i = 0; i < numAccs; i++) {
    const rawCircuitPart = rawCircuit.subarray(i * (MAX_ACCOUNT_SIZE - 9), (i + 1) * (MAX_ACCOUNT_SIZE - 9));
    const rawCircuitAcc = getRawCircuitAccAddress(compDefAcc, i);
    const existingAcc = await provider.connection.getAccountInfo(rawCircuitAcc);

    if (!existingAcc) {
      const initSig = await program.methods
        .initRawCircuitAcc(compDefOffset, mxeProgramId, i)
        .accounts({ signer: provider.publicKey })
        .rpc();
      optionalLog(logging, `Initiated raw circuit acc with raw circuit index ${i}`);
      sigs.push(initSig);
    } else {
      optionalLog(logging, `Raw circuit acc ${i} already exists, resuming upload`);
    }

    const accInfo = await provider.connection.getAccountInfo(rawCircuitAcc);
    const currentSize = Math.max(0, (accInfo?.data.length ?? 0) - 9);

    if (rawCircuitPart.length > currentSize) {
      let workingSize = currentSize;
      while (workingSize < rawCircuitPart.length) {
        const { tx, ixCount } = await buildResizeTx(
          program,
          provider.publicKey,
          compDefOffset,
          mxeProgramId,
          i,
          workingSize,
          rawCircuitPart.length
        );
        sigs.push(await provider.sendAndConfirm(tx, [], { commitment: 'confirmed' }));
        workingSize = Math.min(rawCircuitPart.length, workingSize + ixCount * MAX_REALLOC_PER_IX);
        optionalLog(logging, `Resized raw circuit acc ${i} to ~${workingSize} bytes`);
      }
    }

    const remainingTxCount = Math.ceil(rawCircuitPart.length / MAX_UPLOAD_PER_TX_BYTES);
    optionalLog(logging, `Sending ${remainingTxCount} upload txs for raw circuit ${i}`);
    const blockInfo = await provider.connection.getLatestBlockhash();

    for (let offsetIdx = 0; offsetIdx < remainingTxCount; offsetIdx += chunkSize) {
      const currentChunkSize = Math.min(chunkSize, remainingTxCount - offsetIdx);
      const chunkPromises: Promise<string>[] = [];
      for (let j = 0; j < currentChunkSize; j++) {
        const offset = MAX_UPLOAD_PER_TX_BYTES * (offsetIdx + j);
        const bytes = rawCircuitPart.subarray(offset, offset + MAX_UPLOAD_PER_TX_BYTES);
        const tx = await buildUploadCircuitTx(
          program,
          provider.publicKey,
          compDefOffset,
          mxeProgramId,
          i,
          bytes,
          offset
        );
        chunkPromises.push(provider.sendAndConfirm(tx, [], { commitment: 'confirmed' }));
      }
      sigs.push(...(await Promise.all(chunkPromises)));
      optionalLog(logging, `Done sending chunk ${offsetIdx / chunkSize + 1} of ${Math.ceil(remainingTxCount / chunkSize)}`);
    }
  }

  const finalizeTx = await buildFinalizeCompDefTx(provider, compDefOffset, mxeProgramId);
  sigs.push(await provider.sendAndConfirm(finalizeTx, [], { commitment: 'confirmed' }));
  return sigs;
};

async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  console.log("Uploading circuits to devnet...\n");
  console.log("RPC URL:", RPC_URL);
  
  // Load wallet
  const keypairPath = path.resolve(__dirname, "../.keys/devnet.json");
  const keypairData = JSON.parse(fs.readFileSync(keypairPath, "utf-8"));
  const owner = Keypair.fromSecretKey(Uint8Array.from(keypairData));
  
  console.log("Owner:", owner.publicKey.toBase58());
  console.log("Program ID:", PROGRAM_ID.toBase58());
  
  // Connect to devnet with custom RPC
  const connection = new Connection(RPC_URL, {
    commitment: "confirmed",
    confirmTransactionInitialTimeout: 120000, // 2 minutes
  });
  const wallet = new Wallet(owner);
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    skipPreflight: false,
    preflightCommitment: "confirmed",
  });
  
  // Check balance
  const balance = await connection.getBalance(owner.publicKey);
  console.log(`Wallet balance: ${balance / 1e9} SOL`);
  
  if (balance < 1 * 1e9) {
    console.error("⚠️ Low balance! Circuit upload may require 1+ SOL for large circuits.");
  }
  
  for (const circuitName of CIRCUITS) {
    console.log(`\n=== Uploading circuit: ${circuitName} ===`);
    
    try {
      // Read circuit file
      const circuitPath = path.resolve(__dirname, `../build/${circuitName}.arcis`);
      if (!fs.existsSync(circuitPath)) {
        console.log(`  ⚠️ Circuit file not found: ${circuitPath}`);
        continue;
      }
      
      const rawCircuit = fs.readFileSync(circuitPath);
      console.log(`  Circuit size: ${(rawCircuit.length / 1024).toFixed(2)} KB`);
      const requiredRent = await connection.getMinimumBalanceForRentExemption(rawCircuit.length + 9);
      console.log(`  Estimated rent-exempt for raw circuit: ${(requiredRent / 1e9).toFixed(2)} SOL`);
      
      // Get computation definition address
      const compDefOffsetBytes = getCompDefAccOffset(circuitName);
      const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);
      const compDefAccount = getCompDefAccAddress(PROGRAM_ID, compDefOffset);
      console.log(`  CompDef Address: ${compDefAccount.toBase58()}`);
      console.log(`  CompDef Offset: ${compDefOffset}`);
      
      // Check if circuit already uploaded
      const compDefInfo = await connection.getAccountInfo(compDefAccount);
      if (compDefInfo) {
        console.log(`  Account exists, data size: ${compDefInfo.data.length} bytes`);
      }
      
      console.log(`  Uploading circuit data (this may take a few minutes)...`);
      
      // Upload circuit with MUCH smaller chunk size to avoid rate limits
      const rawCircuitAcc = getRawCircuitAccAddress(compDefAccount, 0);
      const existingRaw = await connection.getAccountInfo(rawCircuitAcc);

      const signatures = existingRaw
        ? await uploadCircuitResumable({
            provider,
            circuitName,
            mxeProgramId: PROGRAM_ID,
            rawCircuit: new Uint8Array(rawCircuit),
            logging: true,
            chunkSize: UPLOAD_CHUNK_SIZE
          })
        : await uploadCircuit(
            provider,
            circuitName,
            PROGRAM_ID,
            new Uint8Array(rawCircuit),
            true, // logging
            UPLOAD_CHUNK_SIZE
          );
      
      console.log(`  ✓ Upload complete! ${signatures.length} transactions`);
      
      if (!existingRaw) {
        // Wait before finalize
        console.log(`  Waiting 5s before finalize...`);
        await sleep(5000);
        
        // Finalize the computation definition
        console.log(`  Finalizing computation definition...`);
        const finalizeTx = await buildFinalizeCompDefTx(provider, compDefOffset, PROGRAM_ID);
        const finalizeSig = await provider.sendAndConfirm(finalizeTx);
        console.log(`  ✓ Finalized! Tx: ${finalizeSig}`);
      }
      
    } catch (error: any) {
      console.log(`  ✗ Error: ${error?.message ?? 'Unknown error'}`);
      console.log('  Full error:', error);
      if (error?.logs) {
        console.log("  Logs:", error.logs.slice(-20));
      }
      if (error?.stack) {
        console.log("  Stack:", error.stack.split('\n').slice(0, 6).join('\n'));
      }
    }
  }
  
  console.log("\n✓ Circuit upload complete!");
}

main().catch(console.error);
