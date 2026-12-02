import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { MessageCircleQuestion, Plus, Trash2 } from "lucide-react";
import {
  fetchAskATechSettings,
  saveAskATechSettings,
  validateResponders,
  type AskATechResponder,
} from "@/lib/askATech";

// Ask a Tech settings (Shop Portal, Brief 9). The shop turns the
// feature on, names the people who answer, and writes its reply
// window in its own words. That wording is shown to drivers word
// for word, so the field says exactly that.

export default function AskATechSettings() {
  const [loaded, setLoaded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [windowText, setWindowText] = useState("");
  const [responders, setResponders] = useState<AskATechResponder[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetchAskATechSettings();
        if (!res.ok) {
          setHidden(true);
          return;
        }
        setEnabled(res.settings.enabled);
        setWindowText(res.settings.reply_window_text ?? "");
        setResponders(res.settings.responders ?? []);
      } catch {
        setHidden(true);
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  if (!loaded || hidden) return null;

  const setResponder = (i: number, patch: Partial<AskATechResponder>) => {
    setResponders((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  };

  const save = async () => {
    const cleaned = validateResponders(responders);
    if (cleaned.error) {
      toast.error(cleaned.error);
      return;
    }
    if (enabled && cleaned.responders.length === 0) {
      toast.error("Name at least one person who will answer before turning Ask a Tech on.");
      return;
    }
    setBusy(true);
    try {
      const res = await saveAskATechSettings({
        enabled,
        reply_window_text: windowText.trim() || null,
        responders: cleaned.responders,
      });
      if (!res.ok) {
        toast.error(
          res.reason === "responder_required"
            ? "Name at least one person who will answer before turning Ask a Tech on."
            : "Those settings did not save. Try again.",
        );
        return;
      }
      setResponders(cleaned.responders);
      toast.success("Ask a Tech settings saved.");
    } catch {
      toast.error("Those settings did not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-card border border-border rounded-xl p-4 space-y-4" data-testid="askatech-settings">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-bold text-foreground flex items-center gap-2">
            <MessageCircleQuestion className="h-5 w-5 text-accent" />
            Ask a Tech
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Let a driver ask your shop a question inside their referral, answered by a named
            person on your team. It is free, and it is off unless you turn it on.
          </p>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <span className="text-sm text-muted-foreground">{enabled ? "On" : "Off"}</span>
          <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Turn Ask a Tech on or off" />
        </div>
      </div>

      <div>
        <label className="text-sm font-medium text-foreground mb-1.5 block">
          When should a driver expect an answer?
        </label>
        <Input
          value={windowText}
          onChange={(e) => setWindowText(e.target.value)}
          placeholder="We usually answer within one business day"
          maxLength={200}
        />
        <p className="text-xs text-muted-foreground mt-1">
          Shown to drivers word for word, so write it the way you would say it.
        </p>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-foreground block">Who answers?</label>
        {responders.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No one yet. Add the people who will answer, with the role the driver will see.
          </p>
        )}
        {responders.map((r, i) => (
          <div key={i} className="flex gap-2">
            <Input
              value={r.name}
              onChange={(e) => setResponder(i, { name: e.target.value })}
              placeholder="Name, for example Dana"
              aria-label={`Responder ${i + 1} name`}
            />
            <Input
              value={r.role}
              onChange={(e) => setResponder(i, { role: e.target.value })}
              placeholder="Role, for example Service Advisor"
              aria-label={`Responder ${i + 1} role`}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setResponders((prev) => prev.filter((_, idx) => idx !== i))}
              aria-label={`Remove responder ${i + 1}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setResponders((prev) => [...prev, { name: "", role: "" }])}
        >
          <Plus className="h-4 w-4 mr-1" /> Add a person
        </Button>
        <p className="text-xs text-muted-foreground">
          The driver sees the name, your shop, and the role on every answer, so they know who
          is speaking.
        </p>
      </div>

      <Button onClick={save} disabled={busy} className="bg-accent hover:bg-accent/90 text-accent-foreground font-bold">
        Save Ask a Tech settings
      </Button>
    </section>
  );
}
