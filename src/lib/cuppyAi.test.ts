import { describe, expect, it } from "vitest";
import { EVENT_NAMES } from "@/lib/analytics";
import { applyAutoBuild, buildStoryMemory, newDraft } from "@/components/wizard2/draft";
import { normalizeCuppyConfig, resolvePauseMessage } from "./cuppyConfig";
import {
    buildCuratedFallback,
    parseAutoBuildOutput,
    parseCuppyOutput,
    resolveEffectiveTone,
    resolveEngineOrderForTask,
    sanitizeText,
} from "./cuppyAi";

describe("cuppyAi", () => {
    it("registers all Cuppy AI telemetry events in EVENT_NAMES so /api/t never drops them", () => {
        for (const ev of [
            "cuppy_ai_gen",
            "cuppy_ai_ask",
            "cuppy_ai_pick",
            "cuppy_ai_429",
            "cuppy_autobuild_start",
            "cuppy_autobuild_ok",
            "cuppy_review_submit",
        ]) {
            expect(EVENT_NAMES.has(ev)).toBe(true);
        }
    });
    it("normalizes Cuppy Admin config and resolves Cozy Pause presets without banned emojis", () => {
        const kitchen = normalizeCuppyConfig({ enabled: false, pausePreset: "kitchen" });
        expect(kitchen.enabled).toBe(false);
        expect(resolvePauseMessage(kitchen)).toContain("baking fresh birthday cupcakes");

        const custom = normalizeCuppyConfig({
            enabled: false,
            allowNoFilter: false,
            rateLimit10m: 15,
            pausePreset: "custom",
            pauseCustomMessage: "Cuppy is resting \u2728❤️ Tap a favourite line below!",
        });
        expect(custom.allowNoFilter).toBe(false);
        expect(custom.rateLimit10m).toBe(15);
        expect(resolvePauseMessage(custom)).toBe("Cuppy is resting ❤️ Tap a favourite line below!");
    });
    it("auto-detects Unfiltered, Flirty, 3 AM Raw, Hinglish, Hindi, and Sweet/Witty/Brutal tab defaults", () => {
        expect(resolveEffectiveTone("auto", "Full unfiltered bakchodi roast")).toBe("unfiltered");
        expect(resolveEffectiveTone("auto", "Make it spicy and flirty")).toBe("flirty");
        expect(resolveEffectiveTone("auto", "3 AM real talk")).toBe("raw3am");
        expect(resolveEffectiveTone("auto", "Suggest a cute Hinglish one-liner")).toBe("hinglish");
        expect(resolveEffectiveTone("auto", "Write in Hindi please")).toBe("hindi");
        expect(resolveEffectiveTone("auto", "coffee lover, rain", "mild")).toBe("sweet");
        expect(resolveEffectiveTone("auto", "coffee lover, rain", "medium")).toBe("funny");
        expect(resolveEffectiveTone("auto", "coffee lover, rain", "brutal")).toBe("unfiltered");
        expect(resolveEffectiveTone("funny", "Hinglish roast")).toBe("funny");
    });

    it("strips banned star and sparkle emojis while preserving party emojis", () => {
        const cleaned = sanitizeText("Happy Birthday Rahul \u2728\u{1F31F}\u2B50\u{1F4AB}\u{1F496} Party time! 🎂🎉❤️🔥", 200);
        expect(cleaned).toBe("Happy Birthday Rahul Party time! 🎂🎉❤️🔥");
        expect(cleaned).not.toMatch(/[\u2728\u{1F31F}\u2B50\u{1F4AB}\u{1F496}]/u);
    });

    it("parses JSON wrapped in <think> tags and markdown fences", () => {
        const raw = `<think>Let's craft 3 Hinglish birthday wishes.</think>
\`\`\`json
{
  "items": [
    "Happy Birthday Rahul! Momos kab khila raha hai? 🥟🎉",
    "Yaar tu hamesha khush reh \u2728❤️",
    "Ek aur saal bada ho gaya! 🎂"
  ]
}
\`\`\``;
        const items = parseCuppyOutput(raw, "message");
        expect(items).toHaveLength(3);
        expect(items[0].text).toContain("Momos kab khila raha hai");
        expect(items[1].text).toBe("Yaar tu hamesha khush reh ❤️");
    });

    it("parses and normalizes 1-line Magic Auto-Build blueprints cleanly", () => {
        const raw = `<think>Building full surprise for Aman.</think>
\`\`\`json
{
  "name": "Aman \u2728",
  "nickname": "Gym Bro",
  "age": "22",
  "relationship": "Best Friend",
  "vibe": "hardcore-roast",
  "presentationStyle": "messenger",
  "theme": "neon",
  "soundtrack": "hindi_vocal",
  "finaleEffect": "fireworks",
  "roastLevel": 90,
  "message": "Abe Aman, 22 ka ho gaya par Goa plan abhi bhi pending hai! 🔥🎂",
  "memory": "Remember when we planned Goa at 2 AM over momos and nobody booked tickets? 😂",
  "quirks": ["Gym selfie addict", "Momos monster", "Cancels Goa plans"],
  "award": "CEO of Cancelled Goa Plans 🏆",
  "gratitude": "Thanks for always standing by me bhai ❤️",
  "promise": "Momos treat on me if you come on time!",
  "quiz": [{"q": "Which trip has Aman cancelled for 3 years?", "a": "Goa"}],
  "customSlug": "Aman Goa Kab Chalega!!",
  "previewText": "⚠️ Aman, akele mein kholna 😭👇",
  "cuppySummary": "Built Aman's full unfiltered surprise! 🧁"
}
\`\`\``;
        const ab = parseAutoBuildOutput(raw, { task: "autobuild", tone: "unfiltered", wishType: "birthday" });
        expect(ab).not.toBeNull();
        expect(ab!.name).toBe("Aman");
        expect(ab!.customSlug).toBe("aman-goa-kab-chalega");
        expect(ab!.quiz).toEqual([{ q: "Which trip has Aman cancelled for 3 years?", a: "Goa" }]);

        const draft = applyAutoBuild(newDraft("birthday"), ab!);
        expect(draft.step).toBe("review");
        expect(draft.recipient.name).toBe("Aman");
        expect(draft.configs.message?.text).toContain("Goa plan");
        expect(draft.configs.quirks?.items).toHaveLength(3);
    });

    it("builds cross-step story memory strictly from text blocks and never leaks photo/media URLs", () => {
        const d = newDraft("birthday");
        d.configs.photos = { items: [{ url: "https://res.cloudinary.com/demo/image/upload/secret-photo.jpg", type: "photo" }] };
        d.configs.voice = { audioUrl: "https://res.cloudinary.com/demo/video/upload/secret-voice.webm" };
        d.configs.quirks = { items: ["Steals hoodies", "Momos lover"] };
        d.configs.memory = { text: "Manali bus ride at 3 AM" };

        const memForMsg = buildStoryMemory(d, "message");
        expect(memForMsg).toContain("Steals hoodies");
        expect(memForMsg).toContain("Manali bus ride");
        expect(memForMsg).not.toContain("cloudinary");
        expect(memForMsg).not.toContain("secret-photo");
        expect(memForMsg).not.toContain("secret-voice");

        // Excludes current block being edited
        const memForMemory = buildStoryMemory(d, "memory");
        expect(memForMemory).not.toContain("Manali bus ride");
        expect(memForMemory).toContain("Steals hoodies");
    });

    it("routes all tasks to native-Hinglish gemini-3.5-flash-lite first with gemini-3.1-flash-lite and medium-reasoning Groq failovers", () => {
        expect(resolveEngineOrderForTask("message", "auto").slice(0, 3)).toEqual([
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "groq-gpt-oss-120b",
        ]);
        expect(resolveEngineOrderForTask("chat", "auto")[0]).toBe("gemini-3.5-flash-lite");
        expect(resolveEngineOrderForTask("autobuild", "auto")[0]).toBe("gemini-3.5-flash-lite");

        expect(resolveEngineOrderForTask("quirks", "auto").slice(0, 3)).toEqual([
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "groq-qwen3.8-27b",
        ]);
        expect(resolveEngineOrderForTask("award", "auto")[0]).toBe("gemini-3.5-flash-lite");
        expect(resolveEngineOrderForTask("whatsapp", "auto")[0]).toBe("gemini-3.5-flash-lite");

        expect(resolveEngineOrderForTask("message", "gemini")[0]).toBe("gemini-3.5-flash-lite");
        expect(resolveEngineOrderForTask("quirks", "groq")[0]).toBe("groq-gpt-oss-120b");
    });

    it("extracts applyText from Ask Cuppy co-director chat JSON while stripping banned emojis", () => {
        const raw = `{"items":[{"text":"Made it sharper and funnier for Aman! 🧁","applyText":"Abe Aman, 22 ka ho gaya par Goa plan abhi bhi pending hai \u2728😂🎂"}]}`;
        const parsed = parseCuppyOutput(raw, "chat");
        expect(parsed).toHaveLength(1);
        expect(parsed[0].text).toBe("Made it sharper and funnier for Aman! 🧁");
        expect(parsed[0].applyText).toBe("Abe Aman, 22 ka ho gaya par Goa plan abhi bhi pending hai 😂🎂");

        // Conversational / generic question mode: preserves multi-line explanation and leaves applyText undefined
        const convRaw = `{"items":[{"text":"Wish banane ke 3 simple steps hain:\\n1. Photos add karo\\n2. Blow the Candles game chuno\\n3. Voice note record karo! 🎂","applyText":""}]}`;
        const conv = parseCuppyOutput(convRaw, "chat");
        expect(conv).toHaveLength(1);
        expect(conv[0].text).toContain("\n1. Photos add karo\n2. Blow the Candles");
        expect(conv[0].applyText).toBeUndefined();

        // Markdown asterisks (* bullets, **bold**, *italic*, ### headings) are converted into clean structured bullets with zero raw *
        const mdRaw = `{"items":[{"text":"### Best Surprise Tips\\n* **Personal Joke:** Unka koi *funny* nickname daalo\\n* **Best Game:** \`Blow the Candles\` choose karo! ***","applyText":"*Happy Birthday* **Aman**! 🎂"}]}`;
        const mdParsed = parseCuppyOutput(mdRaw, "chat");
        expect(mdParsed).toHaveLength(1);
        expect(mdParsed[0].text).not.toContain("*");
        expect(mdParsed[0].text).not.toContain("#");
        expect(mdParsed[0].text).not.toContain("`");
        expect(mdParsed[0].text).toContain("• Personal Joke: Unka koi funny nickname daalo");
        expect(mdParsed[0].text).toContain("• Best Game: Blow the Candles choose karo!");
        expect(mdParsed[0].applyText).toBe("Happy Birthday Aman! 🎂");
    });

    it("provides curated local fallbacks for every task and unfiltered tones without banned emojis", () => {
        for (const task of ["message", "memory", "promise", "gratitude", "award", "quirks", "quiz", "whatsapp", "chat"] as const) {
            for (const tone of ["unfiltered", "flirty", "raw3am", "hinglish"] as const) {
                const items = buildCuratedFallback({ task, name: "Priya", tone });
                expect(items.length).toBeGreaterThan(0);
                for (const item of items) {
                    expect(item.text).not.toMatch(/[\u2728\u{1F31F}\u2B50\u{1F4AB}\u{1F496}]/u);
                }
            }
        }
    });
});
