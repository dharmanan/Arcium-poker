import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import type { WalletContextState } from '@solana/wallet-adapter-react';
import { ASSOCIATED_TOKEN_PROGRAM_ID, MintLayout, TOKEN_PROGRAM_ID, Token } from '@solana/spl-token';

const getMintStorageKey = (walletKey: string) => `chipMint_${walletKey}`;

const assertMintExists = async (
  connection: Parameters<WalletContextState['sendTransaction']>[1],
  mint: PublicKey
) => {
  const info = await connection.getAccountInfo(mint);
  if (!info) {
    throw new Error('Chip mint not found on this network. Clear local storage and mint chips again.');
  }
};

const sendAndConfirm = async (
  connection: Parameters<WalletContextState['sendTransaction']>[1],
  wallet: WalletContextState,
  transaction: Transaction,
  signers: Keypair[] = []
) => {
  if (!wallet.publicKey || !wallet.signTransaction) {
    throw new Error('Wallet not connected or does not support signing');
  }

  const latestBlockhash = await connection.getLatestBlockhash();
  transaction.feePayer = wallet.publicKey;
  transaction.recentBlockhash = latestBlockhash.blockhash;

  if (signers.length) {
    transaction.partialSign(...signers);
  }

  const feeEstimate = await connection.getFeeForMessage(transaction.compileMessage()).catch(() => null);
  const feeLamports = feeEstimate?.value ?? 0;
  const payerBalance = await connection.getBalance(wallet.publicKey);
  if (payerBalance < feeLamports) {
    throw new Error(`Insufficient SOL for transaction fees. Need at least ~${feeLamports} lamports for fees.`);
  }

  try {
    // Sign with wallet first
    const signedTx = await wallet.signTransaction(transaction);
    
    // Send raw transaction
    const signature = await connection.sendRawTransaction(signedTx.serialize(), {
      skipPreflight: true,
      preflightCommitment: 'confirmed'
    });
    
    await connection.confirmTransaction({
      signature,
      blockhash: latestBlockhash.blockhash,
      lastValidBlockHeight: latestBlockhash.lastValidBlockHeight
    }, 'confirmed');

    return signature;
  } catch (error) {
    console.error('[sendAndConfirm] Error:', error);
    try {
      const simulation = await connection.simulateTransaction(transaction, {
        sigVerify: false,
        replaceRecentBlockhash: true
      });
      if (simulation.value.err) {
        const logs = simulation.value.logs?.join('\n') ?? '';
        const errMessage = `Transaction simulation failed: ${JSON.stringify(simulation.value.err)}${logs ? `\n${logs}` : ''}`;
        throw new Error(errMessage);
      }
    } catch (simulationError) {
      if (simulationError instanceof Error) {
        throw simulationError;
      }
    }
    throw error;
  }
};

export const getOrCreateMint = async (connection: Parameters<WalletContextState['sendTransaction']>[1], wallet: WalletContextState) => {
  if (!wallet.publicKey) {
    throw new Error('Wallet not connected');
  }

  const storageKey = getMintStorageKey(wallet.publicKey.toBase58());
  const stored = window.localStorage.getItem(storageKey);
  if (stored) {
    return new PublicKey(stored);
  }

  const mintKeypair = Keypair.generate();
  const rent = await connection.getMinimumBalanceForRentExemption(MintLayout.span);

  const transaction = new Transaction();
  transaction.add(
    SystemProgram.createAccount({
      fromPubkey: wallet.publicKey,
      newAccountPubkey: mintKeypair.publicKey,
      lamports: rent,
      space: MintLayout.span,
      programId: TOKEN_PROGRAM_ID
    }),
    Token.createInitMintInstruction(
      TOKEN_PROGRAM_ID,
      mintKeypair.publicKey,
      0,
      wallet.publicKey,
      wallet.publicKey
    )
  );

  await sendAndConfirm(connection, wallet, transaction, [mintKeypair]);
  window.localStorage.setItem(storageKey, mintKeypair.publicKey.toBase58());
  return mintKeypair.publicKey;
};

export const getOrCreateAta = async (params: {
  connection: Parameters<WalletContextState['sendTransaction']>[1];
  wallet: WalletContextState;
  mint: PublicKey;
  owner: PublicKey;
  allowOwnerOffCurve?: boolean;
}) => {
  const { connection, wallet, mint, owner, allowOwnerOffCurve } = params;
  if (!wallet.publicKey) {
    throw new Error('Wallet not connected');
  }

  const offCurve = allowOwnerOffCurve ?? !PublicKey.isOnCurve(owner.toBytes());
  const ata = await Token.getAssociatedTokenAddress(
    ASSOCIATED_TOKEN_PROGRAM_ID,
    TOKEN_PROGRAM_ID,
    mint,
    owner,
    offCurve
  );
  const info = await connection.getAccountInfo(ata);
  if (!info) {
    const rentLamports = await connection.getMinimumBalanceForRentExemption(165);
    const payerBalance = await connection.getBalance(wallet.publicKey);
    if (payerBalance < rentLamports) {
      throw new Error(`Insufficient SOL to create token account. Need at least ~${rentLamports} lamports for rent.`);
    }
    const transaction = new Transaction();
    transaction.add(
      Token.createAssociatedTokenAccountInstruction(
        ASSOCIATED_TOKEN_PROGRAM_ID,
        TOKEN_PROGRAM_ID,
        mint,
        ata,
        owner,
        wallet.publicKey
      )
    );
    await sendAndConfirm(connection, wallet, transaction);
  }

  return ata;
};

export const mintChips = async (params: {
  connection: Parameters<WalletContextState['sendTransaction']>[1];
  wallet: WalletContextState;
  mint: PublicKey;
  amount: number;
}) => {
  const { connection, wallet, mint, amount } = params;
  if (!wallet.publicKey) {
    throw new Error('Wallet not connected');
  }

  await assertMintExists(connection, mint);

  const ata = await getOrCreateAta({ connection, wallet, mint, owner: wallet.publicKey });

  const transaction = new Transaction();
  transaction.add(Token.createMintToInstruction(
    TOKEN_PROGRAM_ID,
    mint,
    ata,
    wallet.publicKey,
    [],
    amount
  ));
  const signature = await sendAndConfirm(connection, wallet, transaction);

  return { signature, ata };
};

export const payEntryFee = async (params: {
  connection: Parameters<WalletContextState['sendTransaction']>[1];
  wallet: WalletContextState;
  mint: PublicKey;
  host: PublicKey;
  amount: number;
}) => {
  const { connection, wallet, mint, host, amount } = params;
  if (!wallet.publicKey) {
    throw new Error('Wallet not connected');
  }

  await assertMintExists(connection, mint);

  const payerAta = await getOrCreateAta({ connection, wallet, mint, owner: wallet.publicKey });

  // Check payer balance
  const payerBalance = await connection.getTokenAccountBalance(payerAta).catch(() => null);

  const hostAta = await getOrCreateAta({ connection, wallet, mint, owner: host, allowOwnerOffCurve: true });

  const transaction = new Transaction();
  transaction.add(Token.createTransferInstruction(
    TOKEN_PROGRAM_ID,
    payerAta,
    hostAta,
    wallet.publicKey,
    [],
    amount
  ));

  // Simulate first to get better error
  const latestBlockhash = await connection.getLatestBlockhash();
  transaction.recentBlockhash = latestBlockhash.blockhash;
  transaction.feePayer = wallet.publicKey;

  const simulation = await connection.simulateTransaction(transaction);
  if (simulation.value.err) {
    throw new Error(`Transaction simulation failed: ${JSON.stringify(simulation.value.err)}\nLogs: ${simulation.value.logs?.join('\n')}`);
  }

  const signature = await sendAndConfirm(connection, wallet, transaction);

  return { signature, payerAta, hostAta };
};

export const payBetChips = async (params: {
  connection: Parameters<WalletContextState['sendTransaction']>[1];
  wallet: WalletContextState;
  mint: PublicKey;
  host: PublicKey;
  amount: number;
}) => {
  const { connection, wallet, mint, host, amount } = params;
  if (!wallet.publicKey) {
    throw new Error('Wallet not connected');
  }

  await assertMintExists(connection, mint);

  if (amount <= 0) {
    return { signature: '' };
  }

  const payerAta = await getOrCreateAta({ connection, wallet, mint, owner: wallet.publicKey });
  const hostAta = await getOrCreateAta({ connection, wallet, mint, owner: host, allowOwnerOffCurve: true });

  const transaction = new Transaction();
  transaction.add(Token.createTransferInstruction(
    TOKEN_PROGRAM_ID,
    payerAta,
    hostAta,
    wallet.publicKey,
    [],
    amount
  ));
  const signature = await sendAndConfirm(connection, wallet, transaction);

  return { signature, payerAta, hostAta };
};

export const fetchChipBalance = async (params: {
  connection: Parameters<WalletContextState['sendTransaction']>[1];
  mint: PublicKey;
  owner: PublicKey;
}) => {
  const { connection, mint, owner } = params;
  const ata = await Token.getAssociatedTokenAddress(
    ASSOCIATED_TOKEN_PROGRAM_ID,
    TOKEN_PROGRAM_ID,
    mint,
    owner,
    false
  );
  const info = await connection.getTokenAccountBalance(ata).catch(() => null);
  return info?.value?.uiAmountString ?? '0';
};

/**
 * Transfer winnings from host (pot holder) to winner
 * Called after resolve_showdown to distribute actual SPL tokens
 */
export const transferWinnings = async (params: {
  connection: Parameters<WalletContextState['sendTransaction']>[1];
  wallet: WalletContextState;
  mint: PublicKey;
  winner: PublicKey;
  amount: number;
}) => {
  const { connection, wallet, mint, winner, amount } = params;
  if (!wallet.publicKey) {
    throw new Error('Wallet not connected');
  }

  if (amount <= 0) {
    console.log('[transferWinnings] Amount is 0, skipping');
    return { signature: '' };
  }

  // Host's ATA (where pot chips are held)
  const hostAta = await getOrCreateAta({ connection, wallet, mint, owner: wallet.publicKey });
  
  // Winner's ATA
  const winnerAta = await getOrCreateAta({ connection, wallet, mint, owner: winner, allowOwnerOffCurve: true });

  const transaction = new Transaction();
  transaction.add(Token.createTransferInstruction(
    TOKEN_PROGRAM_ID,
    hostAta,
    winnerAta,
    wallet.publicKey,
    [],
    amount
  ));
  
  const signature = await sendAndConfirm(connection, wallet, transaction);
  console.log(`[transferWinnings] Transferred ${amount} chips to ${winner.toBase58()}, sig: ${signature}`);

  return { signature, hostAta, winnerAta };
};
