import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Key } from "lucide-react";
import SEO from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestApiKey } from "@/lib/mcpKeys";

// The human one-sitting key page, served by the website at /mcp-keys.
//
// This page used to live inside the mcp-keys edge function, which
// returns it as HTML; in production the Supabase gateway overrides the
// function's HTML content type to text/plain, so browsers showed the
// raw markup instead of the form. The page now lives here, in the
// website, and posts to the same endpoint with the same payload the
// function's page used. The function's JSON flow (agent instructions
// and POST issuance) is unchanged. Fields, copy, and flow reproduce
// the function's page (KEY_PAGE_HTML in
// supabase/functions/mcp-keys/handler.ts) exactly; only the styling is
// the website's.
export default function McpKeys() {
  const [agentName, setAgentName] = useState("");
  const [developerContact, setDeveloperContact] = useState("");
  const [error, setError] = useState("");
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const keyRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const issued = await requestApiKey({
        agent_name: agentName,
        developer_contact: developerContact,
      });
      setApiKey(issued.api_key);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy() {
    const keyEl = keyRef.current;
    if (!keyEl) return;
    keyEl.select();
    try {
      await navigator.clipboard.writeText(keyEl.value);
      setCopied(true);
    } catch {
      document.execCommand("copy");
      setCopied(true);
    }
  }

  return (
    <>
      <SEO
        title="Get a free Wrenchli API key"
        description="Get a free Wrenchli API key in one sitting: name your agent or product, give a contact email, and the key comes back on this page. The assessment tool needs no key at all."
        path="/mcp-keys"
      />

      <main className="min-h-screen bg-background pt-24 pb-20">
        <div className="container max-w-3xl mx-auto px-4">
          <Link
            to="/developers"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-colors mb-8"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to API Docs
          </Link>

          <div className="mb-10">
            <h1 className="text-3xl md:text-4xl font-bold text-foreground mb-4 font-heading flex items-center gap-3">
              <Key className="h-8 w-8 text-primary" />
              Get a free Wrenchli API key
            </h1>
            <p className="text-lg text-muted-foreground leading-relaxed">
              The key unlocks Wrenchli's published price ranges and
              trouble-code lookups for your agent. Keys are free and
              instant, and the taste tier stays free. The assessment tool
              needs no key at all.
            </p>
          </div>

          {apiKey === null ? (
            <form id="key-form" onSubmit={handleSubmit} className="max-w-xl">
              <div className="mb-5">
                <Label htmlFor="agent_name">Agent or product name</Label>
                <Input
                  id="agent_name"
                  name="agent_name"
                  required
                  maxLength={100}
                  autoComplete="off"
                  value={agentName}
                  onChange={(e) => setAgentName(e.target.value)}
                  className="mt-2"
                />
              </div>
              <div className="mb-5">
                <Label htmlFor="developer_contact">Your email</Label>
                <Input
                  id="developer_contact"
                  name="developer_contact"
                  type="email"
                  required
                  maxLength={200}
                  autoComplete="email"
                  value={developerContact}
                  onChange={(e) => setDeveloperContact(e.target.value)}
                  className="mt-2"
                />
              </div>
              <Button type="submit" disabled={submitting}>
                Get my key
              </Button>
              {error && (
                <p id="error" role="alert" className="mt-4 text-destructive">
                  {error}
                </p>
              )}
            </form>
          ) : (
            <div id="result" className="max-w-xl">
              <Label htmlFor="key">
                Your API key (shown once, store it now)
              </Label>
              <Input
                id="key"
                ref={keyRef}
                readOnly
                value={apiKey}
                className="mt-2 font-mono"
              />
              <Button
                type="button"
                id="copy"
                onClick={handleCopy}
                className="mt-4"
              >
                {copied ? "Copied" : "Copy key"}
              </Button>
              <p className="mt-4 text-muted-foreground leading-relaxed">
                Send it as an Authorization: Bearer header when calling
                https://www.wrenchli.net/mcp.
              </p>
            </div>
          )}
        </div>
      </main>
    </>
  );
}
