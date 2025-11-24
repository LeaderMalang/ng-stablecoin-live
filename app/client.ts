// app/client.ts

import * as anchor from "@coral-xyz/anchor";
import {
  PublicKey,
  Keypair,
  SystemProgram,
 
  sendAndConfirmTransaction,
  Transaction,
} from "@solana/web3.js";


import dotenv from "dotenv";
import fs from "fs";


import {
  ExtensionType,
  getMintLen,
  createInitializeMintInstruction,
  createSetAuthorityInstruction,
  AuthorityType ,
  createInitializeTransferHookInstruction,
  createInitializeMetadataPointerInstruction,
  LENGTH_SIZE, TYPE_SIZE
} from "@solana/spl-token";

import {
  pack,
  createInitializeInstruction,
  
} from "@solana/spl-token-metadata";

dotenv.config();




// === Helper: load or generate mint keypair ===
function loadOrGenerateKeypair(path: string): Keypair {
  if (fs.existsSync(path)) {
    const secret = JSON.parse(fs.readFileSync(path, "utf8"));
    return Keypair.fromSecretKey(new Uint8Array(secret));
  } else {
    const keypair = Keypair.generate();
    fs.writeFileSync(path, JSON.stringify(Array.from(keypair.secretKey)));
    return keypair;
  }
}

// === Setup ===
const PROGRAM_ID = new PublicKey("7gB7fxhjF9mSRzAPFg4RNRyYoEfjSAxGWk9EkJisqqA9");
const provider = anchor.AnchorProvider.env();
anchor.setProvider(provider);

const wallet = provider.wallet as anchor.Wallet;
const connection = provider.connection;



// SPL Token-2022 
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");


// === Load/Create Mint ===
const mint = loadOrGenerateKeypair("mint.json");
console.log("Using mint:", mint.publicKey.toBase58());












(async () => {
  console.log("🚀 Starting script");

  const [AUTH_PDA] = await PublicKey.findProgramAddress(
        [Buffer.from("auth")],
        PROGRAM_ID
      );

  try {


    //Extensions
    const extensions = [
      // ExtensionType.TransferHook,
      ExtensionType.MetadataPointer,
    ];
    const mintLen = getMintLen(extensions);

    // Build metadata object
    const metadata = {
      mint: mint.publicKey,
      name: "BLUE FLAME TOKEN",
      symbol: "NGT",
      uri: "https://raw.githubusercontent.com/EasyEnd/metadata_ng/main/metadata.json",
      additionalMetadata: [],
    };

    // Calculate metadata size
    const metadataSize = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
    const totalSize = mintLen + metadataSize;

    // Calculate lamports for rent exemption
    const mintLamports = await connection.getMinimumBalanceForRentExemption(totalSize);

    // Initialize fee config
   
    const mintTransaction = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: wallet.publicKey,
        newAccountPubkey: mint.publicKey,
        space: mintLen,
        lamports: mintLamports,
        programId: TOKEN_2022_PROGRAM_ID,
      }),
      // 1) set TransferHook -> your program
      // createInitializeTransferHookInstruction(
      //   mint.publicKey,
      //   wallet.publicKey,     // authority that may reconfigure hook program id
      //   PROGRAM_ID,     // program to call for transfers
      //   TOKEN_2022_PROGRAM_ID
      // ),
    
      createInitializeMetadataPointerInstruction(
        mint.publicKey,
        wallet.publicKey,
        mint.publicKey,
        TOKEN_2022_PROGRAM_ID
      ),
      createInitializeMintInstruction(
        mint.publicKey,
        6,
        wallet.publicKey,
        wallet.publicKey,
        TOKEN_2022_PROGRAM_ID
      ),
      createInitializeInstruction({
        programId: TOKEN_2022_PROGRAM_ID,
        mint: mint.publicKey,
        metadata: mint.publicKey,
        name: "BLUE FLAME TOKEN",
        symbol: "NGT",
        uri: "https://raw.githubusercontent.com/EasyEnd/metadata_ng/main/metadata.json",
        mintAuthority: wallet.publicKey,
        updateAuthority: wallet.publicKey,
      }),
      createSetAuthorityInstruction(
        mint.publicKey,
        wallet.publicKey,                    // current authority (signer)
        AuthorityType.MintTokens,
        AUTH_PDA,
        [],
        TOKEN_2022_PROGRAM_ID
        )
    );

    const newTokenTx = await sendAndConfirmTransaction(connection, mintTransaction, [wallet.payer, mint], undefined);
    console.log("New Token Created:", newTokenTx);
    console.log("Mint Address:", mint.publicKey.toBase58());

  }
  catch (error) {
    console.error("Error:", error);

  }

})();
