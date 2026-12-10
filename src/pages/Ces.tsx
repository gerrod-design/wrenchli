import { useState } from "react";
import { Link } from "react-router-dom";
import SEO from "@/components/SEO";
import { Car, Mail, CheckCircle2, MessageSquare } from "lucide-react";
import SectionReveal from "@/components/SectionReveal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

const hookPoints = [
  "Free, and no account needed to start",
  "Likely causes, with honest likelihoods",
  "Cost ranges built on verified price data only",
];

export default function Ces() {
  const [form, setForm] = useState({ name: "", email: "", company: "" });
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.email) return;
    setLoading(true);
    try {
      const { error } = await supabase.from("ces_contacts").insert({
        name: form.name,
        email: form.email,
        company: form.company || null,
      });
      if (error) throw error;
      toast({ title: "Thanks for connecting!", description: "We will follow up after the show." });
      setForm({ name: "", email: "", company: "" });
    } catch (err: unknown) {
      const errStr = err ? JSON.stringify(err).toLowerCase() : "";
      const isRateLimit = errStr.includes("rate limit");
      toast({
        title: isRateLimit ? "Too many submissions" : "Something went wrong",
        description: isRateLimit ? "Please wait a few minutes before submitting again." : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="pb-[60px] md:pb-0">
      <SEO
        title="Met at CES?"
        description="Met the Wrenchli team at CES? See what your own car would cost to fix with the free 60-second assessment, and keep the conversation going after the show."
        path="/ces"
      />
      {/* Hero */}
      <section className="bg-primary text-primary-foreground section-padding">
        <div className="container-wrenchli text-center">
          <SectionReveal>
            <div className="inline-flex items-center gap-2 rounded-full bg-primary-foreground/10 px-3 py-1 text-sm font-medium text-primary-foreground/80 mb-5">
              <Car className="h-4 w-4" /> CES 2027 · Las Vegas
            </div>
            <h1 className="font-heading text-3xl font-extrabold md:text-5xl lg:text-6xl">Met at CES?</h1>
            <p className="mt-5 max-w-2xl mx-auto text-lg text-primary-foreground/70 leading-relaxed md:text-xl">
              Wrenchli makes car repair clear before it costs you. We help drivers understand what is likely going on
              with their car, what a fair repair looks like, and what to do next.
            </p>
            <p className="mt-4 text-base font-semibold tracking-wide text-primary-foreground/90 md:text-lg">
              Mobility for All: the whole life of owning a car, with clear facts at every step.
            </p>
          </SectionReveal>
        </div>
      </section>

      {/* Assessment hook */}
      <section className="section-padding bg-background">
        <div className="container-wrenchli max-w-3xl">
          <SectionReveal>
            <h2 className="text-center font-heading text-2xl font-bold md:text-4xl">See what your own car would cost to fix</h2>
            <p className="mt-4 text-center text-muted-foreground leading-relaxed">
              Tell us about your car and what you are hearing, seeing, or feeling. In about 60 seconds, Wrenchli lays
              out the likely causes and the cost ranges, so you can decide your next step with the facts in front of
              you. Awareness, never a verdict.
            </p>
            <ul className="mt-8 space-y-3 max-w-md mx-auto">
              {hookPoints.map((point) => (
                <li key={point} className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-wrenchli-green shrink-0 mt-0.5" />
                  <span className="text-base">{point}</span>
                </li>
              ))}
            </ul>
            <div className="mt-8 text-center">
              <Button asChild className="h-12 px-8 bg-accent text-accent-foreground hover:bg-accent/90 font-semibold text-base">
                <Link to="/#quote">Start the free assessment</Link>
              </Button>
            </div>
          </SectionReveal>
        </div>
      </section>

      {/* Meeting path */}
      <section className="section-padding bg-secondary">
        <div className="container-wrenchli max-w-3xl text-center">
          <SectionReveal>
            <div className="inline-flex items-center gap-2 rounded-full bg-wrenchli-trust-blue/10 px-3 py-1 text-sm font-medium text-wrenchli-trust-blue mb-4">
              <MessageSquare className="h-4 w-4" /> Keep Talking
            </div>
            <h2 className="font-heading text-2xl font-bold md:text-4xl">Keep the conversation going</h2>
            <p className="mt-4 text-muted-foreground leading-relaxed">
              Working on mobility, marketplaces, or the future of car ownership? Want to talk partnerships or pilots?
              Email Gerrod to set a time, during the show or after it.
            </p>
            <div className="mt-8">
              <Button asChild className="h-12 px-8 bg-wrenchli-trust-blue text-white hover:bg-wrenchli-trust-blue/90 font-semibold text-base">
                <a href="mailto:gerrod@wrenchli.net">
                  <Mail className="h-5 w-5 mr-2" /> Email Gerrod to set a time
                </a>
              </Button>
              <p className="mt-3 text-sm text-muted-foreground">gerrod@wrenchli.net</p>
            </div>
          </SectionReveal>
        </div>
      </section>

      {/* Contact capture */}
      <section className="section-padding bg-background">
        <div className="container-wrenchli max-w-xl">
          <SectionReveal>
            <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
              <h2 className="font-heading text-xl font-bold md:text-2xl">Stay in the loop</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Prefer we reach out to you? Leave your details and we will follow up after CES.
              </p>
              <form onSubmit={submit} className="mt-6 space-y-4">
                <Input placeholder="Your name *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-12 text-base" maxLength={100} />
                <Input type="email" placeholder="Email *" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="h-12 text-base" maxLength={255} />
                <Input placeholder="Company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} className="h-12 text-base" maxLength={200} />
                <Button type="submit" disabled={loading} className="w-full h-12 bg-accent text-accent-foreground hover:bg-accent/90 font-semibold text-base">
                  {loading ? "Sending..." : "Send"}
                </Button>
              </form>
            </div>
          </SectionReveal>
        </div>
      </section>
    </main>
  );
}
