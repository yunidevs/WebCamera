"use client";

import Link from "next/link";
import Image from "next/image";
import { useT, type TranslationKey } from "@/lib/i18n";
import { LocaleSelect } from "@/components/Nav";
import { Logo as Brand } from "@/components/ui";
import { User } from "lucide-react";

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

const STEP_KEYS: { n: string; title: TranslationKey; desc: TranslationKey }[] = [
  { n: "01", title: "landing.step1Title", desc: "landing.step1Desc" },
  { n: "02", title: "landing.step2Title", desc: "landing.step2Desc" },
  { n: "03", title: "landing.step3Title", desc: "landing.step3Desc" },
];

const BENEFIT_KEYS: { title: TranslationKey; desc: TranslationKey }[] = [
  { title: "landing.benefit1Title", desc: "landing.benefit1Desc" },
  { title: "landing.benefit2Title", desc: "landing.benefit2Desc" },
  { title: "landing.benefit3Title", desc: "landing.benefit3Desc" },
];

function Header() {
  const { t } = useT();
  return (
    <header className="sticky top-0 z-[var(--z-navigation)] border-b border-border/60 bg-bg/88 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Brand />
        <nav className="hidden items-center gap-8 text-sm text-text-dim md:flex">
          <a href="#discover" className="transition hover:text-text">{t("landing.explore")}</a>
          <a href="#how" className="transition hover:text-text">{t("landing.howItWorks")}</a>
        </nav>
        <div className="flex items-center gap-3">
          <LocaleSelect />
          <Link
            href="/login"
            aria-label={t("landing.signin")}
            title={t("landing.signin")}
            className="focus-ring flex h-10 w-10 items-center justify-center rounded-full border border-border-strong text-text transition hover:border-primary-light/50"
          >
            <User size={17} strokeWidth={1.8} />
          </Link>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  const { t } = useT();
  return (
    <section className="relative overflow-hidden">
      <div className="pointer-events-none absolute -top-48 left-1/2 h-[520px] w-[860px] -translate-x-1/2 rounded-full bg-primary/8 blur-[150px]" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-5 pb-20 pt-8 sm:px-6 md:grid-cols-[1.05fr_0.95fr] md:gap-14 md:pb-28 md:pt-20">
        <div>
          <p className="mb-4 inline-flex items-center gap-2.5 rounded-full border border-border bg-surface/70 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-text-dim">
            <span className="h-1.5 w-1.5 rounded-full bg-primary-light" />
            {t("landing.badge")}
          </p>
          <h1 className="font-display text-[clamp(2.6rem,9vw,5rem)] font-medium leading-[1.02] tracking-tight">
            {t("landing.heroTitle1")}{" "}
            <em className="text-primary-light">{t("landing.heroTitle2")}</em>
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-text-dim sm:text-lg">
            {t("landing.heroSub")}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3 sm:justify-start">
            <Link
              href="/register"
              className="focus-ring rounded-xl bg-primary-strong px-6 py-3.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-primary)] transition-all duration-200 hover:bg-primary-strong active:scale-[0.98] sm:px-8 sm:text-base"
            >
              {t("landing.startChat")}
            </Link>
            <a
              href="#how"
              className="focus-ring rounded-xl border border-border-strong px-3 py-3.5 text-sm font-medium text-text transition hover:border-primary-light/50 sm:px-6 sm:text-base"
            >
              {t("landing.howItWorks")}
            </a>
          </div>
          <p className="mt-5 text-xs tracking-wide text-text-faint">
            {t("landing.freeNote")}
          </p>
        </div>

        {/* photo collage — arch hero + offset cards */}
        <div className="relative mx-auto h-[280px] w-full max-w-md sm:h-[clamp(320px,60vw,460px)] md:h-[clamp(420px,38vw,560px)]">
          <div className="absolute right-0 top-0 h-[74%] w-[70%] overflow-hidden rounded-t-[999px] rounded-b-[1.75rem] border border-border/70 shadow-[var(--shadow-lift)]">
            <Image src={HERO_MAIN} alt={t("landing.heroAlt1")} fill priority className="photo-grade object-cover" sizes="(max-width: 768px) 70vw, 32vw" />
          </div>
          <div className="absolute bottom-8 left-0 h-[48%] w-[44%] overflow-hidden rounded-2xl border border-border/70 shadow-xl shadow-black/60 transition-transform duration-500 hover:-translate-y-1.5">
            <Image src={HERO_A} alt={t("landing.heroAlt2")} fill className="photo-grade object-cover" sizes="20vw" />
          </div>
          <div className="absolute bottom-0 right-[14%] h-[36%] w-[32%] overflow-hidden rounded-2xl border border-border/70 shadow-xl shadow-black/60 transition-transform duration-500 hover:-translate-y-1">
            <Image src={HERO_B} alt={t("landing.heroAlt3")} fill className="photo-grade object-cover" sizes="16vw" />
          </div>
        </div>
      </div>
    </section>
  );
}

function Gallery() {
  const { t } = useT();
  return (
    <section id="discover" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-16 sm:px-6 md:py-20">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-4xl font-medium md:text-5xl">{t("landing.galleryTitle")}</h2>
          <p className="mt-3 max-w-md text-text-dim">{t("landing.gallerySub")}</p>
        </div>
        <Link href="/register" className="focus-ring rounded-full text-sm font-semibold text-primary-light transition hover:text-text">
          {t("landing.meetSomeone")}
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {GALLERY.map((src, i) => (
          <Link
            key={src}
            href="/register"
            className={`focus-ring group relative overflow-hidden rounded-3xl border border-border/60 bg-surface transition-all duration-300 hover:-translate-y-1 hover:border-primary-light/40 hover:shadow-[var(--shadow-lift)] ${
              i % 5 === 0 ? "row-span-2 aspect-[3/4] md:aspect-auto" : "aspect-[3/4]"
            }`}
          >
            <Image
              src={src}
              alt={t("landing.galleryAlt")}
              fill
              loading="lazy"
              sizes="(max-width: 768px) 50vw, 25vw"
              className="photo-grade object-cover transition-transform duration-700 ease-out group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
            <span className="absolute bottom-3.5 left-3.5 translate-y-2 rounded-full bg-white/12 px-4 py-1.5 text-[13px] font-semibold text-white opacity-0 ring-1 ring-white/25 backdrop-blur-md transition-all duration-500 group-hover:translate-y-0 group-hover:opacity-100">
              {t("landing.startCall")}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  const { t } = useT();
  return (
    <section id="how" className="scroll-mt-24 border-y border-border/50 bg-surface/40">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 md:py-24">
        <div className="max-w-xl">
          <h2 className="font-display text-4xl font-medium md:text-5xl">{t("landing.howItWorks")}</h2>
          <p className="mt-3 text-text-dim">{t("landing.howSub")}</p>
        </div>
        <div className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
          {STEP_KEYS.map((s) => (
            <div key={s.n} className="group border-t border-border-strong pt-6 transition-colors hover:border-primary-light/50">
              <span className="font-display text-sm font-semibold text-primary-light">{s.n}</span>
              <h3 className="mt-3 text-lg font-semibold">{t(s.title)}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text-dim">{t(s.desc)}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Benefits() {
  const { t } = useT();
  return (
    <section className="mx-auto max-w-6xl px-5 py-16 sm:px-6 md:py-20">
      <div className="grid gap-10 md:grid-cols-3 md:gap-8">
        {BENEFIT_KEYS.map((b) => (
          <div key={b.title} className="border-l border-primary/40 pl-6">
            <h3 className="font-display text-xl font-medium">{t(b.title)}</h3>
            <p className="mt-2.5 text-sm leading-relaxed text-text-dim">{t(b.desc)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function CtaBand() {
  const { t } = useT();
  return (
    <section className="relative overflow-hidden border-t border-border/50">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(83,109,255,0.1),transparent_65%)]" />
      <div className="relative mx-auto max-w-3xl px-5 py-20 text-center sm:px-6 md:py-28">
        <p className="mb-5 text-[11px] font-semibold uppercase tracking-[0.22em] text-primary-light">ProMeetHub</p>
        <h2 className="font-display text-4xl font-medium leading-tight md:text-6xl">
          {t("landing.ctaTitle1")} <em className="text-primary-light">{t("landing.ctaTitle2")}</em>
        </h2>
        <p className="mx-auto mt-5 max-w-md text-text-dim">{t("landing.ctaSub")}</p>
        <Link
          href="/register"
          className="focus-ring mt-9 inline-block rounded-xl bg-primary-strong px-10 py-4 text-base font-semibold text-white shadow-[var(--shadow-glow-primary)] transition-all duration-200 hover:bg-primary-strong active:scale-[0.98]"
        >
          {t("landing.meetSomeoneCta")}
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  const { t } = useT();
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-5 py-10 md:flex-row">
        <div className="flex items-center gap-6 text-sm text-text-dim">
          <Brand />
          <span className="rounded-full border border-primary/50 px-3 py-0.5 text-[11px] font-semibold tracking-wide text-primary-light">18+</span>
        </div>
        <nav className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-text-dim">
          <a href="#" className="transition hover:text-text">{t("landing.footerAbout")}</a>
          <a href="#" className="transition hover:text-text">{t("landing.footerTerms")}</a>
          <a href="#" className="transition hover:text-text">{t("landing.footerPrivacy")}</a>
          <a href="#" className="transition hover:text-text">{t("landing.footerGuidelines")}</a>
          <a href="#" className="transition hover:text-text">{t("landing.footerContact")}</a>
        </nav>
      </div>
      <p className="pb-6 text-center text-xs text-text-faint">
        {t("landing.footerLegal")}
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
