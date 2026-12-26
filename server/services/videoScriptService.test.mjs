import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildVideoScriptPrompt, generateVideoScript } from "./videoScriptService.ts";

const context = {
  creator: {
    name: "Ari",
    role: "Fitness creator",
    expertiseAndNiche: { primaryNiche: "strength training" },
    platformStats: { tiktok: { engagementRate: "6.4%" } },
    metaData: { topPerformingPosts: [{ title: "3 form fixes", views: 120000 }] },
  },
  campaign: {
    name: "Move Better",
    objective: "Introduce the new training app",
    tone: "Practical and encouraging",
  },
  campaignBrief: "Show one useful tip and mention the free trial.",
  platform: "TikTok",
};

describe("generateVideoScript", () => {
  it("builds a structured script and records the mocked model", async () => {
    let receivedPrompt = "";
    const result = await generateVideoScript(context, async (prompt) => {
      receivedPrompt = prompt;
      return {
        model: "mock-script-model",
        text: JSON.stringify({
          hookText: "Your squat feels wrong? Try this.",
          bodyText: "Move your feet shoulder-width apart, then brace before you descend.",
          ctaText: "Try the free training plan today.",
          onScreenText: ["One quick squat fix", "Save this for leg day"],
          brollNotes: ["Show a side view of the squat", "Cut to the app workout screen"],
        }),
      };
    });

    assert.equal(result.modelUsed, "mock-script-model");
    assert.equal(result.onScreenText.length, 2);
    assert.match(receivedPrompt, /6\.4%/);
    assert.match(receivedPrompt, /3 form fixes/);
    assert.match(receivedPrompt, /free trial/);
  });

  it("includes creator, campaign, and platform details in the prompt", () => {
    const prompt = buildVideoScriptPrompt(context);
    assert.match(prompt, /Ari/);
    assert.match(prompt, /Move Better/);
    assert.match(prompt, /TikTok/);
    assert.match(prompt, /strength training/);
  });

  it("accepts fenced JSON but rejects incomplete provider output", async () => {
    const result = await generateVideoScript(context, async () => ({
      model: "mock-fenced-model",
      text: "```json\n" + JSON.stringify({
        hookText: "Stop rushing your warm-up.",
        bodyText: "Spend ten seconds rehearsing the range of motion before adding weight.",
        ctaText: "Save this tip for your next workout.",
        onScreenText: ["Warm up with intention"],
        brollNotes: ["Close-up of controlled bodyweight reps"],
      }) + "\n```",
    }));
    assert.equal(result.hookText, "Stop rushing your warm-up.");

    await assert.rejects(
      generateVideoScript(context, async () => ({
        model: "mock-invalid-model",
        text: JSON.stringify({
          hookText: "",
          bodyText: "A body without a hook is incomplete.",
          ctaText: "Save this.",
          onScreenText: [],
          brollNotes: [],
        }),
      })),
      /hookText must be a non-empty string/,
    );
  });
});
