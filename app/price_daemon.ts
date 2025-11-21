import "dotenv/config";
import fs from "fs";
import path from "path";
import { Connection, PublicKey, Keypair,SystemProgram } from "@solana/web3.js";
import { AnchorProvider, Program, Wallet } from "@coral-xyz/anchor";
import BN from "bn.js";

// ---------- ENV ----------
const RPC_URL      = process.env.RPC_URL || "https://api.devnet.solana.com";
const WALLET_PATH  = process.env.WALLET_PATH || `${process.env.HOME}/.config/solana/id.json`;
const PROGRAM_ID   = new PublicKey(process.env.PROGRAM_ID!);
const NG_API_URL   = process.env.NG_API_URL!;
const NG_API_KEY   = process.env.NG_API_KEY || "";

// Telegram (optional)
const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const TG_CHAT  = process.env.TELEGRAM_CHAT_ID || "";

// Tuning
const INTERVAL_MS = Number(process.env.INTERVAL_MS || 60_000);
const CONF_BPS    = Number(process.env.CONF_BPS || 15);

// ---------- IDL ----------
const idlJson = JSON.parse(fs.readFileSync("./target/idl/ng_price.json", "utf8"));
type NgPrice = typeof idlJson;

// ---------- Provider / Program ----------
const secret = Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_PATH, "utf8")));
const payer  = Keypair.fromSecretKey(secret);
const wallet = new Wallet(payer);
const connection = new Connection(RPC_URL, "confirmed");
const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
const program  = new Program(idlJson as any, provider);

// PDAs
const FEED_SEED = Buffer.from("ng_feed");
const [FEED_PDA] = PublicKey.findProgramAddressSync([FEED_SEED], PROGRAM_ID);

// ---------- Logging ----------
const LOG_DIR = path.resolve("logs");
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR);
const logFile = () => path.join(LOG_DIR, `price_${new Date().toISOString().slice(0,10)}.log`);
const log = (m: string) => {
  const L = `[${new Date().toISOString()}] ${m}\n`;
  fs.appendFileSync(logFile(), L);
  console.log(L.trim());
};

// ---------- Telegram ----------
async function sendTelegram(text: string) {
  if (!TG_TOKEN || !TG_CHAT) return;
  try {
    const url = `https://api.telegram.org/bot${TG_TOKEN}/sendMessage`;
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json"},
      body: JSON.stringify({ chat_id: TG_CHAT, text })
    });
    log(`📩 Telegram sent: ${text}`);
  } catch (e: any) {
    log(`⚠️ Telegram failed: ${e?.message || e}`);
  }
}

// ---------- Helpers ----------
function usdToMicro(usd: number): BN {
  // Your program comment says micro-USD → 1e6
  // $3.60 → 3_600_000
  const v = Math.round(usd * 1e6);
  return new BN(v);
}

// Initialize feed once if missing
async function ensureFeed() {
  try {
    await (program.account as any).priceFeed.fetch(FEED_PDA);
    return; // exists
  } catch {
    // decimals, min_update_secs, max_change_bps
    const tx = await (program.methods as any)
      .initFeed(6, 60, 500)
      .accounts({
        feed: FEED_PDA,
        authority: wallet.publicKey,
        payer: wallet.publicKey,
        systemProgram: SystemProgram.programId // replaced below with actual System ID
      })
      .rpc()
      .catch(() => null);

    if (!tx) {
      // anchor needs real SystemProgram id
      const tx2 = await (program.methods as any)
        .initFeed(6, 60, 500)
        .accounts({
          feed: FEED_PDA,
          authority: wallet.publicKey,
          payer: wallet.publicKey,
          systemProgram: SystemProgram.programId ,
        })
        .rpc();
      log(`✅ initFeed tx: ${tx2}`);
    } else {
      log(`✅ initFeed tx: ${tx}`);
    }
  }
}

async function chainNowUnix(): Promise<number> {
  const slot = await connection.getSlot("finalized");
  const t = await connection.getBlockTime(slot);
  if (t == null) throw new Error("chain time unavailable");
  return t;
}

// ---------- Main updater ----------
let fails = 0;

async function updateOnce() {
  try {
    // 1) Fetch price
    const res = await fetch(NG_API_URL, {
      headers: NG_API_KEY ? { "X-Api-Key": NG_API_KEY } : undefined,
    });
    if (!res.ok) throw new Error(`API ${res.status}`);
    const data: any = await res.json();

    // API-Ninjas: { commodity: "natural_gas", price: 3.46, timestamp: ... } OR array
    const priceUsd = Array.isArray(data) ? Number(data[0]?.price) : Number(data?.price);
    //const priceUsd=Number(36000000)/1e6; // $3.60 fixed price for NG
    if (!Number.isFinite(priceUsd)) throw new Error("Bad price payload");
    const priceMicro = usdToMicro(priceUsd);
    const ema = priceMicro; // simple first-pass EMA

    // 2) On-chain time + setPrice
    // const now = await chainNowUnix();


    const feed = await (program.account as any).priceFeed.fetch(FEED_PDA);

    // const slot = await connection.getSlot("finalized");
    const chainNow = await chainNowUnix();
    

    const nextOk = Number(feed.lastUpdateUnix) + Number(feed.minUpdateIntervalSecs);
    const delayMs = Math.max(0, (nextOk - chainNow) * 1000);

    if (delayMs > 0) {
      // add a small buffer so equality never fails
      console.log(`⏳ waiting ${delayMs}ms until nextOk=${nextOk} (now=${chainNow})`);
      await new Promise(r => setTimeout(r, delayMs + 1500));
    }
    const tx = await (program.methods as any)
      .setPrice(new BN(chainNow+1), priceMicro, CONF_BPS, ema)
      .accounts({
        feed: FEED_PDA,
        authority: wallet.publicKey,
      })
      .rpc();

    log(`✅ setPrice → $${priceUsd.toFixed(4)} | micro=${priceMicro.toString()} | tx=${tx}`);
    await sendTelegram(`✅ NG price daemon: setPrice → $${priceUsd.toFixed(4)} | micro=${priceMicro.toString()} | tx=${tx}`);
    fails = 0;
  } catch (e: any) {
    fails++;
    log(`⚠️ update failed (${fails}): ${e?.message || e}`);
    if (fails === 3) {
      await sendTelegram("🚨 NG price daemon: 3 consecutive failures.");
    }
  }
}

async function main() {
  log(`🔄 NG price daemon started (program=${PROGRAM_ID.toBase58()}, feed=${FEED_PDA.toBase58()})`);
  await ensureFeed();
  await updateOnce();
  setInterval(updateOnce, INTERVAL_MS);
}

main().catch((e) => {
  log(`Fatal: ${e?.message || e}`);
  process.exit(1);
});
