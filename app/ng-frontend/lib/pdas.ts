// lib/pdas.ts
import { PublicKey } from '@solana/web3.js';
export const AUTH_SEED = Buffer.from('auth');
export const CFG_SEED  = Buffer.from('config');
export const FEED_SEED = Buffer.from('ng_feed');

export async function findConfigPda(programId: PublicKey) {
  return PublicKey.findProgramAddressSync([CFG_SEED], programId)[0];
}
export async function findAuthPda(programId: PublicKey) {
  return PublicKey.findProgramAddressSync([AUTH_SEED], programId)[0];
}
export async function findFeedPda(programId: PublicKey) {
  return PublicKey.findProgramAddressSync([FEED_SEED], programId)[0];
}
