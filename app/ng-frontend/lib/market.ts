// lib/market.ts
import BN from 'bn.js';
import { Program } from '@coral-xyz/anchor';
import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { TOKEN22, ata } from './token22';
import {
  findConfigPda,
  findFeedPda,
  findAuthPda,
  findTreasuryAuthPda,
} from './pdas';

// types are generic; works with your generated IDL type as well
type AnyProgram = Program<any>;

export interface BuyNgParams {
  user: PublicKey;
  // base units (e.g. 1.000000 NG → 1_000_000n if decimals = 6)
  ngAmountBase: bigint;
  maxStableInBase: bigint;
}

export interface SellNgParams {
  user: PublicKey;
  ngAmountBase: bigint;
  minStableOutBase: bigint;
}

export async function buyNg(
  program: AnyProgram,
  { user, ngAmountBase, maxStableInBase }: BuyNgParams,
) {
  const programId = program.programId;

  const configPda   = await findConfigPda(programId);
  const feedPda     = await findFeedPda(programId);
  const authPda     = await findAuthPda(programId);

  // read config to get stable_mint and treasury
  const cfg = await (program.account as any).config.fetch(configPda);

  const mint        = new PublicKey(process.env.NEXT_PUBLIC_MINT!); // NG mint
  const stableMint  = new PublicKey(cfg.stableMint);
  const stableTreasury = new PublicKey(cfg.stableTreasury);

  // user ATAs (Token-2022 assumption)
  const userNgAta      = await ata(mint, user);
  const userStableAta  = await ata(stableMint, user);

  const ngAmount      = new BN(ngAmountBase.toString());
  const maxStableIn   = new BN(maxStableInBase.toString());

  return program.methods
    .buyNg(ngAmount, maxStableIn)
    .accounts({
      config: configPda,
      feed:   feedPda,
      mint,
      userNgAta,
      stableMint,
      userStableAta,
      stableTreasury,
      mintAuthority: authPda,
      tokenProgram: TOKEN_PROGRAM_ID,
      tokenProgram2022: TOKEN22,
      user,
    })
    .rpc();
}

export async function sellNg(
  program: AnyProgram,
  { user, ngAmountBase, minStableOutBase }: SellNgParams,
) {
  const programId = program.programId;

  const configPda   = await findConfigPda(programId);
  const feedPda     = await findFeedPda(programId);
  const treasuryPda = await findTreasuryAuthPda(programId);

  const cfg = await (program.account as any).config.fetch(configPda);

  const mint        = new PublicKey(process.env.NEXT_PUBLIC_MINT!); // NG mint
  const stableMint  = new PublicKey(cfg.stableMint);
  const stableTreasury = new PublicKey(cfg.stableTreasury);

  const userNgAta      = await ata(mint, user);
  const userStableAta  = await ata(stableMint, user);

  const ngAmount      = new BN(ngAmountBase.toString());
  const minStableOut  = new BN(minStableOutBase.toString());

  return program.methods
    .sellNg(ngAmount, minStableOut)
    .accounts({
      config: configPda,
      feed:   feedPda,
      mint,
      userNgAta,
      stableMint,
      userStableAta,
      stableTreasury,
      treasuryAuthority: treasuryPda,
      tokenProgram: TOKEN_PROGRAM_ID,
      tokenProgram2022: TOKEN_2022_PROGRAM_ID,
      user,
    })
    .rpc();
}
