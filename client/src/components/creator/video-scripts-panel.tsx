import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Pencil, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import type { Campaign, VideoScript } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type ScriptDraft = {
  campaignId: number | null;
  hookText: string;
  bodyText: string;
  ctaText: string;
  onScreenText: string[];
  brollNotes: string[];
  modelUsed: string;
};

type VideoScriptGeneration = Omit<ScriptDraft, "campaignId"> & { campaignId: number | null };

const blankDraft = (campaignId: number | null = null): ScriptDraft => ({
  campaignId,
  hookText: "",
  bodyText: "",
  ctaText: "",
  onScreenText: [],
  brollNotes: [],
  modelUsed: "manual",
});

function TagEditor({
  label,
  items,
  onChange,
  placeholder,
}: {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
}) {
  const [value, setValue] = useState("");

  const addValue = () => {
    const nextValue = value.trim();
    if (nextValue && !items.includes(nextValue)) onChange([...items, nextValue]);
    setValue("");
  };

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input
          value={value}
          placeholder={placeholder}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              addValue();
            }
          }}
        />
        <Button type="button" variant="outline" onClick={addValue} aria-label={`Add ${label}`}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {items.map((item, index) => (
          <Badge key={`${item}-${index}`} variant="secondary" className="gap-1 py-1">
            {item}
            <button
              type="button"
              className="ml-1 rounded-full text-muted-foreground hover:text-foreground"
              aria-label={`Remove ${item}`}
              onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))}
            >
              ×
            </button>
          </Badge>
        ))}
      </div>
    </div>
  );
}

export function VideoScriptsPanel({
  creatorId,
  creatorName,
  campaigns,
}: {
  creatorId: string;
  creatorName: string;
  campaigns: Campaign[];
}) {
  const { toast } = useToast();
  const [platform, setPlatform] = useState<"TikTok" | "Instagram Reels" | "YouTube Shorts">("TikTok");
  const [campaignBrief, setCampaignBrief] = useState("");
  const [editingScriptId, setEditingScriptId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ScriptDraft>(blankDraft());
  const scriptsQueryKey = [`/api/creators/${creatorId}/scripts`];

  const { data: scripts = [], isLoading, error } = useQuery<VideoScript[]>({
    queryKey: scriptsQueryKey,
    enabled: Boolean(creatorId),
  });

  const refreshScripts = () => queryClient.invalidateQueries({ queryKey: scriptsQueryKey });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/creators/${creatorId}/scripts/generate`, {
        platform,
        campaignId: draft.campaignId,
        campaignBrief,
      });
      return response.json() as Promise<VideoScriptGeneration>;
    },
    onSuccess: (result) => {
      setEditingScriptId(null);
      setDraft(result);
      toast({ title: "Script generated", description: "Review and edit it before saving." });
    },
    onError: (mutationError: Error) => {
      toast({
        title: "Could not generate script",
        description: mutationError.message,
        variant: "destructive",
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        hookText: draft.hookText,
        bodyText: draft.bodyText,
        ctaText: draft.ctaText,
        onScreenText: draft.onScreenText,
        brollNotes: draft.brollNotes,
        modelUsed: draft.modelUsed || "manual",
        ...(editingScriptId ? {} : { campaignId: draft.campaignId }),
      };
      const response = editingScriptId
        ? await apiRequest("PATCH", `/api/scripts/${editingScriptId}`, payload)
        : await apiRequest("POST", `/api/creators/${creatorId}/scripts`, payload);
      return response.json() as Promise<VideoScript>;
    },
    onSuccess: (saved) => {
      setEditingScriptId(saved.id);
      setDraft({
        campaignId: saved.campaignId,
        hookText: saved.hookText,
        bodyText: saved.bodyText,
        ctaText: saved.ctaText,
        onScreenText: saved.onScreenText ?? [],
        brollNotes: saved.brollNotes ?? [],
        modelUsed: saved.modelUsed,
      });
      void refreshScripts();
      toast({ title: "Script saved", description: "Your creator's script list is up to date." });
    },
    onError: (mutationError: Error) => {
      toast({ title: "Could not save script", description: mutationError.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (scriptId: string) => apiRequest("DELETE", `/api/scripts/${scriptId}`),
    onSuccess: (_response, scriptId) => {
      void refreshScripts();
      if (editingScriptId === scriptId) {
        setEditingScriptId(null);
        setDraft(blankDraft());
      }
      toast({ title: "Script deleted" });
    },
    onError: (mutationError: Error) => {
      toast({ title: "Could not delete script", description: mutationError.message, variant: "destructive" });
    },
  });

  const editScript = (script: VideoScript) => {
    setEditingScriptId(script.id);
    setDraft({
      campaignId: script.campaignId,
      hookText: script.hookText,
      bodyText: script.bodyText,
      ctaText: script.ctaText,
      onScreenText: script.onScreenText ?? [],
      brollNotes: script.brollNotes ?? [],
      modelUsed: script.modelUsed,
    });
  };

  const exportDraft = () => {
    const content = JSON.stringify({
      creator: creatorName,
      platform,
      campaignId: draft.campaignId,
      hookText: draft.hookText,
      bodyText: draft.bodyText,
      ctaText: draft.ctaText,
      onScreenText: draft.onScreenText,
      brollNotes: draft.brollNotes,
      modelUsed: draft.modelUsed,
    }, null, 2);
    const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${creatorName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "creator"}-video-script.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>AI Video Script Co-pilot</CardTitle>
              <CardDescription>
                Create a 30–60 second script grounded in {creatorName}&apos;s profile and campaign details.
              </CardDescription>
            </div>
            {draft.hookText && (
              <Button type="button" variant="outline" onClick={exportDraft}>
                <Download className="mr-2 h-4 w-4" />
                Export JSON
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="video-script-platform">Platform</Label>
              <select
                id="video-script-platform"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={platform}
                onChange={(event) => setPlatform(event.target.value as typeof platform)}
              >
                <option value="TikTok">TikTok</option>
                <option value="Instagram Reels">Instagram Reels</option>
                <option value="YouTube Shorts">YouTube Shorts</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="video-script-campaign">Campaign</Label>
              <select
                id="video-script-campaign"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={draft.campaignId ?? ""}
                onChange={(event) => setDraft((current) => ({
                  ...current,
                  campaignId: event.target.value ? Number(event.target.value) : null,
                }))}
              >
                <option value="">No campaign selected</option>
                {campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="video-script-brief">Campaign brief</Label>
            <Textarea
              id="video-script-brief"
              value={campaignBrief}
              onChange={(event) => setCampaignBrief(event.target.value)}
              placeholder="Add key talking points, offer details, or campaign guardrails..."
              rows={3}
              maxLength={5000}
            />
          </div>
          <Button
            type="button"
            onClick={() => generateMutation.mutate()}
            disabled={generateMutation.isPending}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            {generateMutation.isPending ? "Generating…" : "Generate Script"}
          </Button>

          {(draft.hookText || draft.bodyText || draft.ctaText) && (
            <div className="space-y-5 rounded-lg border bg-muted/20 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{editingScriptId ? "Edit saved script" : "Review generated script"}</h3>
                  <p className="text-sm text-muted-foreground">
                    {draft.modelUsed === "manual" ? "Draft" : `Generated with ${draft.modelUsed}`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setEditingScriptId(null);
                      setDraft(blankDraft(draft.campaignId));
                    }}
                  >
                    New draft
                  </Button>
                  <Button type="button" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
                    <Save className="mr-2 h-4 w-4" />
                    {saveMutation.isPending ? "Saving…" : editingScriptId ? "Save Changes" : "Save Script"}
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="script-hook">Hook · 0–3 seconds</Label>
                <Textarea id="script-hook" rows={2} value={draft.hookText}
                  onChange={(event) => setDraft((current) => ({ ...current, hookText: event.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="script-body">Body · 3–45 seconds</Label>
                <Textarea id="script-body" rows={5} value={draft.bodyText}
                  onChange={(event) => setDraft((current) => ({ ...current, bodyText: event.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="script-cta">Call to action · 45–60 seconds</Label>
                <Textarea id="script-cta" rows={2} value={draft.ctaText}
                  onChange={(event) => setDraft((current) => ({ ...current, ctaText: event.target.value }))} />
              </div>
              <TagEditor
                label="On-screen text"
                items={draft.onScreenText}
                onChange={(onScreenText) => setDraft((current) => ({ ...current, onScreenText }))}
                placeholder="Add a text overlay, then press Enter"
              />
              <TagEditor
                label="B-roll notes"
                items={draft.brollNotes}
                onChange={(brollNotes) => setDraft((current) => ({ ...current, brollNotes }))}
                placeholder="Add a shot or visual note, then press Enter"
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Saved scripts</CardTitle>
          <CardDescription>Scripts saved to this creator profile.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading saved scripts…</p>
          ) : error ? (
            <p className="text-sm text-destructive">Could not load scripts. Sign in again and retry.</p>
          ) : scripts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No saved scripts yet. Generate one above to get started.</p>
          ) : (
            <div className="space-y-3">
              {scripts.map((script) => (
                <div key={script.id} className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium">{script.hookText}</p>
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{script.bodyText}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {new Date(String(script.createdAt)).toLocaleDateString()} · {script.modelUsed}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => editScript(script)}>
                      <Pencil className="mr-2 h-4 w-4" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        if (window.confirm("Delete this saved script?")) deleteMutation.mutate(script.id);
                      }}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
