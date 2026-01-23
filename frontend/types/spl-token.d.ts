declare module '@solana/spl-token' {
  import { PublicKey, TransactionInstruction } from '@solana/web3.js';

  export const MINT_SIZE: number;
  export const TOKEN_PROGRAM_ID: PublicKey;

  export function getAssociatedTokenAddress(
    mint: PublicKey,
    owner: PublicKey,
    allowOwnerOffCurve?: boolean,
    programId?: PublicKey,
    associatedTokenProgramId?: PublicKey
  ): Promise<PublicKey>;

  export function createAssociatedTokenAccountInstruction(
    payer: PublicKey,
    associatedToken: PublicKey,
    owner: PublicKey,
    mint: PublicKey,
    programId?: PublicKey,
    associatedTokenProgramId?: PublicKey
  ): TransactionInstruction;

  export function createInitializeMintInstruction(
    mint: PublicKey,
    decimals: number,
    mintAuthority: PublicKey,
    freezeAuthority: PublicKey | null,
    programId?: PublicKey
  ): TransactionInstruction;

  export function createMintToInstruction(
    mint: PublicKey,
    destination: PublicKey,
    authority: PublicKey,
    amount: number,
    multiSigners?: PublicKey[],
    programId?: PublicKey
  ): TransactionInstruction;

  export function createTransferInstruction(
    source: PublicKey,
    destination: PublicKey,
    owner: PublicKey,
    amount: number,
    multiSigners?: PublicKey[],
    programId?: PublicKey
  ): TransactionInstruction;
}
