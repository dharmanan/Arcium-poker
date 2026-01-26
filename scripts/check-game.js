const { Connection, PublicKey } = require('@solana/web3.js');
const { Program, AnchorProvider, Wallet } = require('@coral-xyz/anchor');
const BN = require('bn.js');
const fs = require('fs');
const path = require('path');

async function main() {
  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');
  const programId = new PublicKey('3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa');
  const host = new PublicKey('Ddyxa8vYswJ8EXRo5QascktEmnsN6KMExYzG6oBbveQu');
  const gameId = 1769429993;
  
  const u64ToBuffer = (v) => new BN(v).toArrayLike(Buffer, 'le', 8);
  
  const [gamePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('game'), host.toBuffer(), u64ToBuffer(gameId)], 
    programId
  );
  
  console.log('Game PDA:', gamePda.toBase58());
  console.log('Program ID:', programId.toBase58());
  
  // Load IDL
  const idlPath = path.resolve(__dirname, '../target/idl/crypto_bluff.json');
  if (!fs.existsSync(idlPath)) {
    console.log('IDL not found at', idlPath);
    return;
  }
  const idl = JSON.parse(fs.readFileSync(idlPath, 'utf8'));
  
  // Create dummy provider
  const { Keypair } = require('@solana/web3.js');
  const wallet = new Wallet(Keypair.generate());
  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const idlWithAddress = { ...idl, address: programId.toBase58() };
  const program = new Program(idlWithAddress, provider);
  
  try {
    const gameAccount = await program.account.game.fetch(gamePda);
    const statusKey = Object.keys(gameAccount.status)[0];
    console.log('\\n=== Game State ===');
    console.log('Game ID:', gameAccount.gameId?.toString());
    console.log('Status:', statusKey);
    console.log('Players:', gameAccount.players?.length);
    console.log('Pot:', gameAccount.pot?.toString());
    console.log('Current Bet:', gameAccount.currentBet?.toString());
    console.log('Current Player Index:', gameAccount.currentPlayerIndex);
    console.log('Dealer Index:', gameAccount.dealerIndex);
    console.log('Community Cards Length:', gameAccount.communityCards?.length);
    console.log('Deck State Length:', gameAccount.deckState?.length);
    
    // Check player states
    console.log('\\n=== Player States ===');
    for (const playerKey of gameAccount.players) {
      const [playerStatePda] = PublicKey.findProgramAddressSync(
        [Buffer.from('player_state_v2'), gamePda.toBuffer(), playerKey.toBuffer()],
        programId
      );
      try {
        const playerState = await program.account.playerState.fetch(playerStatePda);
        console.log(`${playerKey.toBase58().slice(0,8)}: chips=${playerState.chips?.toString()}, bet=${playerState.currentBet?.toString()}, folded=${playerState.hasFolded}, hand=${playerState.hand?.length}`);
      } catch (e) {
        console.log(`${playerKey.toBase58().slice(0,8)}: error - ${e.message?.slice(0,50)}`);
      }
    }
  } catch (error) {
    console.error('Error fetching game:', error.message);
  }
}

main().catch(console.error);
