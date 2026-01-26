import { Connection, PublicKey } from "@solana/web3.js";
import { getCompDefAccOffset, getCompDefAccAddress, getArciumAccountBaseSeed, getArciumProgramId } from "@arcium-hq/client";

const PROGRAM_ID = new PublicKey("3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");
const RPC = "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");

const circuits = [
  "shuffle_and_deal_cards",
  "shuffle_and_deal_cards_v3",
  "prove_entry_fee",
  "evaluate_hand_v2",
];

async function main() {
  console.log("Checking which CompDef accounts exist on-chain:\n");
  
  for (const name of circuits) {
    const offsetBytes = getCompDefAccOffset(name);
    const offset = Buffer.from(offsetBytes).readUInt32LE(0);
    const compDefAcc = getCompDefAccAddress(PROGRAM_ID, offset);
    
    const accInfo = await conn.getAccountInfo(compDefAcc);
    const exists = accInfo !== null;
    const size = exists ? accInfo.data.length : 0;
    
    console.log(`${name}:`);
    console.log(`  Offset: ${offset}`);
    console.log(`  Address: ${compDefAcc.toBase58()}`);
    console.log(`  EXISTS: ${exists ? "YES" : "NO"} (${size} bytes)`);
    console.log();
  }
}

main().catch(console.error);
