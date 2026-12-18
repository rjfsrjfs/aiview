import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AIView: see your page the way AI does",
  description: "Check how ChatGPT, Claude and Gemini crawlers see a web page.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
