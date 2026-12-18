import Link from "next/link";
import { Nav } from "@/components/Nav";
import { Button } from "@/components/ui";

export default function LandingPage() {
  return (
    <div className="min-h-screen">
      <Nav />
      <main className="mx-auto max-w-5xl px-4 py-24 text-center">
        <h1 className="text-5xl font-bold tracking-tight md:text-6xl">
          Connect. Discover. <span className="bg-gradient-to-r from-primary-light to-accent bg-clip-text text-transparent">Experience.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-text-dim">
          VYNK is a global platform for 1:1 video calls — meet new people for free in Social,
          or book private verified sessions.
        </p>
        <div className="mt-10 flex justify-center gap-4">
          <Link href="/register"><Button className="px-8 py-3 text-lg">Get started</Button></Link>
          <Link href="/login"><Button variant="secondary" className="px-8 py-3 text-lg">Log in</Button></Link>
        </div>

        <div className="mt-24 grid gap-6 md:grid-cols-3">
          {[
            { title: "VYNK Social", desc: "Free random video calls, language practice, new friends." },
            { title: "VYNK Private", desc: "Verified adult creators, pay-per-minute private sessions." },
            { title: "Safe by design", desc: "Blocks, reports, moderation, and verification built in." },
          ].map((f) => (
            <div key={f.title} className="rounded-2xl border border-border bg-surface p-6 text-left">
              <h3 className="text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm text-text-dim">{f.desc}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
