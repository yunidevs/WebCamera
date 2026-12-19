import Link from "next/link";
import Image from "next/image";

const U = (id: string, w = 900) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=70`;

const HERO_MAIN = U("photo-1534528741775-53994a69daeb", 1000);
const HERO_A = U("photo-1529626455594-4ff0802cfb7e", 500);
const HERO_B = U("photo-1517841905240-472988babdf9", 500);

const GALLERY = [
  "photo-1494790108377-be9c29b29330",
  "photo-1544005313-94ddf0286df2",
  "photo-1438761681033-6461ffad8d80",
  "photo-1531746020798-e6953c6e8e04",
  "photo-1524250502761-1ac6f2e30d43",
  "photo-1487412720507-e7ab37603c6f",
  "photo-1524504388940-b1c1722653e1",
  "photo-1507003211169-0a1dd7228f2d",
].map((id) => U(id));

const STEPS = [
  { n: "01", title: "Sign in with Google", desc: "One tap. No forms, no passwords." },
  { n: "02", title: "Answer 3 quick questions", desc: "Alias, who you are, who you want to meet." },
  { n: "03", title: "Meet someone new", desc: "Your camera turns on and the conversation starts." },
];

const BENEFITS = [
  { title: "Real people, live conversations", desc: "Every call is a real 1:1 video conversation — no feeds, no algorithms." },
  { title: "Meet people from around the world", desc: "Users from different countries, cultures and walks of life." },
  { title: "Simple, private and instant", desc: "Random matching, camera and mic controls, and you decide who stays." },
];

function Header() {
  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-bg/70 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Link href="/" className="font-display text-2xl font-semibold tracking-tight">
          VYNK
        </Link>
        <nav className="hidden items-center gap-8 text-sm text-text-dim md:flex">
          <a href="#discover" className="transition hover:text-text">Explore</a>
          <a href="#how" className="transition hover:text-text">How it works</a>
        </nav>
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center rounded-full border border-border px-5 py-2 text-sm font-medium text-text transition hover:border-primary-light/60 hover:text-text"
        >
          Sign in
        </Link>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      {/* soft wine glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[820px] -translate-x-1/2 rounded-full bg-primary/15 blur-[140px]" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-10 sm:px-5 md:grid-cols-[1.05fr_0.95fr] md:gap-12 md:pb-20 md:pt-20">
        <div>
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-surface/60 px-4 py-1.5 text-xs tracking-wide text-text-dim">
            <span className="h-1.5 w-1.5 rounded-full bg-primary-light" />
            Random 1vs1 video chat
          </p>
          <h1 className="font-display text-[clamp(2.2rem,8.5vw,4.5rem)] font-medium leading-[1.05] tracking-tight md:text-6xl">
            Someone interesting is{" "}
            <em className="not-italic text-primary-light">one call away.</em>
          </h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-text-dim">
            Meet real people from around the world through private, instant video
            conversations. No feeds. No small talk scripts. Just you and someone new.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <Link
              href="/register"
              className="rounded-full bg-primary px-8 py-3.5 text-base font-semibold text-white shadow-lg shadow-primary/30 transition hover:bg-primary-light"
            >
              Start Video Chat
            </Link>
            <a
              href="#how"
              className="rounded-full border border-border px-8 py-3.5 text-base font-medium text-text transition hover:border-primary-light/60"
            >
              See how it works
            </a>
          </div>
          <p className="mt-6 text-xs text-text-dim">
            Free to start · No app download · Adults only (18+)
          </p>
        </div>

        {/* photo collage */}
        <div className="relative mx-auto h-[clamp(300px,58vw,420px)] w-full max-w-md md:h-[clamp(400px,36vw,540px)]">
          <div className="absolute right-0 top-0 h-[72%] w-[68%] overflow-hidden rounded-3xl border border-border/70 shadow-2xl shadow-black/50">
            <Image src={HERO_MAIN} alt="Woman smiling during a video call" fill priority className="object-cover" sizes="(max-width: 768px) 70vw, 30vw" />
          </div>
          <div className="absolute bottom-6 left-0 h-[46%] w-[42%] overflow-hidden rounded-2xl border border-border/70 shadow-xl shadow-black/50 transition-transform duration-500 hover:-translate-y-1">
            <Image src={HERO_A} alt="Portrait of a smiling woman" fill className="object-cover" sizes="20vw" />
          </div>
          <div className="absolute bottom-0 right-[16%] h-[34%] w-[30%] overflow-hidden rounded-2xl border border-border/70 shadow-xl shadow-black/50 transition-transform duration-500 hover:translate-y-[-4px]">
            <Image src={HERO_B} alt="Woman looking at camera" fill className="object-cover" sizes="15vw" />
          </div>
        </div>
      </div>
    </section>
  );
}

function Gallery() {
  return (
    <section id="discover" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-5 md:py-16">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium md:text-4xl">Discover</h2>
          <p className="mt-2 text-text-dim">A community of real people, one conversation at a time.</p>
        </div>
        <Link href="/register" className="text-sm font-medium text-primary-light hover:underline">
          Meet someone →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4 md:gap-4">
        {GALLERY.map((src, i) => (
          <Link
            key={src}
            href="/register"
            className={`group relative overflow-hidden rounded-2xl border border-border/60 bg-surface ${
              i % 5 === 0 ? "row-span-2 aspect-[3/4] md:aspect-auto" : "aspect-[3/4]"
            }`}
          >
            <Image
              src={src}
              alt="VYNK community member"
              fill
              loading="lazy"
              sizes="(max-width: 768px) 50vw, 25vw"
              className="object-cover transition duration-700 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent opacity-0 transition duration-500 group-hover:opacity-100" />
            <span className="absolute bottom-3 left-3 translate-y-2 text-sm font-medium text-white opacity-0 transition duration-500 group-hover:translate-y-0 group-hover:opacity-100">
              Start a call
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-20 border-y border-border/50 bg-surface/30">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-5 md:py-20">
        <h2 className="font-display text-3xl font-medium md:text-4xl">How it works</h2>
        <div className="mt-10 grid gap-8 md:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.n} className="border-l border-primary/40 pl-6">
              <span className="font-display text-sm text-primary-light">{s.n}</span>
              <h3 className="mt-2 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text-dim">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Benefits() {
  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-5 md:py-20">
      <div className="grid gap-10 md:grid-cols-3">
        {BENEFITS.map((b) => (
          <div key={b.title}>
            <div className="mb-4 h-px w-10 bg-primary-light/70" />
            <h3 className="text-lg font-semibold">{b.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-text-dim">{b.desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function CtaBand() {
  return (
    <section className="relative overflow-hidden border-t border-border/50">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-primary/10 to-transparent" />
      <div className="relative mx-auto max-w-3xl px-4 py-16 text-center sm:px-5 md:py-24">
        <h2 className="font-display text-4xl font-medium md:text-5xl">
          Your next conversation could <em className="not-italic text-primary-light">surprise you.</em>
        </h2>
        <p className="mt-4 text-text-dim">It takes less than a minute to get started.</p>
        <Link
          href="/register"
          className="mt-8 inline-block rounded-full bg-primary px-10 py-4 text-base font-semibold text-white shadow-lg shadow-primary/30 transition hover:bg-primary-light"
        >
          Meet Someone
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-5 py-10 md:flex-row">
        <div className="flex items-center gap-6 text-sm text-text-dim">
          <Link href="/" className="font-display text-lg font-semibold text-text">VYNK</Link>
          <span className="rounded-full border border-primary/50 px-3 py-0.5 text-xs font-semibold text-primary-light">18+</span>
        </div>
        <nav className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-text-dim">
          <a href="#" className="transition hover:text-text">About VYNK</a>
          <a href="#" className="transition hover:text-text">Terms of Service</a>
          <a href="#" className="transition hover:text-text">Privacy Policy</a>
          <a href="#" className="transition hover:text-text">Community Guidelines</a>
          <a href="#" className="transition hover:text-text">Contact</a>
        </nav>
      </div>
      <p className="pb-6 text-center text-xs text-text-dim">
        VYNK is for adults only. By using VYNK you confirm you are 18 years or older.
      </p>
    </footer>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-[100dvh]">
      <Header />
      <main>
        <Hero />
        <Gallery />
        <HowItWorks />
        <Benefits />
        <CtaBand />
      </main>
      <Footer />
    </div>
  );
}
