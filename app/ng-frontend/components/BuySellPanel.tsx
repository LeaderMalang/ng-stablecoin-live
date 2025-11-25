"use client";

import { useState } from "react";
import { Program } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  getOrCreateAssociatedTokenAccount,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import BN from "bn.js";
import toast from "react-hot-toast";

import { withToast } from "@/lib/withToast";
import { findConfigPda, findFeedPda, findAuthPda } from "@/lib/pdas";
import { useNgQuote } from "@/lib/hook"; // 👈 make sure this path matches your project

const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);

// 🔧 ENV-BASED CONFIG
const NG_MINT = new PublicKey(process.env.NEXT_PUBLIC_MINT!); // NG token-2022 mint
const STABLE_MINT = new PublicKey(process.env.NEXT_PUBLIC_STABLE_MINT!); // e.g. devnet USDC
const STABLE_TREASURY = new PublicKey(
  process.env.NEXT_PUBLIC_STABLE_TREASURY!
); // ATA owned by treasury PDA

const NG_DECIMALS = 6;
const STABLE_DECIMALS = 6;

type Props = {
  program: Program | null;
  connection: Connection;
};

function toUnits(v: string, decimals: number): bigint {
  const trimmed = v.trim();
  if (!trimmed) throw new Error("Amount required");
  const [i, fRaw = ""] = trimmed.split(".");
  if (!/^\d*$/.test(i) || !/^\d*$/.test(fRaw)) {
    throw new Error("Bad amount");
  }
  const f = fRaw.slice(0, decimals);
  const padded = f + "0".repeat(decimals - f.length);
  return BigInt((i || "0") + padded);
}

export default function BuySellPanel({ program, connection }: Props) {
  const { publicKey, wallet } = useWallet();
  const [amountNg, setAmountNg] = useState("1");
  const [busy, setBusy] = useState<{ buy?: boolean; sell?: boolean }>({});

  // 🔍 Live quotes for both sides, using same amount
  const {
    quote: buyQuote,
    loading: buyQuoteLoading,
  } = useNgQuote({
    program,
    ngAmount: amountNg,
    side: "buy",
  });

  const {
    quote: sellQuote,
    loading: sellQuoteLoading,
  } = useNgQuote({
    program,
    ngAmount: amountNg,
    side: "sell",
  });

  const requireReady = () => {
    if (!program) throw new Error("Program not ready");
    if (!publicKey || !wallet) throw new Error("Connect wallet first");
    if (
      !process.env.NEXT_PUBLIC_STABLE_MINT ||
      !process.env.NEXT_PUBLIC_STABLE_TREASURY
    ) {
      throw new Error("Stable mint/treasury env vars missing");
    }
  };

  const handleBuy = async () => {
    try {
      requireReady();
      setBusy((b) => ({ ...b, buy: true }));

      const user = publicKey!;
      const prog = program!;
      const programId = prog.programId;

      const configPda = findConfigPda(programId);
      const feedPda = findFeedPda(programId);
      const authPda = findAuthPda(programId);

      // NG amount → base units
      const ngAmountBase = toUnits(amountNg, NG_DECIMALS);
      const ngAmountBn = new BN(ngAmountBase.toString());

      // Loose maxStableIn (oracle controls price, this is just a guard)
      const maxStableIn = BigInt("1000000000000000"); // 1e15
      const maxStableInBn = new BN(maxStableIn.toString());

      // User ATAs
      const userNgAta = await getOrCreateAssociatedTokenAccount(
        connection,
        wallet.adapter as any, // payer
        NG_MINT,
        user,
        false,
        "confirmed",
        undefined,
        TOKEN_2022_PROGRAM_ID
      );

      const userStableAta = await getOrCreateAssociatedTokenAccount(
        connection,
        wallet.adapter as any,
        STABLE_MINT,
        user,
        false,
        "confirmed",
        undefined,
        TOKEN_PROGRAM_ID
      );

      await withToast(
        "Buying NG",
        async () =>
          prog.methods
            .buyNg(ngAmountBn, maxStableInBn)
            .accounts({
              config: configPda,
              feed: feedPda,
              mint: NG_MINT,
              userNgAta: userNgAta.address,
              stableMint: STABLE_MINT,
              userStableAta: userStableAta.address,
              stableTreasury: STABLE_TREASURY,
              mintAuthority: authPda,
              tokenProgram: TOKEN_PROGRAM_ID,
              tokenProgram2022: TOKEN_2022_PROGRAM_ID,
              user,
            })
            .rpc(),
        { connection }
      );
    } catch (e: any) {
      console.error(e);
      toast.error(String(e?.message || e));
    } finally {
      setBusy((b) => ({ ...b, buy: false }));
    }
  };

  const handleSell = async () => {
    try {
      requireReady();
      setBusy((b) => ({ ...b, sell: true }));

      const user = publicKey!;
      const prog = program!;
      const programId = prog.programId;

      const configPda = findConfigPda(programId);
      const feedPda = findFeedPda(programId);

      // PDA for treasury authority (same seed as on-chain: TREASURY_AUTH_SEED)
      const [treasuryAuthPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("treasury_auth")],
        programId
      );

      const ngAmountBase = toUnits(amountNg, NG_DECIMALS);
      const ngAmountBn = new BN(ngAmountBase.toString());
      const minStableOutBn = new BN(0); // accept whatever oracle says

      const userNgAta = await getOrCreateAssociatedTokenAccount(
        connection,
        wallet.adapter as any,
        NG_MINT,
        user,
        false,
        "confirmed",
        undefined,
        TOKEN_2022_PROGRAM_ID
      );

      const userStableAta = await getOrCreateAssociatedTokenAccount(
        connection,
        wallet.adapter as any,
        STABLE_MINT,
        user,
        false,
        "confirmed",
        undefined,
        TOKEN_PROGRAM_ID
      );

      await withToast(
        "Selling NG",
        async () =>
          prog.methods
            .sellNg(ngAmountBn, minStableOutBn)
            .accounts({
              config: configPda,
              feed: feedPda,
              mint: NG_MINT,
              userNgAta: userNgAta.address,
              stableMint: STABLE_MINT,
              userStableAta: userStableAta.address,
              stableTreasury: STABLE_TREASURY,
              treasuryAuthority: treasuryAuthPda,
              tokenProgram: TOKEN_PROGRAM_ID,
              tokenProgram2022: TOKEN_2022_PROGRAM_ID,
              user,
            })
            .rpc(),
        { connection }
      );
    } catch (e: any) {
      console.error(e);
      toast.error(String(e?.message || e));
    } finally {
      setBusy((b) => ({ ...b, sell: false }));
    }
  };

  return (
    <section className="mt-10 mx-auto max-w-lg bg-white/10 border border-white/20 rounded-2xl p-6 backdrop-blur-xl shadow-lg">
      <h2 className="text-xl font-semibold mb-3 text-blue-300">
        Swap Natural Gas Stablecoin (NG)
      </h2>
      <p className="text-sm text-gray-300 mb-4">
        Use your connected wallet to buy or sell NG against the oracle-priced
        stablecoin.
      </p>

      <label className="block text-left text-sm mb-2 text-gray-200">
        Amount (NG)
      </label>
      <input
        className="w-full mb-3 px-3 py-2 rounded-xl bg-black/30 border border-white/20 text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
        value={amountNg}
        onChange={(e) => setAmountNg(e.target.value)}
        placeholder="1.0"
      />

      {/* 🔹 Live quote preview */}
      {(buyQuote || sellQuote) && (
        <div className="mb-4 space-y-2 text-xs text-gray-200 bg-black/30 border border-white/15 rounded-xl p-3">
          {buyQuote && (
            <div>
              <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-1">
                If you BUY
              </div>
              <div>
                You will pay ≈{" "}
                <span className="font-semibold">
                  {buyQuote.totalIn.toFixed(4)} USDC
                </span>
              </div>
              <div className="text-[11px] text-gray-400">
                Notional: {buyQuote.stableNoFee.toFixed(4)} USDC — Fee:{" "}
                {buyQuote.fee.toFixed(4)} USDC
              </div>
            </div>
          )}

          {sellQuote && (
            <div className="pt-2 border-t border-white/10">
              <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-1">
                If you SELL
              </div>
              <div>
                You will receive ≈{" "}
                <span className="font-semibold">
                  {sellQuote.stableToUser.toFixed(4)} USDC
                </span>
              </div>
              <div className="text-[11px] text-gray-400">
                Notional: {sellQuote.stableNoFee.toFixed(4)} USDC — Fee kept in
                treasury: {sellQuote.fee.toFixed(4)} USDC
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex gap-4 mt-2">
        <button
          onClick={handleBuy}
          disabled={!program || !publicKey || busy.buy}
          className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-gray-500 font-medium transition cursor-pointer"
        >
          {busy.buy ? "Buying..." : "Buy NG"}
        </button>
        <button
          onClick={handleSell}
          disabled={!program || !publicKey || busy.sell}
          className="flex-1 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:bg-gray-500 font-medium transition cursor-pointer"
        >
          {busy.sell ? "Selling..." : "Sell NG"}
        </button>
      </div>

      {!publicKey && (
        <p className="mt-3 text-xs text-orange-300">
          Connect your wallet above to start swapping.
        </p>
      )}
    </section>
  );
}
