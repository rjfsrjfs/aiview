import { Checker } from "@/components/Checker";

export default function Home() {
  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>◎</span>
          <span>AIView</span>
        </div>
        <span className="topbar-note">How ChatGPT, Claude and Gemini see your page</span>
      </header>
      <Checker />
    </main>
  );
}
