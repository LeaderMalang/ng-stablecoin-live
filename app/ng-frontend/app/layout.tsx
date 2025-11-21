// app/layout.tsx
'use client';

import './globals.css';
import { ReactNode, useMemo } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-wallets';
import '@solana/wallet-adapter-react-ui/styles.css';
import { Toaster } from 'react-hot-toast';
import SceneBg from '@/components/SceneBg';
export default function RootLayout({ children }: { children: ReactNode }) {
  const endpoint = process.env.NEXT_PUBLIC_RPC || 'https://api.devnet.solana.com';
  const wallets = useMemo(() => [new PhantomWalletAdapter()], []);

  return (
    <html lang="en">
      <body>
        <ConnectionProvider endpoint={endpoint}>
          <WalletProvider wallets={wallets} autoConnect>
            <WalletModalProvider>
               <SceneBg />
              <div className="min-h-screen bg-gray-50 text-gray-900">
                {children}
              </div>
              <Toaster position="top-right" />
            </WalletModalProvider>
          </WalletProvider>
        </ConnectionProvider>
      </body>
    </html>
  );
}
