export interface VideoScriptDraft {
  hookText: string;
  bodyText: string;
  ctaText: string;
  onScreenText: string[];
  brollNotes: string[];
}

export interface VideoScriptGenerationContext {
  creator: {
    name: string;
    role?: string | null;
    bio?: string | null;
    brandVoice?: string | null;
    expertiseAndNiche?: unknown;
    platformStats?: unknown;
    metaData?: unknown;
  };
  campaign?: {
    name?: string | null;
    objective?: string | null;
    customObjective?: string | null;
    tone?: string | null;
  } | null;
  campaignBrief?: string;
  platform: "TikTok" | "Instagram Reels" | "YouTube Shorts";
}

export type TextCompletion = (prompt: string) => Promise<{ text: string; model: string }>;

function jsonSafe(value: unknown): string {
  if (value === undefined || value === null) return "Not provided";
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  return JSON.stringify(value, null, 2);
}

function asMetadataRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Metadata is optional; invalid legacy values are treated as unavailable.
    }
  }
  return {};
}

export function buildVideoScriptPrompt(context: VideoScriptGenerationContext): string {
  const { creator, campaign } = context;
  const creatorMetadata = asMetadataRecord(creator.metaData);
  const platformStats = asMetadataRecord(creator.platformStats);
  const topPerformingPosts = creatorMetadata.topPerformingPosts ??
    creatorMetadata.top_performing_posts ??
    creatorMetadata.topPosts ??
    platformStats.topPerformingPosts ??
    platformStats.top_performing_posts ??
    platformStats.topPosts ??
    "No top-performing post records were supplied.";

  return [
    "Write one original short-form video script for a creator-brand campaign.",
    `Platform: ${context.platform}.`,
    "Target duration: 30-60 seconds. Make the hook immediate, the body concise and filmable, and the CTA specific.",
    "Return only a JSON object with exactly these keys: hookText (string), bodyText (string), ctaText (string), onScreenText (array of strings), brollNotes (array of strings).",
    "Do not invent audience metrics or claim campaign facts that are not in the supplied context.",
    "",
    `Creator: ${creator.name}`,
    `Role: ${creator.role || "Not provided"}`,
    `Bio: ${creator.bio || "Not provided"}`,
    `Brand voice: ${creator.brandVoice || "Not provided"}`,
    `Niche and expertise: ${jsonSafe(creator.expertiseAndNiche)}`,
    `Platform stats, including engagement rates: ${jsonSafe(creator.platformStats)}`,
    `Top-performing posts, if available: ${jsonSafe(topPerformingPosts)}`,
    `Campaign: ${campaign?.name || "No campaign selected"}`,
    `Campaign objective: ${campaign?.customObjective || campaign?.objective || "Not provided"}`,
    `Campaign tone: ${campaign?.tone || "Not provided"}`,
    `Additional campaign brief: ${context.campaignBrief?.trim() || "Not provided"}`,
  ].join("\n");
}

async function completeWithConfiguredProvider(prompt: string): Promise<{ text: string; model: string }> {
  if (process.env.OPENAI_API_KEY) {
    const model = "gpt-6.1-sol";
    const { default: OpenAI } = await import("openai");
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 9_000, maxRetries: 0 });
    const response = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: "You create concise, authentic creator video scripts. Follow output format exactly." },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
      max_tokens: 1_200,
    });
    const text = response.choices[0]?.message?.content;
    if (!text) throw new Error("The AI provider returned an empty script.");
    return { text, model };
  }

  if (process.env.ANTHROPIC_API_KEY) {
    const model = "claude-sonnet-5-6";
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 9_000, maxRetries: 0 });
    const response = await client.messages.create({
      model,
      max_tokens: 1_200,
      messages: [{ role: "user", content: `${prompt}\n\nReturn only the requested JSON object.` }],
    });
    const text = response.content.find((item) => item.type === "text")?.text;
    if (!text) throw new Error("The AI provider returned an empty script.");
    return { text, model };
  }

  throw new Error("Configure OPENAI_API_KEY or ANTHROPIC_API_KEY to generate scripts.");
}

function parseCompletion(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

function validateVideoScriptDraft(value: unknown): VideoScriptDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The AI provider returned an invalid script object.");
  }

  const input = value as Record<string, unknown>;
  const textField = (name: "hookText" | "bodyText" | "ctaText", maxLength: number): string => {
    const field = input[name];
    if (typeof field !== "string" || !field.trim() || field.length > maxLength) {
      throw new Error(`${name} must be a non-empty string of at most ${maxLength} characters.`);
    }
    return field.trim();
  };
  const listField = (name: "onScreenText" | "brollNotes", maxItemLength: number): string[] => {
    const field = input[name];
    if (!Array.isArray(field) || field.length > 20 ||
      field.some((item) => typeof item !== "string" || !item.trim() || item.length > maxItemLength)) {
      throw new Error(`${name} must be an array of up to 20 non-empty strings.`);
    }
    return field.map((item) => (item as string).trim());
  };

  return {
    hookText: textField("hookText", 2_000),
    bodyText: textField("bodyText", 8_000),
    ctaText: textField("ctaText", 2_000),
    onScreenText: listField("onScreenText", 300),
    brollNotes: listField("brollNotes", 500),
  };
}

export async function generateVideoScript(
  context: VideoScriptGenerationContext,
  complete: TextCompletion = completeWithConfiguredProvider,
): Promise<VideoScriptDraft & { modelUsed: string }> {
  const { text, model } = await complete(buildVideoScriptPrompt(context));
  return {
    ...validateVideoScriptDraft(parseCompletion(text)),
    modelUsed: model,
  };
}
