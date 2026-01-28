import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { Token, TOKEN_PROGRAM_ID, MintLayout } from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

const BOT_WALLETS = [
  { name: "BOT_1", pubkey: "EVjShkbZ1uhwKtnc5n16hsYX6iSZ6wxyv2dg47UskKyZ", secret: [148,158,37,24,43,234,120,174,40,193,210,76,118,115,173,0,74,42,42,40,206,20,16,62,132,48,252,18,81,17,51,165,200,132,46,237,232,252,39,95,180,66,179,3,118,187,137,93,193,188,207,151,222,218,162,116,81,199,3,208,87,239,211,16] },
  { name: "BOT_2", pubkey: "Dy9LW9fRVqdcgbhHUvvAD9mYPpWrSD8xTvUrheURfMvW", secret: [3,84,197,121,145,194,234,106,177,113,213,203,21,187,112,140,104,96,15,15,199,165,191,39,2,31,231,155,32,95,63,70,192,174,49,186,158,71,20,97,211,0,64,1,52,218,146,65,88,231,17,39,227,71,135,71,205,248,236,183,87,84,68,127] },
  { name: "BOT_3", pubkey: "4jKZRf2M9EcRY9C1Narnq1mhy8wHkUh5VDgEynXrCE8H", secret: [142,144,3,44,38,162,162,218,64,4,21,31,114,188,100,19,78,42,60,244,83,77,254,196,62,233,163,6,85,213,167,249,55,106,112,134,68,155,161,245,245,68,205,129,110,111,216,62,216,84,12,41,107,40,154,12,123,186,21,71,20,123,45,66] },
];

const MIN_SOL = 0.5;
const MIN_CHIPS = 30000;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  
  // Load host keypair for minting
  const hostSecretKey = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../.keys/devnet.json"), "utf8"));
  const hostKeypair = Keypair.fromSecretKey(Uint8Array.from(hostSecretKey));
  console.log("Host wallet:", hostKeypair.publicKey.toBase58());
  
  // Check if host has enough SOL
  const hostBalance = await connection.getBalance(hostKeypair.publicKey);
  console.log(`Host SOL balance: ${hostBalance / LAMPORTS_PER_SOL}`);
  
  if (hostBalance < 0.1 * LAMPORTS_PER_SOL) {
    console.log("Requesting airdrop for host...");
    try {
      const sig = await connection.requestAirdrop(hostKeypair.publicKey, 2 * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig);
      console.log("Host airdrop done");
    } catch (e: any) {
      console.log("Host airdrop failed (rate limited?):", e.message);
    }
    await sleep(1000);
  }
  
  // Create chip mint
  console.log("Creating chip mint...");
  const token = await Token.createMint(
    connection,
    hostKeypair,
    hostKeypair.publicKey,
    hostKeypair.publicKey,
    0,
    TOKEN_PROGRAM_ID
  );
  const chipMint = token.publicKey;
  console.log("Chip mint created:", chipMint.toBase58());
  
  // Process each bot
  for (const bot of BOT_WALLETS) {
    console.log(`\n=== Processing ${bot.name} ===`);
    const botPubkey = new PublicKey(bot.pubkey);
    
    // Check SOL balance
    const solBalance = await connection.getBalance(botPubkey);
    console.log(`${bot.name} SOL: ${solBalance / LAMPORTS_PER_SOL}`);
    
    if (solBalance < MIN_SOL * LAMPORTS_PER_SOL) {
      console.log(`Requesting airdrop for ${bot.name}...`);
      try {
        const sig = await connection.requestAirdrop(botPubkey, 2 * LAMPORTS_PER_SOL);
        await connection.confirmTransaction(sig);
        console.log(`${bot.name} airdrop done`);
      } catch (e: any) {
        console.log(`${bot.name} airdrop failed:`, e.message);
      }
      await sleep(2000); // Rate limit protection
    }
    
    // Get or create ATA for bot
    const botAta = await token.getOrCreateAssociatedAccountInfo(botPubkey);
    console.log(`${bot.name} chip ATA: ${botAta.address.toBase58()}`);
    
    // Check chip balance
    const chipBalance = Number(botAta.amount);
    console.log(`${bot.name} chips: ${chipBalance}`);
    
    if (chipBalance < MIN_CHIPS) {
      const toMint = MIN_CHIPS - chipBalance;
      console.log(`Minting ${toMint} chips for ${bot.name}...`);
      await token.mintTo(botAta.address, hostKeypair.publicKey, [hostKeypair], toMint);
      console.log(`${bot.name} now has ${MIN_CHIPS} chips`);
    }
    
    await sleep(500);
  }
  
  // Also mint chips for host
  console.log("\n=== Processing HOST ===");
  const hostAta = await token.getOrCreateAssociatedAccountInfo(hostKeypair.publicKey);
  const hostChips = Number(hostAta.amount);
  console.log(`Host chips: ${hostChips}`);
  if (hostChips < MIN_CHIPS) {
    const toMint = MIN_CHIPS - hostChips;
    console.log(`Minting ${toMint} chips for host...`);
    await token.mintTo(hostAta.address, hostKeypair.publicKey, [hostKeypair], toMint);
  }
  
  console.log("\n========================================");
  console.log("=== SETUP COMPLETE ===");
  console.log("========================================");
  console.log("Chip Mint:", chipMint.toBase58());
  console.log("\nBot balances:");
  for (const bot of BOT_WALLETS) {
    const ata = await token.getOrCreateAssociatedAccountInfo(new PublicKey(bot.pubkey));
    console.log(`  ${bot.name}: ${Number(ata.amount)} chips`);
  }
  console.log(`  HOST: ${Number((await token.getOrCreateAssociatedAccountInfo(hostKeypair.publicKey)).amount)} chips`);
}

main().catch(console.error);
