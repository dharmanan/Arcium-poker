import { Connection, PublicKey } from "@solana/web3.js";
import { getCompDefAccOffset, getCompDefAccAddress } from "@arcium-hq/client";

const PROGRAM_ID = new PublicKey("3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");
const OLD_PROGRAM_ID = new PublicKey("FWDcJPGqsYyAcU9ic2CX8ndwhYoys24bVUeHTNNNHaYA");
const RPC = "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");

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
      // Parse CompDef account data
      // First 8 bytes is discriminator
      // Then there's offset, owner, is_finalized (bool at byte 8 after discriminator), etc.
      console.log(`\n${name}:`);
      console.log(`  Account: ${compDefAcc.toBase58()}`);
      console.log(`  Size: ${accInfo.data.length} bytes`);
      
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
