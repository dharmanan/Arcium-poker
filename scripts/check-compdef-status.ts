import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { getCompDefAccOffset, getCompDefAccAddress } from "@arcium-hq/client";

const PROGRAM_ID = new PublicKey("3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");
const OLD_PROGRAM_ID = new PublicKey("FWDcJPGqsYyAcU9ic2CX8ndwhYoys24bVUeHTNNNHaYA");
const RPC = "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");

const loadArciumIdl = () => {
  const local = path.resolve(__dirname, "../node_modules/@arcium-hq/client/dist/idl/arcium.json");
  if (fs.existsSync(local)) {
    return JSON.parse(fs.readFileSync(local, "utf8"));
  }
  const registry = path.resolve(process.env.HOME || "", ".cargo/registry/src/index.crates.io-1949cf8c6b5b557f/arcium-client-0.6.3/idls/arcium.json");
  if (fs.existsSync(registry)) {
    return JSON.parse(fs.readFileSync(registry, "utf8"));
  }
  throw new Error("Arcium IDL not found");
};

const arciumIdl = loadArciumIdl();
const arciumCoder = new BorshAccountsCoder(arciumIdl as any);

async function checkCompDefStatus(programId: PublicKey, label: string) {
  const circuits = ["shuffle_and_deal_cards_v3", "prove_entry_fee", "evaluate_hand_v2"];
  
  console.log("\n========================================");
  console.log(label);
  console.log("========================================");
  
  for (const name of circuits) {
    const compDefOffsetBytes = getCompDefAccOffset(name);
    const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);
    const compDefAcc = getCompDefAccAddress(programId, compDefOffset);
    
    const accInfo = await conn.getAccountInfo(compDefAcc);
    if (accInfo) {
      let completionStatus = "unknown";
      try {
        const decoded: any = arciumCoder.decode("ComputationDefinitionAccount", accInfo.data);
        const circuitSource = decoded?.circuit_source ?? decoded?.circuitSource;
        if (circuitSource?.OnChain || circuitSource?.onChain || circuitSource?.on_chain) {
          const onChain = circuitSource.OnChain ?? circuitSource.onChain ?? circuitSource.on_chain;
          const onChainPayload = onChain?.[0] ?? onChain?.['0'] ?? onChain;
          completionStatus = onChainPayload?.is_completed ? "completed" : "incomplete";
        } else if (circuitSource?.Local || circuitSource?.local) {
          completionStatus = "local";
        } else if (circuitSource?.OffChain || circuitSource?.offChain || circuitSource?.off_chain) {
          completionStatus = "offchain";
        }
      } catch (error) {
        completionStatus = `decode_failed: ${error instanceof Error ? error.message : String(error)}`;
      }

      // Parse CompDef account data
      // First 8 bytes is discriminator
      // Then there's offset, owner, is_finalized (bool at byte 8 after discriminator), etc.
      console.log(`\n${name}:`);
      console.log(`  Account: ${compDefAcc.toBase58()}`);
      console.log(`  Size: ${accInfo.data.length} bytes`);
      console.log(`  Circuit source status: ${completionStatus}`);
      try {
        const decoded: any = arciumCoder.decode("ComputationDefinitionAccount", accInfo.data);
        console.log("  Circuit source raw:", decoded?.circuit_source ?? decoded?.circuitSource);
      } catch {}
      
      // Dump first 50 bytes as hex to analyze
      const first50 = accInfo.data.slice(0, Math.min(50, accInfo.data.length));
      console.log(`  Raw hex (first 50): ${first50.toString('hex')}`);
      
      // Try to find is_finalized flag (usually a bool)
      // Let's check specific positions
      for (let i = 8; i < Math.min(25, accInfo.data.length); i++) {
        if (accInfo.data[i] === 1 || accInfo.data[i] === 0) {
          console.log(`  Byte ${i}: ${accInfo.data[i]}`);
        }
      }
    } else {
      console.log(`\n${name}: NOT FOUND`);
    }
  }
}

async function main() {
  await checkCompDefStatus(PROGRAM_ID, "NEW PROGRAM (3JPR)");
  await checkCompDefStatus(OLD_PROGRAM_ID, "OLD PROGRAM (FWDc)");
}

main().catch(console.error);
