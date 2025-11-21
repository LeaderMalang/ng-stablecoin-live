// lib/token22.ts
import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
} from '@solana/spl-token';

export const TOKEN22 = TOKEN_2022_PROGRAM_ID;

export function ata(owner: PublicKey, mint: PublicKey) {
  return getAssociatedTokenAddressSync(mint, owner, false, TOKEN22);
}

export function ensureAtaIx(payer: PublicKey, owner: PublicKey, mint: PublicKey) {
  const a = ata(owner, mint);
  return createAssociatedTokenAccountIdempotentInstruction(
    payer, a, owner, mint, TOKEN22
  ) as TransactionInstruction;
}
