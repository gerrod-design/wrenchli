import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Loader2, Mic, MicOff, NotebookPen, RefreshCw, Send, Volume2, X } from "lucide-react";
import {
  approveStepChange,
  createTouch,
  fetchDeclines,
  fetchPursuits,
  fetchShops,
  fetchStepChangeRequests,
  fetchTasks,
  proposeStepChange,
} from "@/lib/crm/api";
import {
  answerQuery,
  parseStepCommand,
  type PulseVoiceData,
  type StagedStepChange,
  type VoiceAnswer,
} from "@/lib/crm/voice";
import { useVoiceChat } from "@/hooks/voice/useVoiceChatOrchestrator";
import { useCrmAccess } from "./CrmGuard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/**
 * Talk to Pulse (Voice v1).
 *
 * Push-to-talk over the board's own data, through the same session and
 * RLS as every other Pulse screen. Three capabilities, in order of risk:
 *  1. Read-only questions, answered on screen and spoken.
 *  2. Dictated notes, held in the panel until the user presses Save;
 *     only then do they land on the shop's timeline (crm.touches).
 *     Nothing is recorded in the background and no transcript is stored
 *     anywhere else.
 *  3. Stage-change commands, which are only STAGED here. The write goes
 *     through the existing approval path (propose, then owner approve)
 *     and only when the user confirms on the card. Cancel writes nothing.
 * Every voice action can also be done by typing or tapping. Voice input
 * uses the browser's speech recognition (best on desktop Chrome); where
 * it is unavailable the typed box remains fully functional.
 */
export default function PulseVoice() {
  const access = useCrmAccess();
  const location = useLocation();
  const canWrite = access.role === "operator" || access.role === "owner";
  const isOwner = access.role === "owner";

  const voice = useVoiceChat();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PulseVoiceData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [typed, setTyped] = useState("");
  const [answer, setAnswer] = useState<VoiceAnswer | null>(null);
  const [staged, setStaged] = useState<StagedStepChange | null>(null);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const [noteText, setNoteText] = useState("");
  const [noteShopId, setNoteShopId] = useState("");
  const [noteFilter, setNoteFilter] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const modeRef = useRef<"query" | "note">("query");
  const [armListen, setArmListen] = useState<"query" | "note" | null>(null);
  const prevListeningRef = useRef(false);

  const routeShopId = useMemo(
    () => location.pathname.match(/^\/crm\/shops\/([^/]+)/)?.[1] ?? "",
    [location.pathname],
  );
  useEffect(() => {
    if (routeShopId) setNoteShopId(routeShopId);
  }, [routeShopId]);

  const load = useCallback(async (): Promise<PulseVoiceData> => {
    setLoadingData(true);
    try {
      const [shops, pursuits, tasks, declines] = await Promise.all([
        fetchShops(),
        fetchPursuits(),
        fetchTasks(),
        fetchDeclines(),
      ]);
      const snapshot: PulseVoiceData = {
        shops,
        pursuits,
        tasks,
        declines,
        today: new Date().toLocaleDateString("en-CA"),
      };
      setData(snapshot);
      return snapshot;
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (open && !data && !loadingData) {
      load().catch((e) => setError(e instanceof Error ? e.message : "Failed to load Pulse data."));
    }
  }, [open, data, loadingData, load]);

  const rawSpeak = voice.speak;
  const speak = useCallback(
    (text: string) => {
      void rawSpeak(text, "aiden");
    },
    [rawSpeak],
  );
  const handleUtterance = useCallback(
    async (text: string, mode: "query" | "note") => {
      if (mode === "note") {
        setNoteText((prev) => (prev ? `${prev} ${text}` : text));
        return;
      }
      setError("");
      try {
        const snapshot = data ?? (await load());
        const command = parseStepCommand(text, snapshot);
        if (command && "staged" in command) {
          if (!canWrite) {
            const a = { spoken: "Your Pulse access is read-only, so I cannot stage changes.", lines: ["Read-only access: commands are disabled."] };
            setAnswer(a);
            speak(a.spoken);
            return;
          }
          setStaged(command.staged);
          const a: VoiceAnswer = {
            spoken: `Staged: move ${command.staged.shop.name} from ${command.staged.fromStep} to ${command.staged.toStep}. Nothing is saved yet. Confirm on screen to apply it, or cancel.`,
            lines: [
              `Staged change: ${command.staged.shop.name}`,
              `${command.staged.fromStep} → ${command.staged.toStep}`,
              "Not saved. Confirm or cancel on the card below.",
            ],
          };
          setAnswer(a);
          speak(a.spoken);
          return;
        }
        if (command && "error" in command) {
          const a = { spoken: command.error, lines: [command.error] };
          setAnswer(a);
          speak(a.spoken);
          return;
        }
        const a = answerQuery(text, snapshot);
        setAnswer(a);
        speak(a.spoken);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Voice query failed.");
      }
    },
    [data, load, canWrite, speak],
  );

  // Process the transcript once listening ends.
  useEffect(() => {
    if (prevListeningRef.current && !voice.isListening) {
      const text = voice.transcript.trim();
      if (text) {
        void handleUtterance(text, modeRef.current);
        voice.setTranscript("");
      }
    }
    prevListeningRef.current = voice.isListening;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.isListening, voice.transcript]);

  // First click on a mic button may need to switch voice on before the
  // browser will listen; arm the listen and fire it once voice is on.
  useEffect(() => {
    if (armListen && voice.voiceEnabled) {
      voice.unlockAudioPlayback();
      voice.startListening(armListen === "note" ? "pulse-note" : "pulse-query");
      setArmListen(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armListen, voice.voiceEnabled]);

  const beginListen = (mode: "query" | "note") => {
    modeRef.current = mode;
    if (!voice.voiceEnabled) {
      voice.toggleVoice();
      setArmListen(mode);
      return;
    }
    voice.unlockAudioPlayback();
    voice.startListening(mode === "note" ? "pulse-note" : "pulse-query");
  };

  const applyStaged = async () => {
    if (!staged) return;
    setApplying(true);
    setError("");
    try {
      await proposeStepChange({
        pursuit_id: staged.pursuit.id,
        from_step: staged.fromStep,
        to_step: staged.toStep,
        artifact_note: "Pulse Voice command, staged by voice and confirmed on screen.",
      });
      let applied = false;
      if (isOwner) {
        const requests = await fetchStepChangeRequests(staged.pursuit.id);
        const pending = requests.find((r) => r.status === "pending" && r.to_step === staged.toStep);
        if (pending) {
          await approveStepChange(pending.id);
          applied = true;
        }
      }
      const a: VoiceAnswer = applied
        ? {
            spoken: `Done. ${staged.shop.name} is now at the ${staged.toStep} step.`,
            lines: [`Applied: ${staged.shop.name} moved ${staged.fromStep} → ${staged.toStep}.`],
          }
        : {
            spoken: `Proposed. ${staged.shop.name} to ${staged.toStep} is staged for the owner's approval in Pulse.`,
            lines: [`Proposed: ${staged.shop.name} ${staged.fromStep} → ${staged.toStep}, waiting for owner approval.`],
          };
      setAnswer(a);
      speak(a.spoken);
      setStaged(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to apply the staged change.");
    } finally {
      setApplying(false);
    }
  };

  const cancelStaged = () => {
    setStaged(null);
    const a = { spoken: "Cancelled. Nothing was changed.", lines: ["Staged change cancelled. Nothing was written."] };
    setAnswer(a);
    speak(a.spoken);
  };

  const saveNote = async () => {
    if (!noteShopId || !noteText.trim()) return;
    setSavingNote(true);
    setError("");
    try {
      await createTouch({
        shop_id: noteShopId,
        pursuit_id: null,
        person_id: null,
        kind: "other",
        occurred_at: new Date().toISOString(),
        notes: noteText.trim(),
      });
      const shopName = data?.shops.find((s) => s.id === noteShopId)?.name ?? "the shop";
      setNoteText("");
      const a = { spoken: `Note saved to ${shopName}.`, lines: [`Note saved on ${shopName}'s timeline.`] };
      setAnswer(a);
      speak(a.spoken);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save the note.");
    } finally {
      setSavingNote(false);
    }
  };

  const noteShopOptions = useMemo(() => {
    const all = data?.shops ?? [];
    const q = noteFilter.trim().toLowerCase();
    const list = q ? all.filter((s) => s.name.toLowerCase().includes(q)) : all;
    return list.slice(0, 50);
  }, [data, noteFilter]);

  if (!open) {
    return (
      <div className="mb-4 flex justify-end">
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Mic className="h-4 w-4 mr-1" /> Talk to Pulse
        </Button>
      </div>
    );
  }

  return (
    <Card className="mb-4">
      <CardContent className="pt-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-heading font-semibold flex items-center gap-2">
            <Volume2 className="h-4 w-4" /> Talk to Pulse
          </p>
          <span className="text-xs text-muted-foreground">
            {voice.isListening ? "Listening…" : voice.isSpeaking ? "Speaking…" : "Push to talk, or type. Answers come from the board's own data."}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => load()} disabled={loadingData} aria-label="Refresh Pulse data">
              {loadingData ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)} aria-label="Close Talk to Pulse">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {!voice.supportsSTT && (
          <p className="text-xs text-muted-foreground">
            Voice input is not available in this browser, so the mic is off. Typing works the same way, and spoken answers still play.
          </p>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            onClick={() => (voice.isListening ? voice.stopListening() : beginListen("query"))}
            disabled={!voice.supportsSTT}
          >
            {voice.isListening ? <MicOff className="h-4 w-4 mr-1" /> : <Mic className="h-4 w-4 mr-1" />}
            {voice.isListening ? "Stop" : "Ask by voice"}
          </Button>
          <Input
            className="flex-1 min-w-[220px]"
            placeholder="Or type a question: What is overdue? Move Royal Auto Clinic to engage."
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && typed.trim()) {
                void handleUtterance(typed.trim(), "query");
                setTyped("");
              }
            }}
            aria-label="Type a question or command for Pulse"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={!typed.trim()}
            onClick={() => {
              void handleUtterance(typed.trim(), "query");
              setTyped("");
            }}
          >
            <Send className="h-4 w-4 mr-1" /> Ask
          </Button>
        </div>

        {voice.isListening && voice.transcript && (
          <p className="text-sm text-muted-foreground">Hearing: {voice.transcript}</p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}

        {staged && (
          <div className="rounded-md border border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
            <p className="text-sm font-medium">
              Confirm this change: move {staged.shop.name} from {staged.fromStep} to {staged.toStep}.
            </p>
            <p className="text-xs text-muted-foreground">
              Nothing is saved yet. Confirming writes it through Pulse's approval path
              {isOwner ? " and applies it as your owner approval." : " as a proposal for the owner to approve."}{" "}
              Cancelling writes nothing at all.
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={applyStaged} disabled={applying}>
                {applying ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null} Confirm change
              </Button>
              <Button size="sm" variant="outline" onClick={cancelStaged} disabled={applying}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {answer && (
          <div className="rounded-md bg-secondary/60 p-3">
            <ul className="text-sm space-y-1">
              {answer.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>
        )}

        {canWrite && (
          <div className="border-t pt-3 space-y-2">
            <p className="text-sm font-medium flex items-center gap-2">
              <NotebookPen className="h-4 w-4" /> Dictate a note
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <Input
                className="w-[200px]"
                placeholder="Filter shops…"
                value={noteFilter}
                onChange={(e) => setNoteFilter(e.target.value)}
                aria-label="Filter shops for the note"
              />
              <select
                className="h-9 rounded-md border bg-background px-2 text-sm min-w-[220px]"
                value={noteShopId}
                onChange={(e) => setNoteShopId(e.target.value)}
                aria-label="Shop for the note"
              >
                <option value="">Choose a shop…</option>
                {noteShopOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => (voice.isListening ? voice.stopListening() : beginListen("note"))}
                disabled={!voice.supportsSTT}
              >
                <Mic className="h-4 w-4 mr-1" /> Dictate
              </Button>
            </div>
            <textarea
              className="w-full min-h-[64px] rounded-md border bg-background px-3 py-2 text-sm"
              placeholder="The note text lands here, by voice or typing. It is saved only when you press Save note."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              aria-label="Note text"
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={saveNote} disabled={savingNote || !noteShopId || !noteText.trim()}>
                {savingNote ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null} Save note
              </Button>
              <Button size="sm" variant="outline" onClick={() => setNoteText("")} disabled={!noteText}>
                Discard
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
