const { Connection, PublicKey } = require('@solana/web3.js');
const { BorshAccountsCoder } = require('@coral-xyz/anchor');
const bs58 = require('bs58');
const { getMXEAccAddress, getClusterAccAddress } = require('@arcium-hq/client');
const fs = require('fs');
const path = require('path');

const PROGRAM_ID = new PublicKey('3JPRmpPsWuCAb6KiudBaPG2o5t7duJ55gobsEgK1WDZa');
const ARCIUM_PROGRAM_ID = new PublicKey('Arcj82pX7HxYKLR92qvgZUAd7vGS1k4hQvAFcPATFdEQ');

const loadArciumIdl = () => {
  const local = path.resolve(__dirname, '../node_modules/@arcium-hq/client/dist/idl/arcium.json');
  if (fs.existsSync(local)) {
    return JSON.parse(fs.readFileSync(local, 'utf8'));
  }
  const registry = path.resolve(process.env.HOME || '', '.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/arcium-client-0.6.3/idls/arcium.json');
  if (fs.existsSync(registry)) {
    return JSON.parse(fs.readFileSync(registry, 'utf8'));
  }
  throw new Error('Arcium IDL not found');
};

async function main() {
  const conn = new Connection('https://api.devnet.solana.com', 'confirmed');
  
  const idl = loadArciumIdl();
  const coder = new BorshAccountsCoder(idl);
  const compAccountDisc = idl.accounts?.find((a) => a.name === 'ComputationAccount')?.discriminator;

  const mxeAccount = getMXEAccAddress(PROGRAM_ID);
  const mxeInfo = await conn.getAccountInfo(mxeAccount);
  if (!mxeInfo) {
    console.log('MXE account not found:', mxeAccount.toBase58());
  } else {
    try {
      const decoded = coder.decode('MXEAccount', mxeInfo.data);
      const utilityPubkeys = decoded.utilityPubkeys ?? decoded.utility_pubkeys;
      const utilityStatus = utilityPubkeys ? Object.keys(utilityPubkeys)[0] : 'unknown';
      console.log('MXE account:', mxeAccount.toBase58());
      console.log('MXE cluster offset:', decoded.cluster ?? 'none');
      console.log('MXE utility pubkeys status:', utilityStatus);
      console.log('MXE utility pubkeys raw:', utilityPubkeys);
      console.log('MXE decoded keys:', Object.keys(decoded));
      if (utilityStatus === 'set') {
        console.log('MXE keys: SET');
      } else if (utilityStatus === 'unset') {
        console.log('MXE keys: NOT SET');
      }
      if (decoded.cluster != null) {
        const clusterAcc = getClusterAccAddress(decoded.cluster);
        const clusterInfo = await conn.getAccountInfo(clusterAcc);
        console.log('Cluster account:', clusterAcc.toBase58(), 'exists=', !!clusterInfo);
      }
    } catch (e) {
      console.log('MXE decode failed:', e.message);
    }
  }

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
      if (acc?.data) {
        try {
          const decoded = coder.decode('ComputationAccount', acc.data);
          const statusKey = decoded?.status ? Object.keys(decoded.status)[0] : 'unknown';
          console.log(`  status=${statusKey}`);
          console.log(`  comp_def_offset=${decoded?.computationDefinitionOffset ?? decoded?.computation_definition_offset}`);
          console.log(`  callbacks required=${decoded?.callbackTransactionsRequired ?? decoded?.callback_transactions_required}, submitted_bm=${decoded?.callbackTransactionsSubmittedBm ?? decoded?.callback_transactions_submitted_bm}`);
          const callbackIxs = decoded?.customCallbackInstructions ?? decoded?.custom_callback_instructions ?? [];
          console.log(`  callback_ixs=${callbackIxs.length}`);
          if (callbackIxs.length > 0) {
            callbackIxs.forEach((ix, idx) => {
              const programId = ix.programId?.toBase58?.() ?? ix.program_id?.toBase58?.() ?? String(ix.programId ?? ix.program_id);
              const accounts = (ix.accounts ?? []).map((acc) => ({
                pubkey: acc.pubkey?.toBase58?.() ?? String(acc.pubkey),
                writable: acc.isWritable ?? acc.is_writable
              }));
              console.log(`  callback[${idx}] program=${programId}`);
              console.log(`  callback[${idx}] accounts=${JSON.stringify(accounts)}`);
            });
          }
        } catch (e) {
          console.log(`  decode failed: ${e.message}`);
        }
      }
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

  if (Array.isArray(compAccountDisc)) {
    const limit = Number(process.env.LIMIT ?? 10);
    console.log(`\nScanning recent ComputationAccounts for callbacks to ${PROGRAM_ID.toBase58()} (limit=${limit})...`);
    const discBytes = Buffer.from(compAccountDisc);
    const filter = { memcmp: { offset: 0, bytes: bs58.encode(discBytes) } };
    const accounts = await conn.getProgramAccounts(ARCIUM_PROGRAM_ID, { filters: [filter] });
    const decoded = accounts
      .map(({ pubkey, account }) => {
        try {
          const data = coder.decode('ComputationAccount', account.data);
          const callbackIxs = data?.customCallbackInstructions ?? data?.custom_callback_instructions ?? [];
          const targetsProgram = callbackIxs.some((ix) => {
            const programId = ix.programId ?? ix.program_id;
            return programId?.toBase58?.() === PROGRAM_ID.toBase58();
          });
          if (!targetsProgram) return null;
          const statusKey = data?.status ? Object.keys(data.status)[0] : 'unknown';
          return {
            pubkey: pubkey.toBase58(),
            slot: Number(data?.slot ?? 0),
            status: statusKey,
            required: data?.callbackTransactionsRequired ?? data?.callback_transactions_required,
            submitted: data?.callbackTransactionsSubmittedBm ?? data?.callback_transactions_submitted_bm,
            defOffset: data?.computationDefinitionOffset ?? data?.computation_definition_offset,
          };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.slot - a.slot)
      .slice(0, limit);

    if (!decoded.length) {
      console.log('No computation accounts found for this program.');
    } else {
      decoded.forEach((row, idx) => {
        console.log(
          `#${idx + 1} ${row.pubkey} slot=${row.slot} status=${row.status} callbacks=${row.submitted}/${row.required} defOffset=${row.defOffset}`
        );
      });
    }
  }
}

main().catch(console.error);
