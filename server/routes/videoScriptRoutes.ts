import type { Express, Request, Response } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { campaigns, videoScripts, type VideoScript } from "@shared/schema";
import { db } from "../db";
import { storage } from "../storage";
import {
  clearAuthCookie,
  requireVideoScriptAuth,
  type AuthenticatedRequest,
} from "../auth/videoScriptAuth";
import {
  generateVideoScript,
  type VideoScriptGenerationContext,
} from "../services/videoScriptService";

const videoScriptDraftSchema = z.object({
  hookText: z.string().trim().min(1).max(2_000),
  bodyText: z.string().trim().min(1).max(8_000),
  ctaText: z.string().trim().min(1).max(2_000),
  onScreenText: z.array(z.string().trim().min(1).max(300)).max(20),
  brollNotes: z.array(z.string().trim().min(1).max(500)).max(20),
});

const generationRequestSchema = z.object({
  platform: z.enum(["TikTok", "Instagram Reels", "YouTube Shorts"]).default("TikTok"),
  campaignId: z.number().int().positive().nullable().optional(),
  campaignBrief: z.string().trim().max(5_000).optional().default(""),
});

const createScriptSchema = videoScriptDraftSchema.extend({
  campaignId: z.number().int().positive().nullable().optional(),
  modelUsed: z.string().trim().min(1).max(120).default("manual"),
});

const updateScriptSchema = videoScriptDraftSchema.partial();

function positiveInteger(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

async function getAccessibleCreator(
  creatorId: number,
  userId: number,
  res: Response,
) {
  const creator = await storage.getCreator(creatorId);
  if (!creator || (creator.userId !== null && creator.userId !== undefined && creator.userId !== userId)) {
    res.status(404).json({ message: "Creator not found" });
    return undefined;
  }
  return creator;
}

async function getAccessibleScript(
  scriptId: string,
  userId: number,
  res: Response,
): Promise<VideoScript | undefined> {
  const [script] = await db.select().from(videoScripts).where(eq(videoScripts.id, scriptId)).limit(1);
  if (!script) {
    res.status(404).json({ message: "Script not found" });
    return undefined;
  }

  const creator = await getAccessibleCreator(script.creatorId, userId, res);
  return creator ? script : undefined;
}

function resolveCampaignId(value: number | null | undefined): number | null {
  return value ?? null;
}

async function getCampaignContext(
  creatorId: number,
  campaignId: number | null | undefined,
  res: Response,
) {
  if (campaignId === undefined || campaignId === null) return null;
  const [campaign] = await db.select({
    id: campaigns.id,
    name: campaigns.name,
    objective: campaigns.objective,
    customObjective: campaigns.customObjective,
    tone: campaigns.tone,
  })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.creatorId, creatorId)))
    .limit(1);

  if (!campaign) {
    res.status(400).json({ message: "The selected campaign is not linked to this creator" });
    return undefined;
  }
  return campaign;
}

export function registerVideoScriptRoutes(app: Express): void {
  app.post("/api/auth/logout", (_req, res) => {
    clearAuthCookie(res);
    res.status(204).end();
  });

  app.post(
    "/api/creators/:creatorId/scripts/generate",
    requireVideoScriptAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const creatorId = positiveInteger(req.params.creatorId);
      if (!creatorId) return res.status(400).json({ message: "Invalid creator ID" });

      const parsedRequest = generationRequestSchema.safeParse(req.body);
      if (!parsedRequest.success) {
        return res.status(400).json({ message: "Invalid script generation request", issues: parsedRequest.error.issues });
      }

      try {
        const creator = await getAccessibleCreator(creatorId, req.authenticatedUserId!, res);
        if (!creator) return;

        const campaign = await getCampaignContext(creatorId, parsedRequest.data.campaignId, res);
        if (campaign === undefined) return;

        if (!process.env.OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY) {
          return res.status(503).json({ message: "Configure OPENAI_API_KEY or ANTHROPIC_API_KEY to generate scripts." });
        }

        const context: VideoScriptGenerationContext = {
          creator: {
            name: creator.name,
            role: creator.role,
            bio: creator.bio,
            brandVoice: creator.brandVoice,
            expertiseAndNiche: creator.expertiseAndNiche,
            platformStats: creator.platformStats,
            metaData: creator.metaData,
          },
          campaign: campaign ?? null,
          campaignBrief: parsedRequest.data.campaignBrief,
          platform: parsedRequest.data.platform,
        };

        const generated = await generateVideoScript(context);
        return res.json({
          ...generated,
          campaignId: resolveCampaignId(parsedRequest.data.campaignId),
        });
      } catch (error) {
        console.error("Video script generation failed:", error);
        return res.status(502).json({ message: "The AI provider could not generate a valid script. Please try again." });
      }
    },
  );

  app.get(
    "/api/creators/:creatorId/scripts",
    requireVideoScriptAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const creatorId = positiveInteger(req.params.creatorId);
      if (!creatorId) return res.status(400).json({ message: "Invalid creator ID" });

      try {
        const creator = await getAccessibleCreator(creatorId, req.authenticatedUserId!, res);
        if (!creator) return;
        const scripts = await db.select().from(videoScripts)
          .where(eq(videoScripts.creatorId, creatorId))
          .orderBy(desc(videoScripts.createdAt));
        return res.json(scripts);
      } catch (error) {
        console.error("Failed to list creator video scripts:", error);
        return res.status(500).json({ message: "Failed to load video scripts" });
      }
    },
  );

  app.post(
    "/api/creators/:creatorId/scripts",
    requireVideoScriptAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const creatorId = positiveInteger(req.params.creatorId);
      if (!creatorId) return res.status(400).json({ message: "Invalid creator ID" });

      const parsed = createScriptSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid video script", issues: parsed.error.issues });
      }

      try {
        const creator = await getAccessibleCreator(creatorId, req.authenticatedUserId!, res);
        if (!creator) return;
        const campaign = await getCampaignContext(creatorId, parsed.data.campaignId, res);
        if (campaign === undefined) return;

        const [script] = await db.insert(videoScripts).values({
          creatorId,
          campaignId: resolveCampaignId(parsed.data.campaignId),
          hookText: parsed.data.hookText,
          bodyText: parsed.data.bodyText,
          ctaText: parsed.data.ctaText,
          onScreenText: parsed.data.onScreenText,
          brollNotes: parsed.data.brollNotes,
          modelUsed: parsed.data.modelUsed,
        }).returning();
        return res.status(201).json(script);
      } catch (error) {
        console.error("Failed to save creator video script:", error);
        return res.status(500).json({ message: "Failed to save video script" });
      }
    },
  );

  app.patch(
    "/api/scripts/:scriptId",
    requireVideoScriptAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const scriptId = req.params.scriptId;
      if (!z.string().uuid().safeParse(scriptId).success) {
        return res.status(400).json({ message: "Invalid script ID" });
      }

      const parsed = updateScriptSchema.safeParse(req.body);
      if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        return res.status(400).json({ message: "Provide at least one valid script field to update" });
      }

      try {
        const script = await getAccessibleScript(scriptId, req.authenticatedUserId!, res);
        if (!script) return;
        const [updated] = await db.update(videoScripts)
          .set({ ...parsed.data, updatedAt: new Date() })
          .where(eq(videoScripts.id, scriptId))
          .returning();
        return res.json(updated);
      } catch (error) {
        console.error("Failed to update creator video script:", error);
        return res.status(500).json({ message: "Failed to update video script" });
      }
    },
  );

  app.delete(
    "/api/scripts/:scriptId",
    requireVideoScriptAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const scriptId = req.params.scriptId;
      if (!z.string().uuid().safeParse(scriptId).success) {
        return res.status(400).json({ message: "Invalid script ID" });
      }

      try {
        const script = await getAccessibleScript(scriptId, req.authenticatedUserId!, res);
        if (!script) return;
        await db.delete(videoScripts).where(eq(videoScripts.id, scriptId));
        return res.status(204).end();
      } catch (error) {
        console.error("Failed to delete creator video script:", error);
        return res.status(500).json({ message: "Failed to delete video script" });
      }
    },
  );
}
