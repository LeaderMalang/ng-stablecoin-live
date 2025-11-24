// lib/client.ts
import { BN, Program } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { findAuthPda, findConfigPda, findFeedPda,findTreasuryAuthPda } from "./pdas";

export async function initConfig(program: Program, {
  admin, mint,
}: { admin: PublicKey; mint: PublicKey }) {
  const config = findConfigPda(program.programId);
  const mintAuth = findAuthPda(program.programId);
  const feed = findFeedPda(program.programId);
  const payer = (program.provider.wallet as any).publicKey;
  const staleness = new BN(600);

  await program.methods
    .initConfig(staleness)
    .accounts({
      config,
      admin,
      mint,
      feed,
      mintAuthority: mintAuth,
      payer,
      systemProgram: PublicKey.default,
    })
    .rpc();
}

export async function initFeed(program: Program, {
  authority, decimals, minUpdate, maxChangeBps,
}: { authority: PublicKey; decimals: number; minUpdate: number; maxChangeBps: number }) {
  const feed = findFeedPda(program.programId);
  const payer = (program.provider.wallet as any).publicKey;

  await program.methods
    .initFeed(decimals, minUpdate, maxChangeBps)
    .accounts({ feed, authority, payer, systemProgram: PublicKey.default })
    .rpc();
}

export async function setPrice(program: Program, {
  authority, nowUnix, priceMicroUsd, confBps, ema,
}: { authority: PublicKey; nowUnix: number; priceMicroUsd: number; confBps: number; ema: number }) {
  const feed = findFeedPda(program.programId);
  await program.methods
    .setPrice(new BN(nowUnix), new BN(priceMicroUsd), confBps, new BN(ema))
    .accounts({ feed, authority })
    .rpc();
}

export async function setFeedParams(program: Program, {
  authority, minUpdate, maxChangeBps,
}: { authority: PublicKey; minUpdate: number; maxChangeBps: number }) {
  const feed = findFeedPda(program.programId);
  await program.methods
    .setFeedParams(minUpdate, maxChangeBps)
    .accounts({ feed, authority })
    .rpc();
}

export async function setPause(program: Program, {
  admin, paused,
}: { admin: PublicKey; paused: boolean }) {
  const config = findConfigPda(program.programId);
  await program.methods.setPause(paused).accounts({ config, admin }).rpc();
}

export async function setParams(program: Program, {
  admin, stalenessLimit,
}: { admin: PublicKey; stalenessLimit: number }) {
  const config = findConfigPda(program.programId);
  await program.methods
    .setParams(new BN(stalenessLimit))
    .accounts({ config, admin })
    .rpc();
}

export async function emergencyStop(program: Program, {
  admin, active,
}: { admin: PublicKey; active: boolean }) {
  const config = findConfigPda(program.programId);
  await program.methods.emergencyStop(active).accounts({ config, admin }).rpc();
}


// after emergencyStop / setParams / setFeedParams etc.

export async function initTreasury(
  program: Program,
  args: {
    admin: PublicKey;
    stableMint: PublicKey;      // USDC mint
    stableTreasury: PublicKey;  // ATA owned by treasury_auth PDA
    spreadBps: number;          // e.g. 50 = 0.50%
    feeBps: number;             // e.g. 10 = 0.10%
  }
) {
  const { admin, stableMint, stableTreasury, spreadBps, feeBps } = args;

  const configPda = findConfigPda(program.programId);
  const treasuryAuthPda = findTreasuryAuthPda(program.programId);

  return program.methods
    .initTreasury(spreadBps, feeBps)
    .accounts({
      config: configPda,
      admin,
      stableMint,
      stableTreasury,
      treasuryAuthority: treasuryAuthPda,
      systemProgram: PublicKey.default,
    })
    .rpc();
}
