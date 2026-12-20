import SEO from "@/components/SEO";
import SectionReveal from "@/components/SectionReveal";

import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { ArrowRight, TrendingUp, AlertTriangle, Target } from "lucide-react";

export default function Investors() {
  return (
    <main className="pb-[60px] md:pb-0">
      <SEO
        title="Invest in Wrenchli — Auto Repair Revolution"
        description="$500B industry. 40% unbanked consumers. Fragmented market. A free national assessment, live today, and a founding shop pilot now enrolling. Learn about investing in Wrenchli."
        path="/investors"
      />

      {/* Hero */}
      <section className="bg-primary text-primary-foreground section-padding">
        <div className="container-wrenchli text-center">
          <SectionReveal>
            <h1 className="font-heading text-3xl font-extrabold md:text-5xl lg:text-6xl">
              Invest in the Future of Auto Repair
            </h1>
            <p className="mt-5 max-w-2xl mx-auto text-lg text-primary-foreground/70 leading-relaxed md:text-xl">
              $500 billion industry. 40% unbanked consumers. Fragmented market. Early, and building in the open.
            </p>
            <Button asChild size="lg" className="mt-8 h-14 px-10 bg-accent text-accent-foreground hover:bg-accent/90 font-bold text-lg">
              <Link to="/contact?type=investor">
                Request Investor Deck <ArrowRight className="ml-2 h-5 w-5" />
              </Link>
            </Button>
          </SectionReveal>
        </div>
      </section>

      {/* Market stats removed pending verified launch metrics. Re-add only with sourced numbers. */}

      {/* The Problem */}
      <section className="section-padding bg-background">
        <div className="container-wrenchli max-w-3xl">
          <SectionReveal>
            <div className="flex items-center gap-3 mb-4">
              <AlertTriangle className="h-6 w-6 text-accent" />
              <h2 className="font-heading text-2xl font-bold md:text-4xl">The Problem</h2>
            </div>
            <div className="space-y-4 text-muted-foreground leading-relaxed">
              <p>
                Vehicle owners face an experience harder than it needs to be every time something goes wrong with their vehicle. They don't know what's wrong, they don't know what it should cost, and they don't know who to trust.
              </p>
              <p>
                Independent repair shops — which make up 70%+ of the market — struggle with customer acquisition, payment collection, and competing against dealership service departments with larger marketing budgets.
              </p>
              <p>
                The result: consumers overpay, shops underperform, and trust erodes on both sides.
              </p>
            </div>
          </SectionReveal>
        </div>
      </section>

      {/* Our Solution */}
      <section className="section-padding bg-secondary">
        <div className="container-wrenchli max-w-3xl">
          <SectionReveal>
            <div className="flex items-center gap-3 mb-4">
              <Target className="h-6 w-6 text-wrenchli-teal" />
              <h2 className="font-heading text-2xl font-bold md:text-4xl">Our Solution</h2>
            </div>
            <div className="space-y-4 text-muted-foreground leading-relaxed">
              <p>
                Wrenchli starts with a free national consumer symptom assessment: drivers describe what's wrong and get likely causes, urgency, and a fair cost range. The free referral pilot for independent shops and dealership service departments is open nationally alongside it, and the trust layer (verified repair outcomes) is what we're building toward.
              </p>
              <p>
                The model: Wrenchli earns when a shop completes an owner-confirmed referred repair — $50 a repair after a founding shop's first five, capped at $299 a month — so our incentives line up with shops' from the first repair.
              </p>
            </div>
          </SectionReveal>
        </div>
      </section>

      {/* Traction */}
      <section className="section-padding bg-background">
        <div className="container-wrenchli max-w-3xl">
          <SectionReveal>
            <div className="flex items-center gap-3 mb-4">
              <TrendingUp className="h-6 w-6 text-accent" />
              <h2 className="font-heading text-2xl font-bold md:text-4xl">Pre-Launch Research</h2>
            </div>
          </SectionReveal>
          <div className="mt-8 grid gap-6 sm:grid-cols-3">
            {[
              { stat: "500+", label: "Survey Respondents" },
              { stat: "78%", label: "Strong Consumer Interest" },
              { stat: "30+", label: "Warm Shop Relationships in MI & OH" },
            ].map((item, i) => (
              <SectionReveal key={item.label} delay={i * 120}>
                <div className="rounded-xl border border-border bg-card p-6 shadow-sm text-center">
                  <div className="font-stats text-3xl font-bold text-accent md:text-4xl">{item.stat}</div>
                  <p className="mt-2 text-sm text-muted-foreground">{item.label}</p>
                </div>
              </SectionReveal>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            From our pre-launch research, before the assessment went live. Survey interest is not usage; our confirmed repair outcomes to date are zero, and we say so in every investor conversation.
          </p>
        </div>
      </section>

      {/* CTA */}
      <section className="section-padding bg-primary text-primary-foreground">
        <div className="container-wrenchli text-center">
          <SectionReveal>
            <h2 className="font-heading text-3xl font-bold md:text-5xl">Interested in Wrenchli?</h2>
            <p className="mt-4 text-lg text-primary-foreground/70">
              We'd love to share more about our vision, market opportunity, and roadmap.
            </p>
            <Button asChild size="lg" className="mt-8 h-14 px-10 bg-accent text-accent-foreground hover:bg-accent/90 font-bold text-lg">
              <Link to="/contact">
                Get in Touch <ArrowRight className="ml-2 h-5 w-5" />
              </Link>
            </Button>
          </SectionReveal>
        </div>
      </section>
    </main>
  );
}
