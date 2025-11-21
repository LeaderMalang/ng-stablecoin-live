// lib/mintBurn.ts
import { BN, Program } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { findAuthPda, findConfigPda, findFeedPda } from "./pdas";
import { ensureAtaIx, ata } from "./token22";

export async function adminMintNg(
  program: Program,
  {
    admin, user, mint, mmbtuInBaseUnits, minTokensOut,
  }: {
    admin: PublicKey; user: PublicKey; mint: PublicKey;
    mmbtuInBaseUnits: bigint; minTokensOut: bigint;
  }
) {
  const cfg = findConfigPda(program.programId);
  const feed = findFeedPda(program.programId);
  const mintAuth = findAuthPda(program.programId);
  const userAta = ata(user, mint);
  const payer = (program.provider.wallet as any).publicKey;

  const ix = ensureAtaIx(payer, user, mint);

  await program.methods
    .adminMintNg(new BN(mmbtuInBaseUnits.toString()), new BN(minTokensOut.toString()))
    .accounts({
      config: cfg,
      mint,
      userNgAta: userAta,
      mintAuthority: mintAuth,
      feed,
      tokenProgram: new PublicKey(process.env.NEXT_PUBLIC_TOKEN_2022!),
      admin,
    })
    .preInstructions([ix])
    .rpc();
}

export async function adminBurnNg(
  program: Program,
  {
    admin, user, mint, tokensIn, minMmbtuOut,
  }: {
    admin: PublicKey; user: PublicKey; mint: PublicKey;
    tokensIn: bigint; minMmbtuOut: bigint;
  }
) {
  const cfg = findConfigPda(program.programId);
  const feed = findFeedPda(program.programId);
  const userAta = ata(user, mint);

  await program.methods
    .adminBurnNg(new BN(tokensIn.toString()), new BN(minMmbtuOut.toString()))
    .accounts({
      config: cfg,
      mint,
      userNgAta: userAta,
      user,
      feed,
      tokenProgram: new PublicKey(process.env.NEXT_PUBLIC_TOKEN_2022!),
      admin,
    })
    .rpc();
}
