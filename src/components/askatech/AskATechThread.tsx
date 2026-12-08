import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { MessageCircleQuestion } from "lucide-react";
import {
  ASK_A_TECH_CONTEXT_NOTE,
  PRICE_INTEGRITY_NOTICE,
  fetchAskATechThread,
  formatReplyTime,
  hasUnansweredQuestion,
  messageAttribution,
  oldestUnansweredQuestionAgeMinutes,
  postAskATechMessage,
  rateAskATechHelpfulness,
  type AskATechThread as Thread,
} from "@/lib/askATech";

// Ask a Tech thread (Brief 9). One component, two sides:
// - owner: the driver's view inside their referral (mounted by
//   OwnerReferralStatus). Renders nothing until the shop has
//   opted in, so there is no entry point to a closed door.
// - shop: the shop's view inside the job (mounted by ShopPortal).
// The exchange is labeled as the shop speaking, with the named
// responder on every shop message. The price-integrity notice
// sits at the composer for both sides.

interface Props {
  referralId: string;
  side: "owner" | "shop";
  contextSummary?: string | null;
}

export default function AskATechThread({ referralId, side, contextSummary }: Props) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [draft, setDraft] = useState("");
  const [responderIdx, setResponderIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [ratingChoice, setRatingChoice] = useState<boolean | null>(null);
  const [ratingNote, setRatingNote] = useState("");
  const [ratingBusy, setRatingBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetchAskATechThread(referralId);
      setThread(res);
    } catch {
      setThread({ ok: false, reason: "load_failed" });
    }
  }, [referralId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!thread || !thread.ok) return null;

  const settings = thread.settings;
  const messages = thread.messages ?? [];
  const shopName = thread.shop?.name ?? "the shop";
  const responders = settings?.responders ?? [];

  // Entry gating. The driver only sees the feature while the
  // shop keeps it on. The shop sees the panel when it is on, or
  // whenever a thread already exists on this job.
  if (side === "owner" && !settings?.enabled) return null;
  if (side === "shop" && !settings?.enabled && messages.length === 0) return null;

  const hasShopReply = messages.some((m) => m.sender === "shop");
  const unansweredAgeMinutes = oldestUnansweredQuestionAgeMinutes(messages, Date.now());
  const showUnansweredMarker = side === "shop" && unansweredAgeMinutes !== null && unansweredAgeMinutes >= 24 * 60;
  const showNotifiedNote = side === "owner" && hasUnansweredQuestion(messages);
  const canOwnerAsk = side === "owner" && settings?.enabled;
  const canShopReply = side === "shop" && responders.length > 0;

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    try {
      const responder = side === "shop" ? responders[responderIdx] : null;
      if (side === "shop" && !responder) {
        toast.error("Add at least one person in Ask a Tech settings before answering.");
        return;
      }
      const res = await postAskATechMessage(referralId, body, responder);
      if (!res.ok) {
        toast.error(
          res.reason === "ask_a_tech_off"
            ? "This shop has turned Ask a Tech off."
            : res.reason === "shop_not_accepted_yet"
              ? "The shop has not accepted this job yet."
              : "That did not go through. Try again.",
        );
        return;
      }
      setDraft("");
      await load();
    } catch {
      toast.error("That did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const submitRating = async () => {
    if (ratingChoice === null) return;
    setRatingBusy(true);
    try {
      const res = await rateAskATechHelpfulness(referralId, ratingChoice, ratingNote.trim());
      if (!res.ok) {
        toast.error("That did not go through. Try again.");
        return;
      }
      toast.success("Thanks for the feedback.");
      setRatingChoice(null);
      setRatingNote("");
      await load();
    } catch {
      toast.error("That did not go through. Try again.");
    } finally {
      setRatingBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-4" data-testid={`askatech-thread-${side}`}>
      <div>
        <h3 className="font-bold text-foreground flex items-center gap-2">
          <MessageCircleQuestion className="h-5 w-5 text-accent" />
          Ask a Tech
        </h3>
        {side === "owner" ? (
          <p className="text-sm text-muted-foreground mt-1">
            Ask {shopName} a question about this job. A named person at the shop answers here,
            in this thread.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground mt-1">
            The driver can ask your shop questions about this job, right here in the referral.
          </p>
        )}
        {side === "owner" && settings?.reply_window_text && (
          <p className="text-sm text-muted-foreground mt-1">
            When to expect an answer: {settings.reply_window_text}
          </p>
        )}
        {showNotifiedNote && (
          <p className="text-sm text-muted-foreground mt-1" data-testid="askatech-notified-note">
            The shop has been notified about your question.
          </p>
        )}
        {contextSummary && (
          <p className="text-sm text-muted-foreground mt-1">About this job: {contextSummary}</p>
        )}
      </div>

      {showUnansweredMarker && (
        <p className="text-sm font-medium text-foreground rounded-md bg-secondary p-3" data-testid="askatech-unanswered-marker">
          Still unanswered: this question has been waiting {formatReplyTime(unansweredAgeMinutes)} with no answer yet.
        </p>
      )}

      {messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {side === "owner"
            ? "No questions yet. Ask the first one below."
            : "No questions yet on this job. When the driver asks, it will show up here."}
        </p>
      ) : (
        <ul className="space-y-3">
          {messages.map((m) => (
            <li key={m.id} className="rounded-md bg-secondary p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-foreground">
                  {messageAttribution(m, shopName, side)}
                </span>
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  {new Date(m.created_at).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <p className="text-sm text-foreground whitespace-pre-wrap mt-1">{m.body}</p>
            </li>
          ))}
        </ul>
      )}

      {(canOwnerAsk || side === "shop") && (
        <div className="space-y-2">
          {side === "shop" && responders.length > 0 && (
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Answering as</label>
              <select
                value={responderIdx}
                onChange={(e) => setResponderIdx(Number(e.target.value))}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                aria-label="Answering as"
              >
                {responders.map((r, i) => (
                  <option key={i} value={i}>
                    {r.name} · {r.role}
                  </option>
                ))}
              </select>
            </div>
          )}
          {side === "shop" && responders.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Add at least one person in Ask a Tech settings before answering.
            </p>
          )}
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder={
              side === "owner"
                ? "Your question for the shop"
                : "Your answer for the driver"
            }
            aria-label={side === "owner" ? "Your question for the shop" : "Your answer for the driver"}
          />
          {side === "owner" && (
            <p className="text-xs text-muted-foreground">{ASK_A_TECH_CONTEXT_NOTE}</p>
          )}
          <p className="text-xs text-muted-foreground" data-testid="price-integrity-notice">
            {PRICE_INTEGRITY_NOTICE}
          </p>
          <Button
            onClick={send}
            disabled={busy || !draft.trim() || (side === "shop" && !canShopReply)}
            className="bg-accent hover:bg-accent/90 text-accent-foreground font-bold"
          >
            {side === "owner" ? "Send question" : "Send answer"}
          </Button>
        </div>
      )}

      {side === "owner" && hasShopReply && (
        <div className="border-t border-border pt-3 space-y-2" data-testid="helpfulness-prompt">
          {thread.my_rating ? (
            <p className="text-sm text-foreground">
              {thread.my_rating.helpful
                ? "You said this was helpful. Thank you."
                : "You said this was not really helpful. Thank you for saying so."}
            </p>
          ) : (
            <>
              <p className="text-sm font-medium text-foreground">Was this helpful?</p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={ratingChoice === true ? "default" : "outline"}
                  onClick={() => setRatingChoice(true)}
                >
                  Yes
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={ratingChoice === false ? "default" : "outline"}
                  onClick={() => setRatingChoice(false)}
                >
                  Not really
                </Button>
              </div>
              {ratingChoice !== null && (
                <div className="space-y-2">
                  <Input
                    value={ratingNote}
                    onChange={(e) => setRatingNote(e.target.value)}
                    placeholder="Anything you want to add? (optional)"
                    maxLength={500}
                    aria-label="Anything you want to add"
                  />
                  <Button size="sm" onClick={submitRating} disabled={ratingBusy}>
                    Send feedback
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
