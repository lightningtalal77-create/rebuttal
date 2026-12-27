import type { Metadata, Viewport } from "next";
import { Noto_Sans, Noto_Serif_Display } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Noto is drawn to cover every written language, which suits an assembly of all of them.
const sans = Noto_Sans({ subsets: ["latin"], variable: "--font-noto-sans" });
const serif = Noto_Serif_Display({ subsets: ["latin"], variable: "--font-noto-serif" });

export const metadata: Metadata = {
  title: "Rebuttal: debate an AI delegate",
  description:
    "Take the floor. Choose the points, debate an AI delegate, and get feedback on your arguments and your body language.",
};
export const viewport: Viewport = { themeColor: "#042238" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`}>
      <body className="font-sans">
        {children}
        {process.env.NEXT_PUBLIC_MOCK_AI && (
          <p className="fixed right-2 bottom-2 z-50 rounded bg-brass px-2 py-0.5 text-sm font-semibold text-ink">
            Test mode: canned AI answers
          </p>
        )}
      </body>
    </html>
  );
}
