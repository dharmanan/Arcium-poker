import { Connection, PublicKey } from "@solana/web3.js";
import { getArciumProgramId, getCompDefAccOffset, getCompDefAccAddress, getArciumAccountBaseSeed } from "@arcium-hq/client";

const PROGRAM_ID = new PublicKey("3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa");
const OLD_PROGRAM_ID = new PublicKey("FWDcJPGqsYyAcU9ic2CX8ndwhYoys24bVUeHTNNNHaYA");
const RPC = "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");

const RAW_CIRCUIT_ACC_SEED = getArciumAccountBaseSeed('ComputationDefinitionRaw');

const getRawCircuitAccAddress = (compDefAcc: PublicKey, rawCircuitIndex: number) => {
  return PublicKey.findProgramAddressSync(
    [RAW_CIRCUIT_ACC_SEED, compDefAcc.toBuffer(), Buffer.from([rawCircuitIndex])],
    getArciumProgramId()
  )[0];
};

async function checkRawCircuits(programId: PublicKey, label: string) {
  const circuits = ["shuffle_and_deal_cards_v3", "prove_entry_fee", "evaluate_hand_v2"];
  
  console.log("\n========================================");
  console.log(label);
  console.log("Program:", programId.toBase58());
  console.log("========================================");
  
  for (const name of circuits) {
    const compDefOffsetBytes = getCompDefAccOffset(name);
    const compDefOffset = Buffer.from(compDefOffsetBytes).readUInt32LE(0);
    const compDefAcc = getCompDefAccAddress(programId, compDefOffset);
    
    console.log("\n--- " + name + " ---");
    console.log("CompDef account:", compDefAcc.toBase58());
    
    // Check raw circuit accounts (there could be multiple for large circuits)
    let totalRawBytes = 0;
    for (let i = 0; i < 3; i++) {
      const rawAcc = getRawCircuitAccAddress(compDefAcc, i);
      const accInfo = await conn.getAccountInfo(rawAcc);
      if (accInfo) {
        console.log(`  Raw circuit ${i}: ${accInfo.data.length} bytes at ${rawAcc.toBase58()}`);
        totalRawBytes += accInfo.data.length;
      } else {
        console.log(`  Raw circuit ${i}: NOT FOUND`);
      }
    }
    console.log(`  TOTAL RAW BYTES: ${totalRawBytes}`);
  }
}

async function main() {
  await checkRawCircuits(PROGRAM_ID, "NEW PROGRAM (3JPR)");
  await checkRawCircuits(OLD_PROGRAM_ID, "OLD PROGRAM (FWDc)");
}

main().catch(console.error);
