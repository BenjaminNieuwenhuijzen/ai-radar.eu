/* Dashboard (assets/app.js): which posts count as model releases, which headlines are the
   same story, and what the Latest column picks. app.js is a browser script without exports,
   so the tests run its Taxonomy section and pickLatest() in a sandbox. Titles are real
   headlines from the feed (November 2026) that were classified or picked wrongly before. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { REPO } from "../match-news.mjs";

const src = readFileSync(`${REPO}/assets/app.js`, "utf8");
const slice = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return src.slice(i, j); };
const code = slice("/* ---------- Taxonomy", "const logoFor") + slice("const LATEST_PER_COMPANY", "function renderLatest");
const ctx = { LATEST_COUNT: 5 };
vm.createContext(ctx);
vm.runInContext(code.replace(/^const /gm, "var ") + ";this.api = { isModelUpdate, categorizeAll, storyWords, sameStory, pickLatest };", ctx);
const { isModelUpdate, categorizeAll, storyWords, sameStory, pickLatest } = ctx.api;
const release = title => isModelUpdate({ title, summary: "" });

test("model releases: announcements of a model count", () => {
  for (const t of ["Introducing Gemini 4 Neon", "Introducing GPT-6.2 Astra and Sol", "Gemini 4 Carbon is now available",
    "Introducing Claude Fable 5.2 and Claude Mythos 5.2", "Claude Opus 5.5", "Gemini 4 Argon: Built to solve your hardest problems",
    "Gemini 4 Carbon: Our next frontier model", "Introducing Mistral Large 4, Le Chonk.", "Announcing Cohere's Embed 5 Models",
    "Introducing Grok Voice Transcribe 2.0", "Introducing Shieldstral.", "EmbeddingGemma 2: an open, lightweight multimodal embedding model",
    "Introducing Muse Wonder & Muse Wonder Full: frontier models for agentic tasks", "Gemini 3.8 text-to-speech says hello",
    "Moonshot AI Releases Kimi K3.1 Pro Weights, Expanding Deployment Choices - TechNode"]) assert.ok(release(t), t);
});

test("model releases: stories that only name a model do not", () => {
  for (const t of ["Clay helps sales teams win with Codex and ChatGPT", "Richpanel helps companies automate 50% of support in 30 days",
    "Hebbia sees improvements in financial research with GPT-6 Astra", "See what 5 builders are making with Gemini 4 Neon",
    "Investigating Linux Vulnerabilities with GPT-6 Cyber", "DeepSeek V4 Pro vs GPT-5.6 Sol: Pricing, Benchmarks & Specs",
    "Kimi K3.5 Leak: Why the Next Kimi Thinks Less, Not More", "Kimi K4 Release Date: What We Know So Far",
    "Moonshot's Kimi K4 could slip to mid-2027 if it loses overseas computing", "DeepSeek V4 Pro Rewrites Shutdown Script in 40% of Tests",
    "Chinese AI model delays: reported risks for GLM-5.5 and Kimi K4", "Estonia warns public to avoid DeepSeek, Qwen and Botastico AI platforms",
    "GPT-6 models demonstrate intrinsic protein-design capabilities", "Data + AI Anywhere: AlloyDB Omni integration with local models",
    "Introducing harness adapters: adapt your favorite model to your harness", "Introducing Confidential Computing on Cohere Model Vault",
    "Our position on open-weights models", "‘KING’ Shah Rukh Khan at House of Instagram: Storytelling Lessons, Creative Risk-taking, and a New Song Release",
    "Introducing our 2026 annual report"]) assert.ok(!release(t), t);
  assert.ok(!categorizeAll({ title: "Clay helps sales teams win with Codex and ChatGPT", summary: "" }).includes("model"), "not under the Model releases chip");
});

test("stories: the same news from several outlets is one story, different news is not", () => {
  const same = (a, b) => sameStory(storyWords(a), storyWords(b));
  assert.ok(same("Nvidia CEO Jensen Huang visited DeepSeek for tech advice: Lee Kai-fu",
    "Kai-Fu Lee Reveals Jensen Huang Personally Visited DeepSeek Team to Seek Strategic AI Advice"));
  assert.ok(same("DeepSeek’s V4 Pro AI Blocks Fewer Shutdowns When Running With Safeguards - WinBuzzer",
    "DeepSeek V4 Pro Rewrites Shutdown Script in 40% of Tests - Forklog"), "outlet suffix and plural ignored");
  assert.ok(!same("Introducing Gemini 4 Neon", "Introducing Gemini 4 Hydrogen"), "two releases of one family are two stories");
  assert.ok(!same("DeepSeek’s V4 Pro AI Blocks Fewer Shutdowns When Running With Safeguards",
    "Nvidia CEO Jensen Huang visited DeepSeek for tech advice: Lee Kai-fu"));
});

test("Latest: newest first, one headline per story, at most two per company", () => {
  const co = id => ({ id });
  const post = (title, c, t) => ({ title, co: co(c), t });
  const posts = [
    post("DeepSeek’s V4 Pro AI Blocks Fewer Shutdowns When Running With Safeguards", "deepseek", 9),
    post("Nvidia CEO Jensen Huang visited DeepSeek for tech advice: Lee Kai-fu", "deepseek", 8),
    post("Kai-Fu Lee Reveals Jensen Huang Personally Visited DeepSeek Team to Seek Strategic AI Advice", "deepseek", 7),
    post("DeepSeek’s AI Resisted Shutdown Commands, Raising Questions Over Human Control", "deepseek", 6),
    post("DeepSeek V4 Pro Rewrites Shutdown Script in 40% of Tests", "deepseek", 5),
    post("Introducing Gemini 4 Neon", "google", 4), post("Introducing GPT-6.2 Astra and Sol", "openai", 3),
    post("Introducing Gemini 4 Hydrogen", "google", 2), post("Gemini 4 Carbon is now available", "google", 1)];
  assert.deepEqual([...pickLatest(posts).map(p => p.t)], [9, 8, 4, 3, 2], "one DeepSeek row per story (two stories), then the rest");
});
