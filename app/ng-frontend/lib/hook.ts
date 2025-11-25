// lib/hooks.ts
import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { Program } from "@coral-xyz/anchor";
import { quoteStableFromNgUi, NgQuote, Side } from "./quote";

const CFG_SEED = "config";
const FEED_SEED = "ng_feed";

export function useNgQuote(params: {
  program: Program | null;
  ngAmount: string;
  side: Side;
}) {
  const { program, ngAmount, side } = params;
  const [quote, setQuote] = useState<NgQuote | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const run = async () => {
      try {
        if (!program) return;
        const amountNum = Number(ngAmount);
        if (!amountNum || amountNum <= 0) {
          setQuote(null);
          return;
        }

        setLoading(true);

        const programId = new PublicKey(
          process.env.NEXT_PUBLIC_PROGRAM_ID as string
        );

        const [configPda] = PublicKey.findProgramAddressSync(
          [Buffer.from(CFG_SEED)],
          programId
        );
        const [feedPda] = PublicKey.findProgramAddressSync(
          [Buffer.from(FEED_SEED)],
          programId
        );

        const cfg = await (program.account as any).config.fetch(configPda);
        const feed = await (program.account as any).priceFeed.fetch(feedPda);

        const q = quoteStableFromNgUi({
          ngAmountHuman: amountNum,
          priceMicroUsd: Number(feed.price),
          spreadBps: Number(cfg.spreadBps),
          feeBps: Number(cfg.feeBps),
          side,
        });

        setQuote(q);
      } catch (e) {
        console.error("quote error", e);
        setQuote(null);
      } finally {
        setLoading(false);
      }
    };

    run();
  }, [program, ngAmount, side]);

  return { quote, loading };
}
