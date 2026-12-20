import { useState, useRef, useEffect } from "react";
import { Shield, Zap, ChevronRight, AlertTriangle, CheckCircle2, Activity, Store, ArrowRight, Users, ClipboardCheck, DollarSign, Play } from "lucide-react";
import { Link } from "react-router-dom";
import DiagnosticWizard from "@/components/diagnostic-wizard/DiagnosticWizard";
import SEO from "@/components/SEO";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import heroShop from "@/assets/hero-shop.jpg";

const mockCauses: { name: string; probability: number; costLow: number | null; costHigh: number | null; difficulty: string }[] = [
  { name: "Dead Battery", probability: 0.78, costLow: null, costHigh: null, difficulty: "easy" },
  { name: "Alternator Failure", probability: 0.15, costLow: 445, costHigh: 940, difficulty: "professional_only" },
  { name: "Starter Motor", probability: 0.04, costLow: 395, costHigh: 840, difficulty: "professional_only" },
];

const difficultyColors: Record<string, string> = {
  easy: "text-emerald-400 bg-emerald-400/10 border-emerald-400/30",
  moderate: "text-amber-400 bg-amber-400/10 border-amber-400/30",
  professional_only: "text-red-400 bg-red-400/10 border-red-400/30",
};

const difficultyLabels: Record<string, string> = {
  easy: "DIY Friendly",
  moderate: "Intermediate",
  professional_only: "Shop Required",
};

const FONT = "'Plus Jakarta Sans', 'DM Sans', sans-serif";
const MONO = "'IBM Plex Mono', monospace";

const CLIP_VIDEO_ID = "9PjPn3zmue8";
const CLIP_TITLE = "When Your Car Won't Start | Wrenchli";
const CLIP_CHANNEL_URL = "https://www.youtube.com/@Wrenchli";

/**
 * Facade embed of the Moment 1 driver clip (approved Nov 29, 2026 —
 * one homepage embed only). The static page carries only YouTube's
 * poster image and a play button: no YouTube iframe or script loads
 * until the visitor clicks, so the embed adds no page-speed cost.
 * The click swaps in the player with autoplay on (sound on,
 * user-initiated). Plays count on the @Wrenchli channel; nothing is
 * re-hosted.
 */
function MomentClipEmbed() {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="mx-auto w-full" style={{ maxWidth: "340px" }}>
      <div
        className="relative w-full overflow-hidden rounded-xl"
        style={{ aspectRatio: "9 / 16", background: "#0F1117", border: "1px solid #E0DDD8" }}
      >
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${CLIP_VIDEO_ID}?autoplay=1&rel=0`}
            title={CLIP_TITLE}
            className="absolute inset-0 h-full w-full"
            style={{ border: 0 }}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label={`Play video: ${CLIP_TITLE}`}
            className="absolute inset-0 block h-full w-full cursor-pointer"
            style={{ background: "none", border: 0, padding: 0 }}
          >
            <img
              src={`https://i.ytimg.com/vi/${CLIP_VIDEO_ID}/oardefault.jpg`}
              alt={CLIP_TITLE}
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <span className="absolute inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.25)" }}>
              <span className="flex h-16 w-16 items-center justify-center rounded-full shadow-lg" style={{ background: "#E07B39" }}>
                <Play className="ml-1 h-7 w-7 fill-white text-white" />
              </span>
            </span>
          </button>
        )}
      </div>
      <p className="mt-3 text-center text-sm font-medium" style={{ color: "#1A1D27" }}>
        {CLIP_TITLE}
      </p>
      <p className="mt-1 text-center text-sm">
        <a href={CLIP_CHANNEL_URL} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: "#E07B39" }}>
          Watch more on the @Wrenchli YouTube channel
        </a>
      </p>
    </div>
  );
}

export default function DesignPreview() {
  // Pipeline is now a static visual — no state needed
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    const original = link?.href;
    if (link) link.href = "/favicon-dark.png";
    return () => {
      if (link && original) link.href = original;
    };
  }, []);

  const scrollToChat = () => {
    chatRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen" style={{ fontFamily: FONT }}>
      {/* The homepage previously declared no title/description/canonical,
          so its static HTML carried an empty <title> (front-door fix 1)
          and no canonical (fix 4). Title and description are the site's
          established strings (shell template title, App default meta). */}
      <SEO
        title="Free Vehicle Symptom Assessment | Wrenchli"
        description="Describe your car symptom in plain English — get a free instant assessment of likely causes, cost ranges, and exactly what to ask your shop. Free, no account required."
        path="/"
      />

      {/* Nav — shared site header (same navigation model as every other
          page; this page previously rendered a reduced custom nav, R-30) */}
      <Navbar />

      {/* ── HERO with cinematic video background ── */}
      <section className="relative overflow-hidden" style={{ minHeight: "100vh" }}>
        {/* Static hero image */}
        <div
          className="absolute inset-0 z-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${heroShop})` }}
        />
        {/* Dark overlay for text legibility */}
        <div className="absolute inset-0 z-[1]" style={{ background: "rgba(0,0,0,0.50)" }} />

        {/* Hero content */}
        <div className="relative z-[2] px-6 py-20 max-w-4xl mx-auto text-center flex flex-col items-center justify-center" style={{ minHeight: "calc(100vh - 120px)" }}>
          <h1 className="text-4xl md:text-6xl font-bold tracking-tight leading-tight" style={{ color: "#FFFFFF" }}>
            Vehicle Repair.<br />
            <span style={{ color: "#E07B39" }}>Finally Fixed.</span>
          </h1>
          <p className="mt-6 text-lg max-w-2xl mx-auto leading-relaxed" style={{ color: "rgba(255,255,255,0.7)" }}>
            <span className="font-semibold" style={{ color: "#FFFFFF" }}>Free, instant symptom assessment.</span>{" "}
            Describe what's wrong and get a structured report with likelihood scores,
            cost estimates, and exactly what to ask your shop.
          </p>
          <div className="mt-10">
            <button
              onClick={scrollToChat}
              className="px-8 py-3.5 rounded-lg font-semibold text-base flex items-center justify-center gap-2 mx-auto"
              style={{ background: "#E07B39", color: "#0F1117" }}
            >
              Start Free Assessment <ChevronRight className="h-5 w-5" />
            </button>
          </div>
          {/* Trust badges */}
          <div className="mt-10 flex flex-wrap justify-center gap-6 text-sm" style={{ color: "rgba(255,255,255,0.55)" }}>
            {["Assessment always free", "No account required", "Results in under 60 seconds"].map(t => (
              <span key={t} className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" style={{ color: "#E07B39" }} />
                {t}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ── Everything below hero: warm light background ── */}
      <div style={{ background: "#F8F8F6", color: "#1A1D27" }}>

        {/* Pipeline stages — static visual showing the assessment flow */}
        <section className="px-6 pt-12 pb-6 max-w-5xl mx-auto">
          <p className="text-center text-sm mb-5" style={{ color: "#6B7280" }}>
            How it works — 4 simple steps
          </p>
          <div className="flex items-center justify-center gap-0 mb-8 flex-wrap">
            {["Vehicle", "Symptoms", "Assessment", "Plan"].map((label, i) => (
              <div key={label} className="flex items-center">
                <div className="flex items-center gap-2">
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold"
                    style={{
                      background: "#E07B39",
                      color: "#FFFFFF",
                    }}
                  >
                    {i + 1}
                  </span>
                  <span
                    className="text-xs font-medium"
                    style={{ fontFamily: MONO, color: "#1A1D27" }}
                  >
                    {label}
                  </span>
                </div>
                {i < 3 && (
                  <ChevronRight className="h-4 w-4 mx-3 shrink-0" style={{ color: "#D1CFC9" }} />
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Moment 1 driver clip — facade embed directly under the
            steps, above the live assessment (approved Nov 29, 2026) */}
        <section className="px-6 pt-2 pb-10 max-w-5xl mx-auto">
          <p className="text-center text-sm mb-5" style={{ color: "#6B7280" }}>
            See the assessment in action — 70 seconds
          </p>
          <MomentClipEmbed />
        </section>

        {/* Live Assessment + Sample Report */}
        <section id="quote" ref={chatRef} className="px-6 pb-20 max-w-5xl mx-auto">
          <div className="grid md:grid-cols-5 gap-6">
            {/* Left: LIVE Assessment Wizard */}
            <div className="md:col-span-3">
              <div className="text-xs mb-4 px-1" style={{ fontFamily: MONO, color: "#E07B39" }}>
                LIVE ASSESSMENT — TRY IT NOW
              </div>
              <DiagnosticWizard />
            </div>

            {/* Right: Sample Repair Likelihood Report */}
            <div className="md:col-span-2 rounded-xl p-6" style={{ background: "#FFFFFF", border: "1px solid #E0DDD8" }}>
              <div className="flex items-center justify-between mb-6">
                <div className="text-xs" style={{ fontFamily: MONO, color: "#E07B39" }}>SAMPLE REPAIR LIKELIHOOD REPORT</div>
                <div className="flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold" style={{ background: "#FEF3E2", border: "1px solid #E07B39", color: "#E07B39" }}>
                  <AlertTriangle className="h-3 w-3" /> SCHEDULE SOON
                </div>
              </div>

              {/* Vehicle card */}
              <div className="rounded-lg p-4 mb-6 flex items-center gap-4" style={{ background: "#F8F8F6", border: "1px solid #E0DDD8" }}>
                <div className="h-10 w-10 rounded-lg flex items-center justify-center" style={{ background: "#E0DDD8" }}>
                  <span className="text-lg">🚗</span>
                </div>
                <div>
                  <div className="font-semibold text-sm" style={{ color: "#1A1D27" }}>2019 Honda Civic LX</div>
                  <div className="text-xs" style={{ color: "#6B7280" }}>67,200 mi · No VIN provided</div>
                </div>
                <div className="ml-auto text-xs px-2 py-1 rounded" style={{ fontFamily: MONO, background: "#DCFCE7", color: "#16A34A" }}>
                  HIGH CONFIDENCE
                </div>
              </div>

              {/* Causes */}
              <div className="space-y-3">
                {mockCauses.map((cause) => (
                  <div key={cause.name} className="rounded-lg p-4" style={{ background: "#F8F8F6", border: "1px solid #E0DDD8" }}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-semibold text-sm" style={{ color: "#1A1D27" }}>{cause.name}</span>
                      <span className={`text-xs px-2 py-0.5 rounded border ${difficultyColors[cause.difficulty]}`}>
                        {difficultyLabels[cause.difficulty]}
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden mb-2" style={{ background: "#E0DDD8" }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${cause.probability * 100}%`, background: "#E07B39" }}
                      />
                    </div>
                    <div className="flex justify-between text-xs" style={{ fontFamily: MONO, color: "#6B7280" }}>
                      <span>{Math.round(cause.probability * 100)}% likely</span>
                      {cause.costLow !== null && cause.costHigh !== null ? (
                        <span>${cause.costLow}–${cause.costHigh}</span>
                      ) : (
                        <span>Not published yet</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <p className="mt-3 text-xs" style={{ color: "#6B7280" }}>
                Ranges span independent shops using quality aftermarket parts at the low end to dealership service departments using factory parts at the high end.
              </p>

              {/* Mechanic questions */}
              <div className="mt-6 rounded-lg p-4" style={{ background: "#F8F8F6", border: "1px solid #E0DDD8" }}>
                <div className="text-xs mb-3" style={{ fontFamily: MONO, color: "#E07B39" }}>QUESTIONS FOR YOUR MECHANIC</div>
                <ul className="space-y-2 text-sm" style={{ color: "#4B5563" }}>
                  <li className="flex items-start gap-2">
                    <ChevronRight className="h-4 w-4 mt-0.5 shrink-0" style={{ color: "#E07B39" }} />
                    "Can you test the battery voltage before and after charging?"
                  </li>
                  <li className="flex items-start gap-2">
                    <ChevronRight className="h-4 w-4 mt-0.5 shrink-0" style={{ color: "#E07B39" }} />
                    "Is the alternator output above 13.5V with the engine running?"
                  </li>
                  <li className="flex items-start gap-2">
                    <ChevronRight className="h-4 w-4 mt-0.5 shrink-0" style={{ color: "#E07B39" }} />
                    "How old is the current battery, and is it still under warranty?"
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Mobility for All */}
        <section className="px-6 py-16" style={{ background: "#FFFFFF", borderTop: "1px solid #E0DDD8" }}>
          <div className="max-w-5xl mx-auto">
            <div className="text-center">
              <div className="text-xs mb-3" style={{ fontFamily: MONO, color: "#E07B39" }}>MOBILITY FOR ALL</div>
              <h2 className="text-3xl md:text-4xl font-bold" style={{ color: "#1A1D27" }}>
                Mobility for All means the whole life of owning a car
              </h2>
              <p className="mt-4 text-base leading-relaxed max-w-3xl mx-auto" style={{ color: "#4B5563" }}>
                Wrenchli helps you understand the big decisions that come with owning a car, from the first strange noise to the day you buy the next one, so you can decide with clear facts instead of pressure.
              </p>
              <p className="mt-4 text-base leading-relaxed max-w-3xl mx-auto" style={{ color: "#4B5563" }}>
                Owning a car is a series of moments. Wrenchli holds the whole map so you only have to carry the one you are in.
              </p>
            </div>

            <ol className="mt-10 space-y-6 max-w-3xl mx-auto">
              <li>
                <p className="leading-relaxed" style={{ color: "#4B5563" }}>
                  <strong style={{ color: "#1A1D27" }}>&ldquo;Something is wrong with my car.&rdquo;</strong>{" "}
                  What it likely is, how urgent it is, what it should cost, and what to ask the mechanic.{" "}
                  <em style={{ color: "#6B7280" }}>Available now: the free assessment.</em>
                </p>
              </li>
              <li>
                <p className="leading-relaxed" style={{ color: "#4B5563" }}>
                  <strong style={{ color: "#1A1D27" }}>&ldquo;Is this repair worth it for this car?&rdquo;</strong>{" "}
                  The repair cost set against what the car is worth, with the source and date shown, never a verdict.{" "}
                  <em style={{ color: "#6B7280" }}>In the works.</em>
                </p>
              </li>
              <li>
                <p className="leading-relaxed" style={{ color: "#4B5563" }}>
                  <strong style={{ color: "#1A1D27" }}>&ldquo;Fix it, or is it time for a different car?&rdquo;</strong>{" "}
                  If you decide not to repair, your real options for this car and what each one pays.{" "}
                  <em style={{ color: "#6B7280" }}>In the works.</em>
                </p>
              </li>
              <li>
                <p className="leading-relaxed" style={{ color: "#4B5563" }}>
                  <strong style={{ color: "#1A1D27" }}>&ldquo;How will I pay for this?&rdquo;</strong>{" "}
                  Cash, card, or a payment plan, and what each truly costs in full.{" "}
                  <em style={{ color: "#6B7280" }}>
                    The <Link to="/financing" className="underline">financing page</Link> is live; payment options are being built.
                  </em>
                </p>
              </li>
              <li>
                <p className="leading-relaxed" style={{ color: "#4B5563" }}>
                  <strong style={{ color: "#1A1D27" }}>&ldquo;How do I get around while my car is down?&rdquo;</strong>{" "}
                  Rides, rentals, and transit matched to how long the car is out and what each costs.{" "}
                  <em style={{ color: "#6B7280" }}>Available now, inside your assessment.</em>
                </p>
              </li>
              <li>
                <p className="leading-relaxed" style={{ color: "#4B5563" }}>
                  <strong style={{ color: "#1A1D27" }}>&ldquo;What is my car worth, and where do I stand?&rdquo;</strong>{" "}
                  Your car's value against what you owe, watched over time instead of discovered in a crisis.{" "}
                  <em style={{ color: "#6B7280" }}>In the works, in My Garage.</em>
                </p>
              </li>
              <li>
                <p className="leading-relaxed" style={{ color: "#4B5563" }}>
                  <strong style={{ color: "#1A1D27" }}>&ldquo;What will the next car really cost me?&rdquo;</strong>{" "}
                  Insurance, fuel, upkeep, and lost value, not just the payment.{" "}
                  <em style={{ color: "#6B7280" }}>In the works.</em>
                </p>
              </li>
            </ol>

            <p className="mt-10 text-center leading-relaxed" style={{ color: "#4B5563" }}>
              Wherever you are on the list, start with the moment you are in.{" "}
              <strong style={{ color: "#1A1D27" }}>Know before you owe.</strong>
            </p>
          </div>
        </section>

        {/* Value props */}
        <section className="px-6 py-16" style={{ background: "#F0EFEC" }}>
          <div className="max-w-5xl mx-auto grid md:grid-cols-3 gap-6">
            {[
              { icon: Shield, title: "Transparent Pricing", desc: "See real cost ranges before you visit a shop. No surprises." },
              { icon: Zap, title: "Instant Assessment", desc: "Structured symptom assessment in seconds, with confidence-scored likely causes." },
              { icon: Activity, title: "Accuracy by Design", desc: "Every range shows its basis, and outcome reports from the pilot will be checked against what we predicted." },
            ].map((v) => (
              <div key={v.title} className="rounded-xl p-6" style={{ background: "#FFFFFF", border: "1px solid #E0DDD8" }}>
                <div className="h-10 w-10 rounded-lg flex items-center justify-center mb-4" style={{ background: "#FEF3E2" }}>
                  <v.icon className="h-5 w-5" style={{ color: "#E07B39" }} />
                </div>
                <h3 className="font-semibold mb-2" style={{ color: "#1A1D27" }}>{v.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: "#6B7280" }}>{v.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Common problems, plain-language guides */}
        <section className="px-6 py-12" style={{ background: "#F8F8F6" }}>
          <div className="max-w-5xl mx-auto text-center">
            <div className="text-xs mb-3" style={{ fontFamily: MONO, color: "#E07B39" }}>COMMON PROBLEMS</div>
            <p className="text-base leading-relaxed" style={{ color: "#4B5563" }}>
              Start with the problem drivers ask about most:{" "}
              <Link to="/blog/car-wont-start-clicking-noise" className="font-semibold underline" style={{ color: "#E07B39" }}>
                car won't start, clicking noise
              </Link>
              . Our guide covers what the clicking means, what to check first, and what each fix costs.
            </p>
          </div>
        </section>

        {/* ── For Shops Section ── */}
        <section id="for-shops" className="px-6 py-20" style={{ background: "#F8F8F6", borderTop: "1px solid #E0DDD8" }}>
          <div className="max-w-4xl mx-auto text-center">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium mb-6" style={{ background: "#FFFFFF", border: "1px solid #E0DDD8", color: "#E07B39" }}>
              <Store className="h-3 w-3" />
              For Repair Shops
            </div>
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight mb-4" style={{ color: "#1A1D27" }}>
              Shop partner program<br />
              <span style={{ color: "#E07B39" }}>now onboarding nationally.</span>
            </h2>
            <p className="text-lg max-w-2xl mx-auto leading-relaxed mb-12" style={{ color: "#6B7280" }}>
              Wrenchli's free symptom assessment is available nationally.
              Our free referral pilot for repair shops is also open nationally — independent shops and dealership service departments are welcome on the same terms — free for each shop until it completes its first five referred repairs, with referrals available wherever participating shops have joined.
            </p>

            <div className="grid sm:grid-cols-3 gap-6 text-left">
              {[
                {
                  icon: Users,
                  title: "Program Status",
                  desc: "Now onboarding — the free referral pilot for independent shops and dealership service departments is open nationally, free until each shop completes its first five referred repairs.",
                },
                {
                  icon: ClipboardCheck,
                  title: "Assessment Reports",
                  desc: "Drivers can bring their structured report, vehicle details, and cost expectations to any qualified mechanic.",
                },
                {
                  icon: DollarSign,
                  title: "Future Updates",
                  desc: "Shop partnerships are onboarding now — program details are on the For Shops page.",
                },
              ].map((b) => (
                <div key={b.title} className="rounded-xl p-6" style={{ background: "#FFFFFF", border: "1px solid #E0DDD8" }}>
                  <div className="h-10 w-10 rounded-lg flex items-center justify-center mb-4" style={{ background: "#FEF3E2" }}>
                    <b.icon className="h-5 w-5" style={{ color: "#E07B39" }} />
                  </div>
                  <h3 className="font-semibold mb-2" style={{ color: "#1A1D27" }}>{b.title}</h3>
                  <p className="text-sm leading-relaxed" style={{ color: "#6B7280" }}>{b.desc}</p>
                </div>
              ))}
            </div>

            {/* What a Wrenchli assessment includes */}
            <div className="mt-12 rounded-xl p-6 text-left" style={{ background: "#FFFFFF", border: "1px solid #E0DDD8" }}>
              <div className="text-xs mb-4" style={{ fontFamily: MONO, color: "#E07B39" }}>WHAT A WRENCHLI ASSESSMENT INCLUDES</div>
              <div className="grid sm:grid-cols-4 gap-4">
                {[
                  { label: "Vehicle", value: "2019 Honda Civic LX" },
                  { label: "Assessment", value: "Dead Battery (78% likely)" },
                  { label: "Cost Range", value: "Not published yet" },
                  { label: "Customer Status", value: "Assessment complete" },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg p-3" style={{ background: "#F8F8F6", border: "1px solid #E0DDD8" }}>
                    <div className="text-xs mb-1" style={{ color: "#6B7280" }}>{item.label}</div>
                    <div className="text-sm font-semibold" style={{ color: "#1A1D27" }}>{item.value}</div>
                  </div>
                ))}
              </div>
            </div>

            <Link
              to="/for-shops"
              className="inline-flex items-center gap-2 mt-10 px-8 py-3.5 rounded-lg font-semibold text-base transition-opacity hover:opacity-90"
              style={{ background: "#E07B39", color: "#FFFFFF" }}
            >
              Learn More for Shops <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
        </section>

        {/* Footer */}
        <Footer />
      </div>
    </div>
  );
}
