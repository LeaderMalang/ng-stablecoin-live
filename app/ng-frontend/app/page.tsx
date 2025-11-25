"use client";

import { useMemo } from "react";
import WalletButton from "@/components/WalletButton";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { motion } from "framer-motion";
import Image from "next/image";
import BuySellPanel from "@/components/BuySellPanel";
import { getProgram } from "@/lib/program";
import { PublicKey } from "@solana/web3.js";
export default function Home() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { connected, publicKey } = wallet;
  // Admin public key from env
  const ADMIN_KEY = process.env.NEXT_PUBLIC_ADMIN_WALLET
    ? new PublicKey(process.env.NEXT_PUBLIC_ADMIN_WALLET)
    : null;

  const isAdmin = ADMIN_KEY && publicKey && publicKey.equals(ADMIN_KEY);
  const program = useMemo(() => {
    if (!publicKey) return null;
    return getProgram(connection, wallet as any);
  }, [connection, wallet, publicKey]);

  return (
    <main className="relative  flex flex-col items-center justify-center min-h-screen overflow-hidden bg-gradient-to-br from-gray-950 via-gray-900 to-black text-white">
      {/* Background glow effects */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-blue-600/40 blur-[160px] rounded-full animate-pulse"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[400px] h-[400px] bg-purple-600/40 blur-[160px] rounded-full animate-pulse delay-1000"></div>
      </div>

      <div className="relative z-10 max-w-4xl w-full text-center px-6 py-10">
        {/* Header */}
        <motion.h1
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="text-5xl md:text-6xl font-extrabold bg-gradient-to-r from-blue-400 via-purple-400 to-pink-400 bg-clip-text text-transparent flex items-center justify-center gap-3"
        >
          <Link href="/" className="flex items-center gap-3 group">
            <Image
              src="/brand/ngt-logo.jpg"
              alt="NGT"
              width={60}
              height={60}
              priority
              className="rounded-md transition-transform group-hover:scale-105"
            />
            <span className="hidden sm:inline text-xl font-semibold text-white/90">
              Blue Flame
            </span>
          </Link>
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.6 }}
          className="text-gray-300 text-lg md:text-xl mt-4 mb-10 max-w-2xl mx-auto"
        >
          Oracle-driven natural gas stablecoin on Solana. Connect your wallet
          and swap NG directly against stablecoins at the oracle price.
        </motion.p>

        {/* Wallet Button */}
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.4, duration: 0.5 }}
          className="flex justify-center mb-4"
        >
          <WalletButton />
        </motion.div>

        {connected && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-2 p-3 bg-green-500/10 border border-green-400/30 rounded-xl backdrop-blur-sm inline-block"
          >
            <p className="text-green-300 text-sm font-medium">
              ✅ Wallet Connected
            </p>
          </motion.div>
        )}

        {/* Buy / Sell Panel */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5, duration: 0.5 }}
        >
          <BuySellPanel program={program} connection={connection} />
        </motion.div>

        {/* ✅ Admin Panel — only if admin wallet connected */}
        {isAdmin && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6, duration: 0.5 }}
            className="mt-12"
          >
            <Link
              href="/admin"
              className="inline-block px-8 py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white font-semibold rounded-full shadow-lg hover:shadow-purple-500/40 hover:scale-105 transition-all duration-300"
            >
              Go to Admin Panel
            </Link>
          </motion.div>
        )}

        {/* Feature Cards */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.8, duration: 0.6 }}
          className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-16"
        >
          {[
            {
              title: "Token Management",
              desc: "Admin panel to mint / burn NG with full on-chain controls.",
              icon: "🪙",
            },
            {
              title: "Oracle Pricing",
              desc: "Price feed, circuit-breaker and staleness guards baked in.",
              icon: "⚡",
            },
            {
              title: "Non-custodial Swaps",
              desc: "Users swap directly from their wallet on Solana.",
              icon: "👛",
            },
          ].map((card) => (
            <motion.div
              key={card.title}
              whileHover={{ y: -5, scale: 1.02 }}
              className="p-6 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-lg shadow-lg hover:shadow-blue-500/20 transition-all duration-300"
            >
              <div className="text-4xl mb-4">{card.icon}</div>
              <h3 className="font-semibold text-lg mb-2 text-white">
                {card.title}
              </h3>
              <p className="text-gray-400 text-sm">{card.desc}</p>
            </motion.div>
          ))}
        </motion.div>
      </div>

      {/* Footer */}
      <footer className="relative z-10 mt-24 text-gray-500 text-sm mb-4">
        © {new Date().getFullYear()} NGT Token Platform — Powered by Solana
      </footer>
    </main>
  );
}
