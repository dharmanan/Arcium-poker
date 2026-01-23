import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import type { WalletContextState } from '@solana/wallet-adapter-react';
import {
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  createInitializeMintInstruction,
  createMintToInstruction,
  createTransferInstruction,
  getAssociatedTokenAddress
} from '@solana/spl-token';

const getMintStorageKey = (walletKey: string) => `chipMint_${walletKey}`;

const sendAndConfirm = async (
  connection: Parameters<WalletContextState['sendTransaction']>[1],
  wallet: WalletContextState,
  transaction: Transaction,
  signers: Keypair[] = []
) => {
  if (!wallet.publicKey) {
    throw new Error('Wallet not connected');
  }

  const latestBlockhash = await connection.getLatestBlockhash();
  transaction.feePayer = wallet.publicKey;
  transaction.recentBlockhash = latestBlockhash.blockhash;

  if (signers.length) {
    transaction.partialSign(...signers);
  }

  const signature = await wallet.sendTransaction(transaction, connection);
  await connection.confirmTransaction({
    signature,
    blockhash: latestBlockhash.blockhash,
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight
  }, 'confirmed');

  return signature;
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
  const rent = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);

  const transaction = new Transaction();
  transaction.add(
    SystemProgram.createAccount({
      fromPubkey: wallet.publicKey,
      newAccountPubkey: mintKeypair.publicKey,
      lamports: rent,
      space: MINT_SIZE,
      programId: TOKEN_PROGRAM_ID
    }),
    createInitializeMintInstruction(mintKeypair.publicKey, 0, wallet.publicKey, wallet.publicKey)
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
}) => {
  const { connection, wallet, mint, owner } = params;
  if (!wallet.publicKey) {
    throw new Error('Wallet not connected');
  }

  const ata = await getAssociatedTokenAddress(mint, owner, false, TOKEN_PROGRAM_ID);
  const info = await connection.getAccountInfo(ata);
  if (!info) {
    const transaction = new Transaction();
    transaction.add(
      createAssociatedTokenAccountInstruction(
        wallet.publicKey,
        ata,
        owner,
        mint,
        TOKEN_PROGRAM_ID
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

  const ata = await getOrCreateAta({ connection, wallet, mint, owner: wallet.publicKey });

  const transaction = new Transaction();
  transaction.add(createMintToInstruction(mint, ata, wallet.publicKey, amount, [], TOKEN_PROGRAM_ID));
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

  const payerAta = await getOrCreateAta({ connection, wallet, mint, owner: wallet.publicKey });
  const hostAta = await getOrCreateAta({ connection, wallet, mint, owner: host });

  const transaction = new Transaction();
  transaction.add(createTransferInstruction(payerAta, hostAta, wallet.publicKey, amount, [], TOKEN_PROGRAM_ID));
  const signature = await sendAndConfirm(connection, wallet, transaction);

  return { signature, payerAta, hostAta };
};

export const fetchChipBalance = async (params: {
  connection: Parameters<WalletContextState['sendTransaction']>[1];
  mint: PublicKey;
  owner: PublicKey;
}) => {
  const { connection, mint, owner } = params;
  const ata = await getAssociatedTokenAddress(mint, owner, false, TOKEN_PROGRAM_ID);
  const info = await connection.getTokenAccountBalance(ata).catch(() => null);
  return info?.value?.uiAmountString ?? '0';
};
