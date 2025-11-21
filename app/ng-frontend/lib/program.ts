// lib/program.ts
import { AnchorProvider, Program, Idl, Wallet } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import idl from "@/app/idl/ng_price.json";

export const programId = new PublicKey(process.env.NEXT_PUBLIC_PROGRAM_ID!);

export function getProgram(connection: Connection, wallet: Wallet) {
  const provider = new AnchorProvider(connection, wallet, {});
  return new Program(idl as Idl, provider);
}
