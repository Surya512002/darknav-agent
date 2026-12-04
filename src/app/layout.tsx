import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DarkNAV Agent | Pre-IPO & Dark-NAV Intelligence on Base",
  description:
    "Autonomous Pre-IPO & Dark-NAV research, liquidity-guardrails, x402 API, and ERC-8021 non-custodial basket planner for Coinbase B20 tokenized stocks on Base.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#060913] text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
