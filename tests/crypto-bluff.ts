import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { CryptoBluff } from "../target/types/crypto_bluff";

// Devnet Configuration
const PROGRAM_ID = new PublicKey("FWDcJPGqsYyAcU9ic2CX8ndwhYoys24bVUeHTNNNHaYA");
const CLUSTER_OFFSET = 456; // v0.6.3 recommended

describe("crypto_bluff", () => {
  anchor.setProvider(anchor.AnchorProvider.env());
  const program = anchor.workspace.CryptoBluff as Program<CryptoBluff>;
  const provider = anchor.getProvider() as anchor.AnchorProvider;

  console.log("Program ID:", program.programId.toBase58());
  console.log("Cluster Offset:", CLUSTER_OFFSET);

  it("initializes", async () => {
    // TODO: Add end-to-end game flow tests based on the implementation plan.
    // For devnet testing, use CLUSTER_OFFSET for Arcium account derivations:
    // - getClusterAccAddress(CLUSTER_OFFSET)
    // - getMempoolAccAddress(CLUSTER_OFFSET)
    // - getExecutingPoolAccAddress(CLUSTER_OFFSET)
  });
});
