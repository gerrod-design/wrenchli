import { useEffect, useState } from "react";
import { Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createOutreachDraft,
  deleteOutreachDraft,
  fetchOutreachDrafts,
  fetchPreCallPlan,
  updateOutreachDraft,
} from "@/lib/crm/api";
import { categoryLabel } from "@/lib/crm/labels";
import { composeOutreachDraft } from "@/lib/crm/plans";
import type { Person, Pursuit, Shop } from "@/lib/crm/types";

const selectCls =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const textareaCls =
  "flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

type Draft = Awaited<ReturnType<typeof fetchOutreachDrafts>>[number];
type Plan = Awaited<ReturnType<typeof fetchPreCallPlan>> | null;
type DraftKind = "email" | "call_script";

export function OutreachDraftSection({
  shop,
  pursuit,
  people,
  canWrite,
  setError,
}: {
  shop: Shop;
  pursuit: Pursuit | null;
  people: Person[];
  canWrite: boolean;
  setError: (s: string) => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [plan, setPlan] = useState<Plan>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<DraftKind>("email");
  const [personId, setPersonId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [editingId, setEditingId] = useState<Draft["id"] | null>(null);
  const [copiedId, setCopiedId] = useState<Draft["id"] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    fetchOutreachDrafts(shop.id)
      .then((data) => {
        if (!cancelled) setDrafts(data);
      })
      .catch(() => {
        if (!cancelled) setError("Failed to load outreach drafts.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shop.id, setError]);

  useEffect(() => {
    let cancelled = false;

    if (!pursuit) {
      setPlan(null);
      return () => {
        cancelled = true;
      };
    }

    setPlan(null);
    fetchPreCallPlan(pursuit.id)
      .then((data) => {
        if (!cancelled) setPlan(data);
      })
      .catch(() => {
        if (!cancelled) setError("Failed to load the pre-call plan.");
      });

    return () => {
      cancelled = true;
    };
  }, [pursuit, setError]);

  const selectedPerson = people.find((person) => person.id === personId) ?? null;

  const handleCompose = async () => {
    try {
      const composed = await composeOutreachDraft(kind, {
        shopName: shop.name,
        city: shop.city,
        kindLabel: categoryLabel(shop),
        personName: selectedPerson?.full_name ?? null,
        plan,
      });
      setSubject(composed.subject ?? "");
      setBody(composed.body);
      setEditingId(null);
      setError("");
    } catch {
      setError("Failed to compose the draft.");
    }
  };

  const handleSave = async () => {
    if (!body.trim() || !canWrite) return;

    setSaving(true);
    setError("");
    try {
      if (editingId) {
        await updateOutreachDraft(editingId, {
          subject: subject || null,
          body,
        });
      } else {
        await createOutreachDraft({
          shop_id: shop.id,
          pursuit_id: pursuit?.id ?? null,
          kind,
          subject: subject || null,
          body,
        });
      }
      const data = await fetchOutreachDrafts(shop.id);
      setDrafts(data);
    } catch {
      setError("Failed to save the draft.");
    } finally {
      setSaving(false);
    }
  };

  const handleLoad = (draft: Draft) => {
    setSubject(draft.subject ?? "");
    setBody(draft.body);
    setEditingId(draft.id);
    setKind(draft.kind as DraftKind);
    setCopiedId(null);
  };

  const handleCopy = async (draft: Draft) => {
    const text =
      draft.kind === "email"
        ? draft.subject
          ? `${draft.subject}\n\n${draft.body}`
          : draft.body
        : draft.body;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(draft.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === draft.id ? null : current));
      }, 2000);
    } catch {
      setError("Failed to copy the draft.");
    }
  };

  const handleDelete = async (id: Draft["id"]) => {
    setError("");
    try {
      await deleteOutreachDraft(id);
      const data = await fetchOutreachDrafts(shop.id);
      setDrafts(data);
      setEditingId((current) => (current === id ? null : current));
      setCopiedId((current) => (current === id ? null : current));
    } catch {
      setError("Failed to delete the draft.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Outreach drafts</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Drafts only. Pulse never sends anything: compose here, copy the draft
          into your own mail or use the script on the call, and log the touch
          separately when it happens.
        </p>

        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full space-y-1 sm:w-40">
            <Label htmlFor="outreach-kind">Kind</Label>
            <select
              id="outreach-kind"
              className={selectCls}
              value={kind}
              disabled={!canWrite}
              onChange={(event) => setKind(event.target.value as DraftKind)}
            >
              <option value="email">Email</option>
              <option value="call_script">Call script</option>
            </select>
          </div>

          <div className="min-w-[200px] flex-1 space-y-1">
            <Label htmlFor="outreach-person">Person</Label>
            <select
              id="outreach-person"
              className={selectCls}
              value={personId}
              disabled={!canWrite}
              onChange={(event) => setPersonId(event.target.value)}
            >
              <option value="">No specific person</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canWrite}
            onClick={() => void handleCompose()}
          >
            <Plus className="mr-2 h-4 w-4" />
            Compose draft
          </Button>
        </div>

        <div className="space-y-1">
          <Label htmlFor="outreach-subject">Subject</Label>
          <Input
            id="outreach-subject"
            value={subject}
            disabled={!canWrite || kind === "call_script"}
            placeholder={
              kind === "call_script" ? "Call scripts have no subject" : "Subject"
            }
            onChange={(event) => setSubject(event.target.value)}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="outreach-body">Body</Label>
          <textarea
            id="outreach-body"
            className={`${textareaCls} min-h-[160px]`}
            value={body}
            disabled={!canWrite}
            onChange={(event) => setBody(event.target.value)}
          />
        </div>

        <Button
          type="button"
          size="sm"
          disabled={saving || !body.trim() || !canWrite}
          onClick={() => void handleSave()}
        >
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save draft
        </Button>

        <div className="space-y-2">
          {loading ? (
            <Loader2
              className="h-4 w-4 animate-spin text-muted-foreground"
              aria-label="Loading drafts"
            />
          ) : drafts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No saved drafts yet.</p>
          ) : (
            drafts.map((draft) => (
              <div key={draft.id} className="space-y-2 rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    {draft.kind === "email" ? "Email" : "Call script"}
                  </Badge>
                  <span className="font-medium text-sm">
                    {draft.subject || "No subject"}
                  </span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {new Date(draft.created_at).toLocaleDateString()}
                  </span>
                </div>

                <div className="max-h-40 overflow-hidden">
                  <p className="line-clamp-none whitespace-pre-wrap text-sm">
                    {draft.body}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleLoad(draft)}
                  >
                    Load
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleCopy(draft)}
                  >
                    <Copy className="mr-2 h-4 w-4" />
                    Copy
                  </Button>
                  {canWrite && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleDelete(draft.id)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </Button>
                  )}
                  {copiedId === draft.id && (
                    <span className="text-xs text-muted-foreground">
                      Copied.
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
