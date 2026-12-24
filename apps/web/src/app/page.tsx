import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { PRICING_TIERS } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";

export default async function LandingPage() {
  const auth = await getAuthContext();

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* ClipMint-style minimal sticky glass header */}
      <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[#09090b]/80 backdrop-blur-md">
        <div className="mx-auto flex h-[60px] max-w-[1240px] items-center justify-between px-6">
          <Link
            href="/"
            className="group flex items-center gap-2.5 font-display text-[18px] font-semibold tracking-tight text-white"
          >
            <span className="grid h-[22px] w-[22px] place-items-center rounded-[6px] bg-white transition-transform duration-500 group-hover:rotate-90">
              <span className="h-[8px] w-[8px] rounded-[2px] bg-[#53FC18]" />
            </span>
            <span>clipperai</span>
          </Link>

          <div className="flex items-center gap-3">
            {auth ? (
              <Link href="/dashboard" className="cm-go h-10 px-5 text-sm">
                <span>Open studio</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="cm-pill h-10 px-4 text-sm text-zinc-300"
                >
                  Sign in
                </Link>
                <Link href="/register" className="cm-go h-10 px-5 text-sm">
                  <span>Start free</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Editorial Hero (ClipMint structure, Clipper AI dark + Kick green/violet palette) */}
      <section
        className="relative overflow-hidden border-b border-[var(--line)]"
        style={{
          backgroundImage:
            "radial-gradient(640px circle at 68% 28%, rgba(83, 252, 24, 0.10), transparent 60%), radial-gradient(540px circle at 24% 72%, rgba(139, 92, 246, 0.09), transparent 60%)",
        }}
      >
        <div className="mx-auto grid max-w-[1240px] items-center gap-14 px-6 py-20 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:py-28">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--card)] px-3.5 py-1.5 text-xs font-medium text-zinc-300">
              <span className="cm-status-dot" />
              Kick, Twitch, YouTube, Rumble + FLUX.1, Wan 2.2, LTX-Video &amp; Kokoro
            </div>

            <h1 className="font-display text-[clamp(42px,5.6vw,70px)] font-light leading-[1.02] tracking-[-0.045em] text-white">
              Long stream in.
              <br />
              <span className="font-medium">
                Clips that <span className="text-[#53FC18]">hold attention.</span>
              </span>
            </h1>

            <p className="mt-6 max-w-[44ch] text-[17px] leading-relaxed text-[var(--soft)]">
              Drop a recording or paste a Kick, Twitch, or YouTube VOD. Clipper AI finds the highest-catching
              moments, auto-splits facecam &amp; gameplay, drops beat-synced meme videos, and generates
              faceless shorts with open-source FLUX.1, Wan 2.2, LTX-Video &amp; Kokoro-82M.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-y-2 text-[13px] text-[var(--soft)]">
              {["Transcribe", "Catch score", "AI memes", "Reframe", "Generate", "Export"].map(
                (step, idx) => (
                  <span key={step} className="inline-flex items-center">
                    {idx > 0 && <span className="mx-2.5 h-px w-5 bg-[var(--line)]" />}
                    <span className="text-zinc-300">{step}</span>
                  </span>
                )
              )}
            </div>

            <div className="mt-10 flex flex-wrap gap-3">
              <Link
                href={auth ? "/dashboard" : "/register"}
                className="cm-go h-[52px] px-7 text-[15.5px]"
              >
                <span>Open Clipper Studio</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a href="#plans" className="cm-pill h-[52px] px-6 text-[15px]">
                View plans
              </a>
            </div>
          </div>

          {/* Rotating-Beam Showcase Card */}
          <div className="relative rounded-[22px] bg-[var(--card)] p-3 shadow-[0_1px_0_var(--line),0_35px_70px_-30px_rgba(0,0,0,0.75)]">
            <span className="cm-beam" />
            <div className="cm-stage-dots rounded-[14px] p-7">
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  {
                    tag: "AUTO-CLIPPING",
                    title: "Kick, Twitch & YT VODs",
                    desc: "Targeted HLS stream & VOD clipping powered by WhisperX transcription and audio/visual catch scoring.",
                  },
                  {
                    tag: "AI MEME DIRECTOR",
                    title: "Beat-Synced Meme Cutaways",
                    desc: "Vector-matched full cutaways, green-screen chroma overlays, and PiP reactions aligned to speech pauses.",
                  },
                  {
                    tag: "OPEN-SOURCE AI HUB",
                    title: "FLUX.1 · Wan 2.2 · LTX-Video · Kokoro",
                    desc: "Generate 1K/2K artwork, 480p–720p AI B-roll & neural voiceovers, then drop them straight into your Meme Library.",
                  },
                  {
                    tag: "STUDIO EDITOR",
                    title: "Facecam Split + Karaoke Captions",
                    desc: "Draggable 16:9 webcam selector, word-level transcript editing, and cutaway-synced animated captions.",
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-[14px] border border-white/[0.08] bg-zinc-950/80 p-4 backdrop-blur"
                  >
                    <div className="text-[10.5px] font-semibold tracking-wider text-[#53FC18]">
                      {item.tag}
                    </div>
                    <h3 className="mt-1.5 font-display text-[17px] font-medium text-white">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--soft)]">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Plans Section */}
      <section id="plans" className="mx-auto max-w-[1240px] px-6 py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-[clamp(30px,4vw,46px)] font-light tracking-tight text-white">
              Simple minute-based plans
            </h2>
            <p className="mt-2 text-sm text-[var(--soft)]">
              Free Beta open now — every new workspace starts with 60 free minutes.
            </p>
          </div>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {PRICING_TIERS.map((tier) => {
            const featured = tier.id === "streamer_pro";
            return (
              <div
                key={tier.id}
                className={`flex flex-col rounded-[18px] border p-6 ${
                  featured
                    ? "border-[#53FC18]/60 bg-[var(--card)] shadow-2xl shadow-[#53FC18]/5"
                    : "border-[var(--line)] bg-[var(--card)]/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-medium text-white">{tier.name}</h3>
                  {featured && (
                    <span className="rounded-full bg-[#53FC18]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#53FC18]">
                      Popular
                    </span>
                  )}
                </div>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="font-display text-4xl font-light text-white">
                    ${tier.monthlyPriceUsd}
                  </span>
                  <span className="text-sm text-[var(--soft)]">/mo</span>
                </div>
                <ul className="mt-6 flex-1 space-y-2.5 text-[13.5px] text-zinc-300">
                  {tier.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#53FC18]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  href={auth ? "/dashboard" : "/register"}
                  className={`mt-6 h-11 text-sm ${featured ? "cm-go" : "cm-pill"}`}
                >
                  {tier.monthlyPriceUsd === 0 ? "Start free beta" : `Choose ${tier.name}`}
                </Link>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
