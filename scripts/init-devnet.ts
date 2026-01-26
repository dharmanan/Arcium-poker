import { AnchorProvider, Program, Wallet, setProvider } from "@coral-xyz/anchor";
import type { Idl } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  getClusterAccAddress,
  getMXEAccAddress,
  getMempoolAccAddress,
  getExecutingPoolAccAddress,
  getCompDefAccAddress,
  getCompDefAccOffset,
} from "@arcium-hq/client";
import * as fs from "fs";
import * as path from "path";

// Program ID from the deployed contract (devnet)
const PROGRAM_ID = new PublicKey("3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");

// Devnet cluster offset (v0.6.3 - recommended)
const CLUSTER_OFFSET = 456;

// Circuit names matching the encrypted-ixs folder
const CIRCUITS = [
  "shuffle_and_deal_cards_v3",
  "evaluate_hand_v2",
  "prove_entry_fee",
];

async function main() {
  console.log("Initializing computation definitions on devnet...\n");
  
  // Load wallet
  const keypairPath = path.resolve(__dirname, "../.keys/devnet.json");
  const keypairData = JSON.parse(fs.readFileSync(keypairPath, "utf-8"));
  const owner = Keypair.fromSecretKey(Uint8Array.from(keypairData));
  
  console.log("Owner:", owner.publicKey.toBase58());
  console.log("Program ID:", PROGRAM_ID.toBase58());
  console.log("Cluster Offset:", CLUSTER_OFFSET);
  
  // Connect to devnet
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  const wallet = new Wallet(owner);
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });
  setProvider(provider);
  
  // Load IDL
  const idlPath = path.resolve(__dirname, "../target/idl/crypto_bluff.json");
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf-8")) as Idl;
  
  // Create program interface
  const program = new Program(idl, provider);
  
  // Get cluster addresses
  const clusterAccount = getClusterAccAddress(CLUSTER_OFFSET);
  const mxeAccount = getMXEAccAddress(PROGRAM_ID);
  const mempoolAccount = getMempoolAccAddress(CLUSTER_OFFSET);
  const executingPool = getExecutingPoolAccAddress(CLUSTER_OFFSET);
  
  console.log("\nAddresses:");
  console.log("  Cluster Account:", clusterAccount.toBase58());
  console.log("  MXE Account:", mxeAccount.toBase58());
  console.log("  Mempool Account:", mempoolAccount.toBase58());
  console.log("  Executing Pool:", executingPool.toBase58());
  
  // Check balance
  const balance = await connection.getBalance(owner.publicKey);
  console.log(`\nWallet balance: ${balance / 1e9} SOL`);
  
  if (balance < 0.1 * 1e9) {
    console.error("Insufficient balance! Need at least 0.1 SOL");
    process.exit(1);
  }
  
  // Initialize each computation definition
  for (const circuitName of CIRCUITS) {
    console.log(`\nInitializing computation definition: ${circuitName}`);
    
    try {
      // Read circuit hash from build folder
      const hashPath = path.resolve(__dirname, `../build/${circuitName}.hash`);
      if (!fs.existsSync(hashPath)) {
        console.log(`  Warning: Hash file not found at ${hashPath}, skipping...`);
        continue;
      }
      
      const circuitHash = fs.readFileSync(hashPath, "utf-8").trim();
      console.log(`  Circuit hash: ${circuitHash}`);
      
      // Get computation definition address
      const compDefOffsetBytes = getCompDefAccOffset(circuitName);
      const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);
      const compDefAccount = getCompDefAccAddress(PROGRAM_ID, compDefOffset);
      console.log(`  CompDef Address: ${compDefAccount.toBase58()}`);
      
      // Check if already initialized
      const compDefInfo = await connection.getAccountInfo(compDefAccount);
      if (compDefInfo !== null) {
        console.log(`  ✓ Already initialized`);
        continue;
      }
      
      // Build init instruction based on circuit name
      let initMethodName = `init${circuitName.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('')}CompDef`;
      
      // Try to call the init method
      if (typeof (program.methods as any)[initMethodName] !== "function") {
        console.log(`  ✗ Missing method ${initMethodName} in IDL, skipping...`);
        continue;
      }

      console.log(`  Calling ${initMethodName}...`);
      
      // Use the generated init instruction
      const tx = await program.methods
        [initMethodName]()
        .accounts({
          payer: owner.publicKey,
          mxeAccount: mxeAccount,
          compDefAccount: compDefAccount,
        })
        .signers([owner])
        .rpc();
      
      console.log(`  ✓ Success! Tx: ${tx}`);
      
    } catch (error: any) {
      console.log(`  ✗ Error: ${error.message}`);
      if (error.logs) {
        console.log("  Logs:", error.logs.slice(-5));
      }
    }
  }
  
  console.log("\n✓ Initialization complete!");
  console.log("\nNext steps:");
  console.log("1. Update frontend/services/solanaGameService.ts with:");
  console.log(`   - PROGRAM_ID: ${PROGRAM_ID.toBase58()}`);
  console.log(`   - CLUSTER_OFFSET: ${CLUSTER_OFFSET}`);
  console.log("2. Update tests to use devnet configuration");
}

main().catch(console.error);
