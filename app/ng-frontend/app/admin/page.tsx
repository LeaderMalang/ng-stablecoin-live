// app/admin/page.tsx
"use client";

import { useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import WalletButton from "@/components/WalletButton";
import { PublicKey } from "@solana/web3.js";
import { getProgram } from "@/lib/program";
import {
  setPrice,
  setFeedParams,
  setPause,
  setParams,
  emergencyStop,
  initTreasury,
} from "@/lib/client";
import { adminMintNg, adminBurnNg } from "@/lib/mintBurn";
import { withToast } from "@/lib/withToast";
import toast from "react-hot-toast";
import StatusBar from '@/components/StatusBar';
import PriceEvents from '@/components/PriceEvents';

import FeedWatcher from '@/components/FeedWatcher';
import Image from "next/image";
import Link from "next/link";
export default function AdminPanel() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { publicKey } = wallet;

  // build program only on client after wallet exists
  const program = useMemo(() => {
    if (!publicKey) return null;
    return getProgram(connection, wallet as any);
  }, [connection, wallet, publicKey]);

  // ---- form state
  const [priceMicroUsd, setPriceMicroUsd] = useState("3000000");
  const [confBps, setConfBps] = useState("50");
  const [ema, setEma] = useState("3000000");
  const [minUpdate, setMinUpdate] = useState("30");
  const [maxChangeBps, setMaxChangeBps] = useState("1000");
  const [stalenessLimit, setStalenessLimit] = useState("600");

  const [mintStr, setMintStr] = useState(process.env.NEXT_PUBLIC_MINT || "");
  const [userStr, setUserStr] = useState("");
  const [decimals, setDecimals] = useState("6");
  const [amount, setAmount] = useState("1");
  const [minOut, setMinOut] = useState("0"); // fallback → amount if blank/0

  // prevent double submits per action key
  const [busy, setBusy] = useState<{ [k: string]: boolean }>({});

  const setBusyKey = (k: string, v: boolean) =>
    setBusy((prev) => ({ ...prev, [k]: v }));
  // Stable / treasury form state
  const [stableMintStr, setStableMintStr] = useState("");
  const [stableTreasuryStr, setStableTreasuryStr] = useState("");
  const [spreadBps, setSpreadBps] = useState("50");  // default 0.50%
  const [feeBps, setFeeBps] = useState("10");        // default 0.10%


  // ---- helpers
  const requireReady = () => {
    if (!publicKey) throw new Error("Connect wallet");
    if (!program) throw new Error("Program not ready");
  };

  const safePk = (v: string, label: string) => {
    try {
      return new PublicKey(v.trim());
    } catch {
      throw new Error(`${label}: invalid public key`);
    }
  };

  const toUnits = (v: string, d: number) => {
    if (!isFinite(d) || d < 0 || d > 9) throw new Error("Bad decimals");
    const [i, f = ""] = v.trim().split(".");
    if (!/^\d*$/.test(i) || !/^\d*$/.test(f)) throw new Error("Bad amount");
    return BigInt((i || "0") + (f + "0".repeat(d)).slice(0, d));
  };

  const parseNum = (s: string, label: string) => {
    const n = Number(s);
    if (!Number.isFinite(n)) throw new Error(`${label}: not a number`);
    return n;
  };

  return (
    <main className="min-h-screen w-full bg-gradient-to-br from-[#0f172a] via-[#1e293b] to-[#0f172a] text-white p-6 flex justify-center items-center">
      <div className="max-w-7xl">
        <div className="flex justify-between items-center">
          <Link href="/" className="flex items-center gap-3 group">
            <Image
              src="/brand/ngt-logo.jpg"   // or "/brand/ngt-logo.png"
              alt="NGT"
              width={60}
              height={60}
              priority
              className="rounded-md transition-transform group-hover:scale-105"
            />
            {/* Optional text (kept subtle / removable) */}
            <span className="hidden sm:inline text-xl font-semibold text-white/90">
              Blue Flame Admin
            </span>
          </Link>
          <WalletButton />
        </div>
        {program && (
          <div className="animate-fadeIn">
            <StatusBar program={program} connection={connection} />
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-6">
          <div className="md:col-span-2 space-y-8">


            {/* Pause / Resume */}
            <section className="bg-white/10 backdrop-blur-lg border border-white/20 p-6 rounded-2xl shadow-lg hover:shadow-xl transition">
              <h2 className="text-xl font-semibold mb-4 text-pink-300">Pause / Resume</h2>
              <div className="flex gap-4">
                <button
                  disabled={busy.pauseOn}
                  onClick={async () => {
                    try {
                      requireReady();
                      setBusyKey("pauseOn", true);
                      await withToast(
                        "Pausing",
                        () => setPause(program!, { admin: publicKey!, paused: true }),
                        { connection }
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setBusyKey("pauseOn", false);
                    }
                  }}
                  className={`w-full py-2 cursor-pointer rounded-xl bg-yellow-500 hover:bg-yellow-600 font-medium transition ${busy.pauseOn ? "bg-gray-400" : "bg-yellow-600"
                    }`}
                >
                  Pause
                </button>

                <button
                  disabled={busy.pauseOff}
                  onClick={async () => {
                    try {
                      requireReady();
                      setBusyKey("pauseOff", true);
                      await withToast(
                        "Resuming",
                        () => setPause(program!, { admin: publicKey!, paused: false }),
                        { connection }
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setBusyKey("pauseOff", false);
                    }
                  }}
                  className={`w-full py-2 cursor-pointer rounded-xl bg-green-600 hover:bg-green-700 font-medium transition ${busy.pauseOff ? "bg-gray-400" : "bg-green-600"
                    }`}
                >
                  Resume
                </button>
              </div>
            </section>

            {/* Emergency Stop */}
            <section className="bg-white/10 backdrop-blur-lg border border-white/20 p-6 rounded-2xl shadow-lg hover:shadow-xl transition">
              <h2 className="text-xl font-semibold mb-4 text-red-300">Emergency Stop</h2>
              <div className="flex gap-4">
                <button
                  disabled={busy.emOn}
                  onClick={async () => {
                    try {
                      requireReady();
                      setBusyKey("emOn", true);
                      await withToast(
                        "Emergency STOP ON",
                        () => emergencyStop(program!, { admin: publicKey!, active: true }),
                        { connection }
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setBusyKey("emOn", false);
                    }
                  }}
                  className={`w-full cursor-pointer py-2 rounded-xl bg-red-600 hover:bg-red-700 font-medium transition ${busy.emOn ? "bg-gray-400" : "bg-red-700"
                    }`}
                >
                  STOP
                </button>

                <button
                  disabled={busy.emOff}
                  onClick={async () => {
                    try {
                      requireReady();
                      setBusyKey("emOff", true);
                      await withToast(
                        "Emergency STOP OFF",
                        () => emergencyStop(program!, { admin: publicKey!, active: false }),
                        { connection }
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setBusyKey("emOff", false);
                    }
                  }}
                  className={`w-full cursor-pointer py-2 rounded-xl bg-green-700 hover:bg-green-800 font-medium transition ${busy.emOff ? "bg-gray-400" : "bg-green-700"
                    }`}
                >
                  Resume
                </button>
              </div>
            </section>
            {/* ---- Oracle Parameters ---- */}
            <section className="bg-white/10 backdrop-blur-lg border border-white/20 p-6 rounded-2xl shadow-lg hover:shadow-xl transition">
              <h2 className="text-xl font-semibold mb-4 text-blue-300">Oracle & Feed Parameters</h2>

              {/* Staleness Limit */}
              <div className="space-y-2">
                <label className="block text-sm mb-1 text-gray-200">Staleness Limit (seconds)</label>
                <input
                  className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-indigo-400 outline-none mb-3"
                  value={stalenessLimit}
                  onChange={(e) => setStalenessLimit(e.target.value)}
                  placeholder="600"
                />
                <button
                  disabled={busy.setParams}
                  onClick={async () => {
                    try {
                      requireReady();
                      const st = Number(stalenessLimit);
                      if (!Number.isFinite(st) || st <= 0) throw new Error("Invalid staleness limit");

                      setBusyKey("setParams", true);
                      await withToast(
                        "Updating staleness limit",
                        () => setParams(program!, { admin: publicKey!, stalenessLimit: st }),
                        { connection }
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setBusyKey("setParams", false);
                    }
                  }}
                  className={`w-full cursor-pointer py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 font-medium mb-6 ${busy.setParams ? "bg-gray-400" : "bg-indigo-700"
                    }`}
                >
                  Update Staleness Limit
                </button>
              </div>

              <hr className="my-2" />

              {/* Feed Params */}
              <div className="space-y-2">
                <label className="block text-sm mb-1 text-gray-200">Min Update Interval (seconds)</label>
                <input
                  className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-indigo-400 outline-none mb-3"
                  value={minUpdate}
                  onChange={(e) => setMinUpdate(e.target.value)}
                  placeholder="30"
                />

                <label className="block text-sm mb-1 text-gray-200">Max Change BPS</label>
                <input
                  className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-indigo-400 outline-none mb-3"
                  value={maxChangeBps}
                  onChange={(e) => setMaxChangeBps(e.target.value)}
                  placeholder="1000"
                />

                <button
                  disabled={busy.setFeedParams}
                  onClick={async () => {
                    try {
                      requireReady();

                      const mu = Number(minUpdate);
                      const mc = Number(maxChangeBps);
                      if (!Number.isFinite(mu) || mu < 1) throw new Error("Invalid min update interval");
                      if (!Number.isFinite(mc) || mc < 1) throw new Error("Invalid max change bps");

                      setBusyKey("setFeedParams", true);
                      await withToast(
                        "Updating feed params",
                        () => setFeedParams(program!, {
                          authority: publicKey!,
                          minUpdate: mu,
                          maxChangeBps: mc,
                        }),
                        { connection }
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setBusyKey("setFeedParams", false);
                    }
                  }}
                  className={`w-full cursor-pointer py-2 rounded-xl bg-slate-900 hover:bg-black font-medium ${busy.setFeedParams ? "bg-gray-400" : "bg-slate-800"
                    }`}
                >
                  Update Feed Params
                </button>
              </div>
            </section>

            {/* Admin Mint / Burn */}
            <section className="bg-white/10 backdrop-blur-lg border border-white/20 p-6 rounded-2xl shadow-lg hover:shadow-xl transition">
              <h2 className="text-xl font-semibold mb-4 text-purple-300">Admin Mint / Burn</h2>

              {/* <input
          className="border p-2 w-full"
          value={mintStr}
          onChange={(e) => setMintStr(e.target.value)}
          placeholder="Mint Address"
        /> */}
              <input
                className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-indigo-400 outline-none mb-3"
                value={userStr}
                onChange={(e) => setUserStr(e.target.value)}
                placeholder="User Address (optional)"
              />
              {/* <input
          className="border p-2 w-full"
          value={decimals}
          onChange={(e) => setDecimals(e.target.value)}
          placeholder="Decimals"
        /> */}
              <input
                className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-indigo-400 outline-none mb-3"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Amount (human)"
              />
              {/* <input
          className="border p-2 w-full"
          value={minOut}
          onChange={(e) => setMinOut(e.target.value)}
          placeholder="Min Out (human, blank/0 → equals Amount)"
        /> */}

              <div className="flex gap-4">
                {/* Mint */}
                <button
                  disabled={busy.mint}
                  onClick={async () => {
                    try {
                      requireReady();
                      const mint = safePk(mintStr, "Mint");
                      const user = userStr ? safePk(userStr, "User") : publicKey!;
                      const d = parseNum(decimals, "Decimals");
                      const amt = toUnits(amount, d);
                      const min = (minOut && minOut !== "0") ? toUnits(minOut, d) : amt;

                      setBusyKey("mint", true);
                      await withToast(
                        "Minting",
                        () =>
                          adminMintNg(program!, {
                            admin: publicKey!,
                            user,
                            mint,
                            mmbtuInBaseUnits: amt,
                            minTokensOut: min,
                          }),
                        { connection }
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setBusyKey("mint", false);
                    }
                  }}
                  className={`w-full cursor-pointer py-2 rounded-xl bg-blue-700 hover:bg-blue-800 font-medium ${busy.mint ? "bg-gray-400" : "bg-blue-700"
                    }`}
                >
                  Mint
                </button>

                {/* Burn */}
                <button
                  disabled={busy.burn}
                  onClick={async () => {
                    try {
                      requireReady();
                      const mint = safePk(mintStr, "Mint");
                      const user = userStr ? safePk(userStr, "User") : publicKey!;
                      const d = parseNum(decimals, "Decimals");
                      const amt = toUnits(amount, d);
                      const min = (minOut && minOut !== "0") ? toUnits(minOut, d) : amt;

                      setBusyKey("burn", true);
                      await withToast(
                        "Burning",
                        () =>
                          adminBurnNg(program!, {
                            admin: publicKey!,
                            user,
                            mint,
                            tokensIn: amt,
                            minMmbtuOut: min,
                          }),
                        { connection }
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setBusyKey("burn", false);
                    }
                  }}
                  className={`w-full py-2 cursor-pointer rounded-xl bg-purple-700 hover:bg-purple-800 font-medium ${busy.burn ? "bg-gray-400" : "bg-purple-700"
                    }`}
                >
                  Burn
                </button>
              </div>
            </section>
            {/* Treasury / Market Maker Settings */}
            <section className="bg-white/10 backdrop-blur-lg border border-white/20 p-6 rounded-2xl shadow-lg hover:shadow-xl transition">
              <h2 className="text-xl font-semibold mb-4 text-emerald-300">
                Treasury & Market Maker
              </h2>

              {/* Stable Mint */}
              <div className="space-y-2 mb-3">
                <label className="block text-sm mb-1 text-gray-200">
                  Stable Mint (USDC)
                </label>
                <input
                  className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-emerald-400 outline-none"
                  value={stableMintStr}
                  onChange={(e) => setStableMintStr(e.target.value)}
                  placeholder="USDC mint address"
                />
              </div>

              {/* Stable Treasury ATA */}
              <div className="space-y-2 mb-3">
                <label className="block text-sm mb-1 text-gray-200">
                  Treasury Stable ATA (owned by treasury_auth PDA)
                </label>
                <input
                  className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-emerald-400 outline-none"
                  value={stableTreasuryStr}
                  onChange={(e) => setStableTreasuryStr(e.target.value)}
                  placeholder="Treasury USDC ATA address"
                />
              </div>

              {/* Spread / Fee BPS */}
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm mb-1 text-gray-200">
                    Spread (bps)
                  </label>
                  <input
                    className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-emerald-400 outline-none"
                    value={spreadBps}
                    onChange={(e) => setSpreadBps(e.target.value)}
                    placeholder="50 = 0.50%"
                  />
                </div>
                <div>
                  <label className="block text-sm mb-1 text-gray-200">
                    Fee (bps)
                  </label>
                  <input
                    className="bg-white/15 border border-white/20 rounded-xl p-2 w-full text-white placeholder-gray-300 focus:ring-2 focus:ring-emerald-400 outline-none"
                    value={feeBps}
                    onChange={(e) => setFeeBps(e.target.value)}
                    placeholder="10 = 0.10%"
                  />
                </div>
              </div>

              <button
                disabled={busy.initTreasury}
                onClick={async () => {
                  try {
                    requireReady();

                    const stableMint = safePk(stableMintStr, "Stable Mint");
                    const stableTreasury = safePk(
                      stableTreasuryStr,
                      "Treasury Stable ATA"
                    );

                    const spread = parseNum(spreadBps, "Spread BPS");
                    const fee = parseNum(feeBps, "Fee BPS");

                    if (spread < 0 || spread > 10_000) {
                      throw new Error("Spread BPS must be between 0 and 10000");
                    }
                    if (fee < 0 || fee > 10_000) {
                      throw new Error("Fee BPS must be between 0 and 10000");
                    }

                    setBusyKey("initTreasury", true);
                    await withToast(
                      "Initializing Treasury",
                      () =>
                        initTreasury(program!, {
                          admin: publicKey!,
                          stableMint,
                          stableTreasury,
                          spreadBps: spread,
                          feeBps: fee,
                        }),
                      { connection }
                    );
                  } catch (e) {
                    toast.error(String(e));
                  } finally {
                    setBusyKey("initTreasury", false);
                  }
                }}
                className={`w-full cursor-pointer py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 font-medium ${busy.initTreasury ? "bg-gray-400" : "bg-emerald-600"
                  }`}
              >
                Save Treasury Settings
              </button>

              <p className="mt-3 text-xs text-gray-300">
                This links NG to a USDC treasury owned by the program PDA and
                sets spread + protocol fee used for buy/sell quotes.
              </p>
            </section>

          </div>
          <div className="md:col-span-1">
            {program ? <FeedWatcher program={program} connection={connection} /> : null}
          </div>
        </div>
      </div>
    </main>
  );
}
