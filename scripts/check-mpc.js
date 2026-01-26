const { Connection, PublicKey } = require('@solana/web3.js');

async function main() {
  const conn = new Connection('https://api.devnet.solana.com', 'confirmed');
  
  // Check computation accounts in execpool
  const computations = [
    'FeYtMHQXYBpnYTqKTek92GqufLt3mT8sgzQ7eufYG7LE',
    '2sSaLJ9cdMLY7WuQ9SKgyJ2B3NCogPYxgJQC5eRWDNEX',
    'EVxEU8zQqMQpz7fJYXUhKsLNbAykkGMbucNcSencXz8G'
  ];
  
  for (const comp of computations) {
    try {
      const acc = await conn.getAccountInfo(new PublicKey(comp));
      console.log(`${comp.slice(0,8)}: exists=${!!acc}, owner=${acc?.owner?.toBase58()?.slice(0,8)}, size=${acc?.data?.length}`);
    } catch (e) {
      console.log(`${comp.slice(0,8)}: error - ${e.message}`);
    }
  }
  
  // Check mempool computation
  const mempoolComp = 'G6hchaBdZgZMME55jRZaYM1b9aRVhYV1DZjVuVv1ZaSF';
  try {
    const acc = await conn.getAccountInfo(new PublicKey(mempoolComp));
    console.log(`Mempool ${mempoolComp.slice(0,8)}: exists=${!!acc}, size=${acc?.data?.length}`);
  } catch (e) {
    console.log(`Mempool error: ${e.message}`);
  }
}

main().catch(console.error);
