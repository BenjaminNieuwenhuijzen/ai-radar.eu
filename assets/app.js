/* AI Radar front page (redesign 3 "The Paper").
   Plain JS, no dependencies, no build step. The page reads /data.json (rebuilt every two
   hours by a GitHub Action), when the build has an API key /digest.json for the lead
   stories, and /models/index.json for the Model History band. Everything is same-origin:
   no CDNs, proxies or analytics.

   Three screens share the page: the front page (lead story, radar, wire and the sections),
   the radar on its own, and the day-by-day list of results.

   Sections: config · companies & categories · helpers · taxonomy · storage · state · data ·
   render helpers · header · top stories · wire · radar · model releases · by company ·
   desks · chronicle · results · dispatcher · live updates · theme & motion · events · init. */
(function () {
"use strict";

/* An index.html cached from before assets/registry.js existed (the CDN keeps pages up to
   10 minutes) loads this file without the registry. Load it, then run this file once more. */
if (!window.AIRadarRegistry) {
  if (!window.__airadarRegistryRetry) {
    window.__airadarRegistryRetry = true;
    const reg = document.createElement("script");
    reg.src = "/assets/registry.js";
    reg.onload = () => { const again = document.createElement("script"); again.src = "/assets/app.js"; document.head.appendChild(again); };
    document.head.appendChild(reg);
  }
  return;
}

/* ---------- Config ---------- */
const TOP_STORIES = 5;            // the lead story and the four under it
const POSTS_PER_CARD = 4;         // a company desk: lead + 3 rows (phones: lead + 2)
const CARD_MAX = 12;              // posts in an expanded desk
const TIMELINE_PAGE = 50;         // list rows per "Load more"
const LATEST_COUNT = 8;           // rows in The Wire
const CONTACTS = 10;              // rows next to the big radar
const RELEASES = 4;               // cards under "Model releases"
const CHRONICLE = 9;              // models in the Model History band
const POLL_MS = 5 * 60 * 1000;    // background check for a new build
const FRESH_MS = 3500;            // how long new posts keep their highlight class
const HOUR = 3600000, DAY = 86400000, WEEK = 7 * DAY;
// Build schedule: cron "17 */2 * * *" (minute 17 of every even UTC hour). Same
// arithmetic as nextCronSlot() in scripts/build-feed.mjs.
const CRON_PERIOD_MS = 2 * HOUR, CRON_OFFSET_MS = 17 * 60000;
const nextSlot = t => (Math.floor((t - CRON_OFFSET_MS) / CRON_PERIOD_MS) + 1) * CRON_PERIOD_MS + CRON_OFFSET_MS;

const KEY_SAVED = "airadar-saved", KEY_THEME = "airadar-theme", KEY_MOTION = "airadar-motion";
// Keys of features the redesign dropped (feed cache, "new since last visit", company
// selection, manual card order, remembered view). Removed once so they don't linger.
const OBSOLETE_KEYS = ["ai-dashboard-cache-v3", "mm-seen-v1", "mm-companies-v1", "mm-order-v1", "mm-view"];

/* Logos, companies and logoFor() live in assets/registry.js, which index.html loads
   before this file; the Model History pages use the same registry. */
const REGISTRY = window.AIRadarRegistry;

/* Source labels per company type (the companies themselves come from the registry). */
const SRC_LABELS = {
  official: ["Official feed", "Read from the company's own feed(s)."],
  community: ["Community feed", "No official RSS feed; updates come from a community-maintained feed and may lag behind."],
  industry: ["Industry news", "Stories from across the AI world, aggregated from general AI news feeds: industry-wide, policy, society and emerging labs."]
};
const COMPANIES = REGISTRY.companies.map((c, order) => {
  const [srcLabel, srcTitle] = SRC_LABELS[c.aggregate ? "industry" : c.official ? "official" : "community"];
  return Object.assign({}, c, { order, srcLabel, srcTitle, aggregate: !!c.aggregate });
});
const COMPANY_BY_NAME = new Map(COMPANIES.map(c => [c.name, c]));
const COMPANY_BY_ID = new Map(COMPANIES.map(c => [c.id, c]));

// Category chips: label, the taxonomy key from categorizeAll(), and the URL slug.
const CATEGORIES = [
  { key: "all", label: "All", slug: "" },
  { key: "model", label: "Model releases", slug: "model-releases" },
  { key: "product", label: "Products", slug: "products" },
  { key: "onderzoek", label: "Research", slug: "research" },
  { key: "developer", label: "Developer", slug: "developer" },
  { key: "hardware", label: "Hardware", slug: "hardware" },
  { key: "applied", label: "Applied AI", slug: "applied-ai" },
  { key: "funding", label: "Business", slug: "business" },
  { key: "safety_policy", label: "Safety & policy", slug: "safety-policy" },
  { key: "overig", label: "Other", slug: "other" }
];
const CAT_BY_KEY = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));
const CAT_BY_SLUG = Object.fromEntries(CATEGORIES.filter(c => c.slug).map(c => [c.slug, c]));

/* "Across AI" items often centre on one tracked company; `about` names it so the right
   logo shows. Items with an `id` come from a build that sets `about` itself (no field =
   no tracked company), and normalize() uses that as is. Only older data.json files
   without ids are matched here: ABOUT_RULES and aboutCompany() are copies of the ones in
   scripts/build-feed.mjs (the reasons for each pattern are noted there) and must stay
   identical, same order and flags. */
const ABOUT_RULES = [
  ["OpenAI", /\b(OpenAI|ChatGPT|GPT-?\d)/i],
  ["OpenAI", /\b(Sora|Codex)\b/],
  ["Anthropic", /(?:^|[^\w-])(Anthropic|Claude)\b/i],
  ["Google (AI & DeepMind)", /\b(Google|DeepMind|Gemini|Alphabet)\b/],
  ["Meta AI", /\b(Meta|Llama|Zuckerberg)\b/],
  ["Microsoft AI", /\b(Microsoft|Copilot)\b/],
  ["NVIDIA", /\bNVIDIA\b/i],
  ["Hugging Face", /\bHugging ?Face\b/i],
  ["xAI (Grok)", /\b(xAI|Grok)\b/],
  ["Perplexity", /\bPerplexity\b/],
  ["Mistral AI", /\bMistral\b/],
  ["Cohere", /\bCohere\b/],
  ["DeepSeek", /\bDeepSeek\b/i],
  ["Moonshot AI (Kimi)", /\b(Moonshot AI|Kimi)\b(?! (Antonelli|R\u00e4ikk\u00f6nen|Raikkonen))/]
];
// The company mentioned earliest in the title wins, else earliest in the summary;
// "" when neither names a tracked company. On a tie the first rule listed wins.
function aboutCompany(title, summary) {
  for (const text of [title || "", summary || ""]) {
    let best = "", at = Infinity;
    for (const [company, re] of ABOUT_RULES) {
      const i = text.search(re);
      if (i !== -1 && i < at) { at = i; best = company; }
    }
    if (best) return best;
  }
  return "";
}

/* ---------- Helpers ---------- */
// Stable post id: must stay byte-identical to postId() in scripts/build-feed.mjs, so
// bookmarks and digest items keep pointing at the same post across builds.
const cyrb53 = (str, seed = 0) => {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
};
const postKey = link => (link || "").trim().replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();
const postId = link => cyrb53(postKey(link)).toString(36);

// Feed text is untrusted: everything interpolated into markup goes through here.
function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
const esc = escapeHtml;
// Only http(s) links become hrefs; images only as same-origin paths from the build.
const safeLink = s => (typeof s === "string" && /^https?:\/\/\S+$/i.test(s.trim()) ? s.trim() : "");
function safeImage(s) {
  if (typeof s !== "string") return "";
  s = s.trim();
  if (!s || s.startsWith("//") || s.includes("..") || /^[a-z][a-z0-9+.-]*:/i.test(s) || !/^[\w./-]+$/.test(s)) return "";
  return "/" + s.replace(/^\/+/, "");      // data.json paths are relative to the site root
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = n => String(n).padStart(2, "0");
// The whole site speaks UTC, like the build schedule in the header.
const hhmm = t => { const d = new Date(t); return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()); };
const shortDate = t => { const d = new Date(t); return DAYS[d.getUTCDay()].slice(0, 3) + " " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()].slice(0, 3); };
const dayLabel = t => { const d = new Date(t); return DAYS[d.getUTCDay()] + " " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()]; };
const dayKey = t => Math.floor(t / DAY);
const utcDay = t => new Date(t).toISOString().slice(0, 10);
function relShort(t, now) {
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return "now";
  if (m < 60) return m + "m";
  const h = Math.round(m / 60);
  if (h < 24) return h + "h";
  return Math.round(h / 24) + "d";
}
function relText(t, now, ago, dateOnly) {
  // Date-only posts (stored at 00:00 UTC) count in UTC days: no false hours.
  if (dateOnly) {
    const days = dayKey(now) - dayKey(t);
    return days <= 0 ? "today" : days === 1 ? "yesterday" : days + "d" + (ago ? " ago" : "");
  }
  const r = relShort(t, now);
  return ago ? (r === "now" ? "just now" : r + " ago") : r;
}
function fmtCountdown(sec) {
  return Math.floor(sec / 3600) + ":" + pad(Math.floor(sec / 60) % 60) + ":" + pad(sec % 60);
}
const $ = id => document.getElementById(id);

/* ---------- Taxonomy ---------- */
/* Model releases: posts that announce a model, not every post that names one. Naming a
   model was enough before, so "Model releases" filled up with customer stories ("Clay helps
   sales teams win with Codex"), comparisons, leaks, delays and benchmark tests. Now the
   TITLE needs a model (a versioned or known name, or a model word) and a release word, and
   none of the signs of a story about a model rather than its release. A title that is only
   a model name ("Claude Opus 5.5") counts too. A heuristic, not foolproof. */
const VERSION_PAT = /\b(gpt|claude|gemini|gemma|llama|grok|mistral(?: (?:large|medium|small))?|codex|sonar|veo|imagen|sora|deepseek|qwen|kimi[ -]?k|opus|sonnet|haiku|fable|mythos|nemotron|muse spark)[ -]?v?\d+(\.\d+)?\b/i;
const NAMED_MODEL = /\b(voxtral|magistral|sam[ -]?\d|glm-?\d|olmo\w*|diffusiongemma|gpt-image|seamless interaction|dinov?\d|granite[ -]?\d|molmo\w*|phi-?\d|qwen|paddleocr|speciesnet|weathernext|alphafold|alphago|command a\b|mai-\w+|embeddinggemma\w*|(?!mistral\b)\w+stral|north (?:small|mini|large)|cohere(?:'s)? (?:parse|transcribe|embed|rerank))\b/i;
const MODEL_WORDS = /\b(models?(?! vault| garden| hub| catalog)|llms?|foundation model|frontier model|reasoning model|multimodal|vision model|checkpoints?)\b/i;
const RELEASE_WORDS = /\b(introduc\w+|announc\w+|releas(e|es|ed|ing)|launch\w*|unveil\w*|debut\w*|now available|available (now|today|in|on|to|for)|generally available|general availability|in preview|rolling out|rolls out|open[- ]weights|open[- ]sourc\w+|is here|are here|meet|says? hello|our (next|new|latest|most)|new (model|family|version))\b/i;
const NOT_RELEASE = /(\bvs\.?(?=\s)|\bversus\b|\bcompar\w+|\bleak\w*|\brumou?r\w*|\breported(ly)?\b|\bdelay\w*|\bslips?\b|release date|what we know|\bcould\b|\bmight\b|\bexpected\b|\bhelps?\b|\bsees\b|\bcustomers?\b|case study|\bbuilders?\b|making with|\bhow (to|we|i)\b|\btutorial|\bguide\b|\btest(s|ed|ing)?\b|\bbenchmark\w*|\breview\w*|\binvestigat\w+|\bwarns?\b|\bbann?(ed|s)?\b|\bposition\b|\bpolicy\b)/i;
// A title without the trailing " - Outlet" that Google News adds.
const bareTitle = t => { const i = t.lastIndexOf(" - "); return i > 0 && t.length - i <= 60 ? t.slice(0, i) : t; };
// "Introducing Grok Voice Transcribe 2.0": a release word first, then a capitalised name with a
// version number (not a year).
const NAME_WITH_VERSION = /^(?:[Ii]ntroducing|[Aa]nnouncing|[Uu]nveiling|[Mm]eet)\b.*\b[A-Z][\w-]*(?: [A-Z][\w-]*)* v?\d{1,2}(?:\.\d+)?\b/;
function isModelUpdate(it) {
  const t = bareTitle(String(it.title || "").trim());
  if (NOT_RELEASE.test(t)) return false;
  const head = t.split(":")[0], tail = t.slice(head.length);
  const name = VERSION_PAT.exec(t) || NAMED_MODEL.exec(t);
  if (name) {
    if (RELEASE_WORDS.test(t)) return true;
    // Only a model name, also before a colon: "Claude Opus 5.5", "Gemini 4 Argon: Built to
    // solve your hardest problems" (at most one other word).
    const rest = head.replace(name[0], " ").split(/[^a-z0-9]+/i).filter(w => w && !/^(introducing|the|new|model)$/i.test(w));
    if (head.includes(name[0]) && rest.length <= 1) return true;
  }
  if (NAME_WITH_VERSION.test(t)) return true;
  // Otherwise the model word must be in what is introduced: before a colon, or after it as
  // "a/an/our … model" or in its first three words ("Muse Wonder: frontier models for agentic
// tasks"). "Introducing harness adapters: adapt your favorite model" introduces
  // adapters, not a model.
  return RELEASE_WORDS.test(head) && (MODEL_WORDS.test(head) ||
    MODEL_WORDS.test(/^:\s*(a|an|our)\b/i.test(tail) ? tail : tail.split(/\s+/).slice(0, 4).join(" ")));
}

/* Stories: several posts about the same news ("Jensen Huang visited DeepSeek", four
   outlets) count as one story. Two titles are the same story when they share at least
   three significant words, or all of the shorter one's ("Gemini 4 Neon" and "Gemini 4
   Hydrogen" share two of three: two stories). Light stemming ("shutdowns" =
   "shutdown"). Used to show at most one headline per story where posts are picked. */
const STORY_STOP = new Set(("a an and are as at be by can for from has have how in into is it its new not of on or " +
  "our over says than that the their this to up was what when who why will with you ai " +
  "introducing introduces announcing announces meet launches launching available").split(" "));
function storyWords(title) {
  const words = bareTitle(String(title || "")).toLowerCase().normalize("NFKD")
    .replace(/[’']s\b/g, "").match(/[a-z0-9][a-z0-9.+-]*[a-z0-9]|[a-z0-9]/g) || [];
  // Short words go, except versions ("v4", "k3"): they say a lot about which story it is.
  return new Set(words.filter(w => (w.length > 2 || /\d/.test(w)) && !STORY_STOP.has(w)).map(w => (w.length > 4 ? w.replace(/(es|s)$/, "") : w)));
}
function sameStory(a, b) {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared >= 3 || (shared >= 2 && shared === Math.min(a.size, b.size));
}

/* Category classification per post, based on title and summary. A post can have
   several categories; the first one is its primary label. An automated estimate. */
function categorizeAll(it) {
  const t = ((it.title || "") + " " + (it.summary || "")).toLowerCase();
  const cats = [];
  if (/(fundrais|\bfunding\b|\braise[sd]?\b|valuation|valued at|\bseries [abc]\b|\bipo\b|\bs-1\b|\bm&a\b|acquisition|acquir\w+|\bmerger\b|backed by|\binvest(ment|or|ed|ing)?\b|\bstake\b|\$\s?\d+(\.\d+)?\s?(b|bn|billion|m|mn|million)|\d+\s?gigawatt|partner(ship|s|ing|ed)?\b|collaborat\w+|\bdeal\b|in talks|\bmulls\b|\beyes\b|\bweighs\b|revenue|earnings|\bprofit|appoint\w*|board of directors|representative director|general manager|\bceo\b|\bcfo\b)/.test(t)) cats.push("funding");
  if (/(safety|\bsecur|cyber|threat|\bpolic(y|ies)|regulat|governance|privacy|misuse|jailbreak|red.?team|alignment|biodefense|guardrail|responsible ai|content moderation|\bteens?\b|child safety|\bminors?\b|age verif|watermark|confidential comput|blacklist|\bban(s|ned)?\b|sanction|export control|national security|security risk|antitrust|lawsuit|\bchina\b|chinese|beijing|\bmilitary\b|espionage)/.test(t)) cats.push("safety_policy");
  if (/(\bgpus?\b|\bchips?\b|\bhardware\b|blackwell|\bcuda\b|\bkernels?\b|instinct|\bmi3\d\d|\bmtia\b|\btpu\b|data cent|datacenter|data center|\bgigawatt|\bcompute\b|infrastructure|ai factor|infiniband|optical backbone|silicon|\bwafer|\bfab\b|semiconductor|accelerat\w*|private cloud compute|\brtx\b|interconnect|fusion kernel|robot\w*|sovereign|supercomput\w*|\bgrid\b|on-device)/.test(t)) cats.push("hardware");
  if (isModelUpdate(it)) cats.push("model");
  if (/(benchmark\w*|mlperf|leaderboard|state.of.the.art|\bsota\b|\beval(uation|s)?\b|\bpaper\b|arxiv|\bresearch\b|scaling law|ablation|\bstudy\b|novel method|theorem|hypothesis|we trained|reasoning|self-supervised|interpretability|\bscience\b|scientific|biolog\w*|genom\w*|chemist\w*|chemistry|physics|mathemat\w*|protein|molecul\w*|neuron\w*|\bbrain\b|quantum|forecasting|simulat\w*)/.test(t)) cats.push("onderzoek");
  if (/(how to|how-to|tutorial|\bguide\b|developer.s guide|walkthrough|deep dive|explained|recipe|cookbook|getting started|step.by.step|fine-tun\w*|\blora\b|quantiz\w*|profiling|pytorch|transformers\.js|\btensors?\b|softmax|low-precision|\bsdk\b|\bapis?\b|integrat\w+|connector|\bextensions?\b|\bmigrat\w+|\bmcp\b|build(ing)? (a|your)|code review|\bdebug|agent framework|agent platform|orchestrat\w*|\ba2a\b|agent skills|scaffold|\bharness\b|multi-agent|\binference\b|continuous batching|distributed (ai )?training|\bembeddings?\b)/.test(t)) cats.push("developer");
  if (/(uses ai|using ai|ai-powered|powered by ai|\bhelps?\b|how .* uses|diagnos\w*|\bpatient|clinic\w*|hospital|\bdiseases?\b|genetic|\bdrugs?\b|medicine|cancer|\bhealth\b|conservation|wildlife|species|\bclimate|weather|\bstorms?\b|\bflood|restoration|case study|customer|deploy\w*|real-world|freelanc|aged care|\bfans\b|race operations|\beducation\b|farming|agricultur\w*|insurance|\bretail\b|\bfinance\b|\blegal\b|government|public sector|workforce|\bjobs\b)/.test(t)) cats.push("applied");
  if (/(new feature|\bfeatures?\b|now available|available now|rolling out|\brollout|general availability|\bbeta\b|\bpreview\b|redesign|custom voice|custom skills|\bmemories\b|record & replay|spend controls|usage analytics|scheduling|subscription|pricing|open.sourc\w*|\bapps?\b|desktop|\bupdates?\b|\blaunch\w*|introduc\w+|\bagents?\b|agentic|generally available|\bis here\b|available to)/.test(t)) cats.push("product");
  return cats.length ? cats : ["overig"];
}

const logoFor = REGISTRY.logoFor;

/* ---------- Storage ---------- */
// localStorage can throw (private mode, blocked site data); every access is guarded.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not persisted */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* nothing to remove */ } }
};
function migrateStorage() {
  // Bookmarks used to be stored as links (mm-saved-v1); they are now post ids.
  if (store.get(KEY_SAVED) === null) {
    try {
      const old = JSON.parse(store.get("mm-saved-v1"));
      if (Array.isArray(old)) {
        const ids = old.filter(l => typeof l === "string" && l).map(postId);
        store.set(KEY_SAVED, JSON.stringify([...new Set(ids)]));
      }
    } catch (e) { /* unreadable old value: start empty */ }
  }
  store.del("mm-saved-v1");
  store.del("mm-theme");          // migrated by the pre-paint script in index.html
  OBSOLETE_KEYS.forEach(k => store.del(k));
}
function loadSaved() {
  try {
    const a = JSON.parse(store.get(KEY_SAVED));
    return new Set(Array.isArray(a) ? a.filter(x => typeof x === "string") : []);
  } catch (e) { return new Set(); }
}

/* ---------- State ---------- */
const state = {
  data: null,             // the data.json on screen
  posts: [],              // normalised posts, newest first
  byId: new Map(),
  latest: null,           // newest data.json seen by polling (may hold pending posts)
  pendingPosts: null,     // normalised posts of `latest`, waiting for the pill click
  pendingIds: [],
  fresh: new Set(),       // ids highlighted after the pill click
  digest: null,           // valid, recent digest.json v2 or null
  view: "front",          // "front" | "radar" | "timeline" (URL)
  cat: "all",             // category key (URL)
  company: "",            // company id: the list limited to one company (URL)
  query: "",
  savedOnly: false,       // (URL)
  searchOpen: false,      // phones: the search field is on screen
  range: "7d",            // the big radar's range
  chronicle: undefined,   // the Model History band: undefined = not asked yet, null = not there
  saved: new Set(),
  expanded: {},           // company id -> expanded desk
  shown: TIMELINE_PAGE,   // list rows rendered
  motion: true,
  loaded: false,
  failed: false,          // last refresh failed
  lastCheck: 0,
  nextRefreshAt: nextSlot(Date.now())
};

/* ---------- Data ---------- */
async function fetchData() {
  // no-cache revalidates with the server (ETag) instead of busting the cache.
  const res = await fetch("/data.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("data.json: HTTP " + res.status);
  const data = await res.json();
  if (!data || !Array.isArray(data.items)) throw new Error("data.json: no items");
  return data;
}

// digest.json only exists when the build has an API key. data.json says whether it
// does ("digest": true), so the file is only requested when it is really there.
async function fetchDigest(data) {
  if (!data || data.digest !== true) return null;
  try {
    const res = await fetch("/digest.json", { cache: "no-cache" });
    if (!res.ok) return null;
    const d = await res.json();
    const now = Date.now();
    const recent = d && (d.date === utcDay(now) || d.date === utcDay(now - DAY));
    return d && d.v === 2 && recent && Array.isArray(d.items) && d.items.length ? d : null;
  } catch (e) { return null; }
}

function normalize(data) {
  const out = [], seen = new Set();
  for (const it of data.items) {
    const co = it && COMPANY_BY_NAME.get(it.company);
    if (!co) continue;                                   // unknown company: ignored
    const link = safeLink(it.link);
    const t = Date.parse(it.date);
    if (!link || !isFinite(t)) continue;                 // nothing to open or to place in time
    // Ids end up in attributes and selectors: accept only the build's base-36 format.
    // A valid id also marks the current data format (see ABOUT_RULES).
    const built = typeof it.id === "string" && /^[0-9a-z]{1,16}$/.test(it.id);
    const id = built ? it.id : postId(link);
    if (seen.has(id)) continue;
    seen.add(id);
    const rawTitle = String(it.title || "").trim(), summary = String(it.summary || "").trim();
    let title = rawTitle, via = String(it.source || "").trim();
    // Google News titles end in " - Outlet": show the outlet as the source instead.
    if (via === "Google News") {
      const i = title.lastIndexOf(" - ");
      if (i > 0 && title.length - i <= 60) { via = title.slice(i + 3).trim(); title = title.slice(0, i).trim(); }
    }
    if (!title) continue;
    const d = new Date(t);
    // Date-only feeds are stored at exactly 00:00:00 UTC: don't print a fake time.
    const dateOnly = !d.getUTCHours() && !d.getUTCMinutes() && !d.getUTCSeconds() && !d.getUTCMilliseconds();
    const raw = { title: rawTitle, summary };
    let about = null;
    if (co.aggregate) {
      // The build's verdict when there is one (no `about` = none), derived only for old data.
      const name = built ? it.about : aboutCompany(rawTitle, summary);
      about = (typeof name === "string" && COMPANY_BY_NAME.get(name)) || null;
      if (about && about.aggregate) about = null;
    }
    out.push({
      id, co, title, link, t, dateOnly, desc: summary, image: safeImage(it.image), via, about,
      thirdParty: String(it.source || "").trim() === "Google News",
      cats: categorizeAll(raw), model: isModelUpdate(raw),
      hay: (title + " " + summary + " " + co.display + " " + co.name).toLowerCase()
    });
  }
  return out.sort((a, b) => b.t - a.t);
}

function applyData(data, posts) {
  state.data = data;
  state.latest = data;
  state.posts = posts;
  state.byId = new Map(posts.map(p => [p.id, p]));
  state.pendingPosts = null;
  state.pendingIds = [];
  const next = Date.parse(data.nextFetchAt), now = Date.now();
  state.nextRefreshAt = next > now ? next : nextSlot(now);
  renderStatus();
  renderChipCounts();
  updateSavedBtn();
}

function filtered() {
  const q = state.query.trim().toLowerCase();
  return state.posts.filter(p =>
    (state.cat === "all" || p.cats.includes(state.cat)) &&
    (!state.company || p.co.id === state.company) &&
    (!state.savedOnly || state.saved.has(p.id)) &&
    (!q || p.hay.includes(q)));
}

/* ---------- Render helpers ---------- */
const BOOKMARK = '<svg class="bm" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
const freshClass = p => (state.fresh.has(p.id) ? " is-fresh" : "");
const fullDate = p => shortDate(p.t) + " " + new Date(p.t).getUTCFullYear() + (p.dateOnly ? "" : ", " + hhmm(p.t) + " UTC");

// Google News posts name their outlet; a company's own post shows the site it is on.
function sourceOf(p) {
  if (p.thirdParty && p.via) return p.via;
  try { return new URL(p.link).hostname.replace(/^www\./, ""); } catch (e) { return p.via || p.co.display; }
}

// Metadata label: the post's primary category, or the active chip when the post has it.
function catLabel(p) {
  const k = state.cat !== "all" && p.cats.includes(state.cat) ? state.cat : p.cats[0];
  return CAT_BY_KEY[k].label;
}

function logoBox(co, size) {
  return `<span class="logo logo-${size}" aria-hidden="true">${logoFor(co.logo)}</span>`;
}
function initials(via) {
  return String(via || "").replace(/^the\s+/i, "").replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "AI";
}
// Across AI posts show the logo of the company they are about, else the outlet's initials.
function postLogo(p, size) {
  if (p.about) return logoBox(p.about, size);
  if (p.co.aggregate) return `<span class="logo logo-${size} logo-initials" aria-hidden="true">${esc(initials(p.via))}</span>`;
  return logoBox(p.co, size);
}

// Image box with a fixed aspect; missing or broken images show the logo on --soft.
const fallbackKey = p => (p.about || p.co).id;
function fallbackHtml(key) {
  const co = COMPANY_BY_ID.get(key) || COMPANY_BY_ID.get("across");
  return `<span class="media-fb" aria-hidden="true">${logoFor(co.logo)}</span>`;
}
function mediaHtml(p, cls, opts = {}) {
  const inner = p.image
    ? `<img src="${esc(p.image)}" alt="" ${opts.eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'} decoding="async">`
    : fallbackHtml(fallbackKey(p));
  const attrs = `class="media ${cls}" data-fb="${fallbackKey(p)}"`;
  // A second link to the same post: kept out of the tab order and the accessibility tree.
  return opts.link
    ? `<a ${attrs} href="${esc(p.link)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${inner}</a>`
    : `<span ${attrs}>${inner}</span>`;
}

function relHtml(p, ago) {
  return `<time class="rel" datetime="${new Date(p.t).toISOString()}" data-t="${p.t}"${ago ? " data-ago" : ""}${p.dateOnly ? " data-day" : ""} title="${esc(fullDate(p))}">${relText(p.t, Date.now(), ago, p.dateOnly)}</time>`;
}
const metaHtml = p => `<span class="meta">${esc(catLabel(p))} · ${relHtml(p)}</span>`;

// The name says which post; aria-pressed carries the state. Only the tooltip changes.
const saveTip = on => (on ? "Remove from saved" : "Save post");
function saveHtml(p) {
  const on = state.saved.has(p.id);
  return `<button type="button" class="save" data-save="${p.id}" aria-pressed="${on}" aria-label="Save: ${esc(p.title)}" title="${saveTip(on)}">${BOOKMARK}</button>`;
}

/* ---------- Header ---------- */
// The masthead reads like a paper's: an edition per six hours of UTC, numbered by the day.
const EDITIONS = ["Night edition", "Morning edition", "Afternoon edition", "Evening edition"];
const dayOfYear = t => Math.floor((t - Date.UTC(new Date(t).getUTCFullYear(), 0, 0)) / DAY);
const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
function renderStatus() {
  const d = state.data, now = Date.now();
  const at = d ? Date.parse(d.lastFetchedAt || d.generated) : NaN;
  const time = isFinite(at) ? hhmm(at) : "--:--";
  el.updated.innerHTML = "Updated <strong>" + time + " UTC</strong>";
  // "Sources" = the build's feed count (data.json "sources"); older data lacks it,
  // then the number of company desks stands in.
  const feeds = d && d.sources > 0 ? d.sources : COMPANIES.length;
  el.sources.textContent = feeds + " sources";
  el.sources.title = d && d.sources > 0
    ? d.sources + " source feeds behind " + (COMPANIES.length - 1) + " companies and Across AI"
    : (COMPANIES.length - 1) + " companies plus Across AI";
  el.live.classList.toggle("is-offline", state.failed);
  el.liveLabel.textContent = state.failed ? "Offline" : "Live";

  const ref = isFinite(at) ? at : now, dt = new Date(ref), today = new Date(now);
  const edition = EDITIONS[Math.floor(dt.getUTCHours() / 6)];
  el.editionName.textContent = edition;
  el.editionText.textContent = "No. " + dayOfYear(ref) + " of " + dt.getUTCFullYear() + " · " + (COMPANIES.length - 1) + " companies, " +
    (d && d.sources > 0 ? d.sources + " feeds, " : "") + "refreshed every two hours.";
  el.dateLong.textContent = DAYS[today.getUTCDay()] + ", " + today.getUTCDate() + " " + MONTHS[today.getUTCMonth()] + " " + today.getUTCFullYear();
  el.dateEdition.textContent = isFinite(at) ? edition + " · " + time + " UTC" : "";
  el.mastStatus.textContent = state.failed ? "Offline · showing " + time + " UTC" : shortDate(now) + " · Updated " + time + " UTC";
  el.mastStatus.parentElement.classList.toggle("is-offline", state.failed);
  if (d) {
    el.count24.textContent = state.posts.filter(p => p.t <= now + HOUR && now - p.t <= DAY).length;
    el.countModels.textContent = state.posts.filter(p => p.model && now - p.t <= WEEK).length;
  }
}

// Every second: the countdown. At zero, check for the new build and move to the next slot.
function tick() {
  const now = Date.now();
  if (state.nextRefreshAt <= now) {
    state.nextRefreshAt = nextSlot(now);
    poll();
  }
  el.countdown.textContent = fmtCountdown(Math.max(0, Math.ceil((state.nextRefreshAt - now) / 1000)));
}

// Every minute: relative times ("12m", "3h") without re-rendering.
function refreshRelTimes() {
  const now = Date.now();
  document.querySelectorAll("time.rel").forEach(n => {
    const s = relText(+n.dataset.t, now, n.hasAttribute("data-ago"), n.hasAttribute("data-day"));
    if (n.textContent !== s) n.textContent = s;
  });
}

/* ---------- Top stories: the lead and the four stories under it ---------- */
// Stories come from the digest (AI-written text) when there is a recent one, else they
// are picked automatically: recent model releases first, then research and product news,
// one per company, with image. Only a company's own feeds, and only those three kinds of
// update: a celebrity event, a conference teaser or an outlet's headline is not a top story,
// so fewer than five stories is fine.
function pickTop() {
  const d = state.digest;
  if (d) {
    const stories = [];
    for (const it of d.items) {
      const p = it && state.byId.get(it.sourcePostId);
      if (!p || stories.length >= TOP_STORIES) continue;
      stories.push({ post: p, title: String(it.title || p.title), text: String(it.text || "") });
    }
    if (stories.length) return { digest: true, stories };
  }
  const now = Date.now(), picks = [], used = new Set();
  const withImage = state.posts.filter(p => p.image && p.t <= now + HOUR && isTopStory(p));
  const take = (list, pred) => {
    for (const p of list) {
      if (picks.length >= TOP_STORIES) return;
      if (!used.has(p.co.id) && pred(p)) { picks.push(p); used.add(p.co.id); }
    }
  };
  for (const hours of [72, 168]) {        // widen to 7 days only when 72 hours is too thin
    if (picks.length >= TOP_STORIES) break;
    const recent = withImage.filter(p => now - p.t <= hours * HOUR);
    take(recent, p => p.model);
    take(recent, () => true);
  }
  // A week without a single top story: the newest post leads, so the page never opens empty.
  if (!picks.length && state.posts.length) picks.push(state.posts[0]);
  return { digest: false, stories: picks.map(p => ({ post: p, title: p.title, text: p.desc })) };
}

// A top story, from the company's own feed (not Google News, not Across AI): a model release,
// a product post that announces something, or a research post. Videos only for a model
// release: the channels are full of office hours, livestreams and teasers.
const ANNOUNCES = /\b(introduc\w+|announc\w+|launch\w*|unveil\w*|now available|available (now|today|in|on|to|for)|rolling out|rolls out|comes to|coming to|is here|are here|meet|new)\b/i;
function isTopStory(p) {
  if (p.co.aggregate || p.thirdParty) return false;
  if (p.model) return true;
  if (/youtube|video/i.test(p.via)) return false;
  return p.cats[0] === "onderzoek" || (p.cats[0] === "product" && ANNOUNCES.test(p.title));
}

const linkAttrs = p => `href="${esc(p.link)}" target="_blank" rel="noopener"`;
const kickerHtml = (red, p) => `<p class="kicker"><span class="kicker-red">${esc(red)}</span><span class="kicker-co">${esc(p.co.display)}</span></p>`;
const longDay = p => { const d = new Date(p.t); return DAYS[d.getUTCDay()] + " " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()]; };

function leadStoryHtml(s, pick) {
  const p = s.post, text = s.text.trim(), long = text.length > 170;
  const badge = pick.digest
    ? `<span class="badge" title="Written by an AI model from the linked posts. Check the original before relying on it.">AI-generated</span>`
    : `<span class="badge" title="Picked automatically from the companies' own posts: recent model releases first, then research and product news, one per company. Not AI-generated.">Auto-selected</span>`;
  const words = storyWords(p.title);
  const more = state.posts.filter(q => q.co.id === p.co.id && q.id !== p.id && !sameStory(words, storyWords(q.title))).slice(0, 3);
  return `<p class="kicker"><span class="kicker-red">Lead story · ${esc(CAT_BY_KEY[p.cats[0]].label)}</span><span class="kicker-co">${esc(p.co.display)}</span>${badge}</p>
<h2 class="lead-title"><a ${linkAttrs(p)}>${esc(s.title)}</a></h2>
${text && !long ? `<p class="lead-deck">${esc(text)}</p>` : ""}
<p class="byline">${postLogo(p, 16)}<strong>${esc(p.co.display)}</strong><span>${esc(sourceOf(p))}</span><span>${longDay(p)}</span>${relHtml(p, true)}${saveHtml(p)}</p>
${p.image ? mediaHtml(p, "media-lead", { link: true, eager: true }) : ""}
${long ? `<p class="lead-text">${esc(text)}</p>` : ""}
<p class="lead-read"><a class="more-link" ${linkAttrs(p)}>Read at ${esc(sourceOf(p))}<span class="visually-hidden">: ${esc(p.title)}</span> →</a></p>
${more.length ? `<div class="more-on"><h3 class="label">More from ${esc(p.co.display)}</h3>${more.map(q =>
    `<a class="more-on-row post${freshClass(q)}" ${linkAttrs(q)}><span class="more-on-title">${esc(q.title)}</span>${metaHtml(q)}</a>`).join("")}</div>` : ""}`;
}

function storyHtml(s) {
  const p = s.post;
  return `<article class="story post${freshClass(p)}">
  ${mediaHtml(p, "media-story", { link: true })}
  ${kickerHtml(CAT_BY_KEY[p.cats[0]].label, p)}
  <h3 class="story-title"><a ${linkAttrs(p)}>${esc(s.title)}</a></h3>
  ${s.text ? `<p class="story-desc">${esc(s.text)}</p>` : ""}
  <p class="story-foot"><span class="meta">${esc(sourceOf(p))} · ${relHtml(p, true)}</span>${saveHtml(p)}</p>
</article>`;
}

let topKey = "";
function renderTop() {
  const pick = pickTop(), [lead, ...rest] = pick.stories;
  const key = pick.stories.map(s => s.post.id + s.title).join("|") + pick.digest + [...state.fresh].join();
  if (key === topKey) return;               // same stories: keep the images on screen
  topKey = key;
  el.leadStory.removeAttribute("aria-busy");
  el.leadStory.hidden = !lead;
  el.leadStory.innerHTML = lead ? leadStoryHtml(lead, pick) : "";
  el.secondRow.hidden = !rest.length;
  el.secondRow.innerHTML = rest.map(storyHtml).join("");
}

/* ---------- The Wire (latest) ---------- */
// Clock time like a wire feed; date-only posts show their day instead of a fake 00:00.
function latestTime(p) {
  const d = new Date(p.t);
  return p.dateOnly ? d.getUTCDate() + " " + MONTHS[d.getUTCMonth()].slice(0, 3) : hhmm(p.t);
}
// The newest posts, but one headline per story and at most LATEST_PER_COMPANY per company:
// five outlets on the same DeepSeek news are one row, not the whole column.
const LATEST_PER_COMPANY = 2;
function pickLatest(posts) {
  const picks = [], perCo = new Map();
  for (const p of posts) {
    if (picks.length >= LATEST_COUNT) break;
    if ((perCo.get(p.co.id) || 0) >= LATEST_PER_COMPANY) continue;
    const words = storyWords(p.title);
    if (picks.some(q => sameStory(words, q.words))) continue;
    picks.push({ p, words });
    perCo.set(p.co.id, (perCo.get(p.co.id) || 0) + 1);
  }
  return picks.map(x => x.p);
}
function renderLatest() {
  el.latestList.innerHTML = pickLatest(state.posts).map(wireRowHtml).join("");
}
function wireRowHtml(p) {
  return `<a class="wire-row post${freshClass(p)}" ${linkAttrs(p)}>
  <time class="wire-time" datetime="${new Date(p.t).toISOString()}" title="${esc(fullDate(p))}">${latestTime(p)}</time>
  <span class="wire-body"><span class="wire-co">${esc(p.co.display)}${p.about ? " · " + esc(p.about.display) : ""}</span><span class="wire-title">${esc(p.title)}</span><span class="meta">${esc(sourceOf(p))} · ${relHtml(p, true)}</span></span>
</a>`;
}

/* ---------- The Radar ---------- */
/* Every post in the range is a dot: the angle is its company's sector (busiest company
   first, clockwise from the top), the distance from the centre its age. The three rings
   are not linear: the newest part of the range gets the most room. A post keeps its place
   within its sector from one build to the next (the offset comes from its id). */
const RANGES = {
  "24h": { ms: DAY, rings: [[6 * HOUR, "6h"], [12 * HOUR, "12h"], [DAY, "24h"]], label: "Last 24 hours", words: "the last 24 hours" },
  "7d": { ms: WEEK, rings: [[DAY, "24h"], [3 * DAY, "3d"], [WEEK, "7d"]], label: "Last 7 days", words: "the last 7 days" },
  "30d": { ms: 30 * DAY, rings: [[WEEK, "7d"], [14 * DAY, "14d"], [30 * DAY, "30d"]], label: "Last 30 days", words: "the last 30 days" }
};
const unit = s => cyrb53(s) / 9007199254740992;          // 0..1, stable per string
const shortName = co => co.display.replace(/ AI$/, "");
function radarModel(rangeKey) {
  const range = RANGES[rangeKey], now = Date.now();
  const posts = state.posts.filter(p => p.t <= now + HOUR && now - p.t <= range.ms);
  const count = new Map();
  posts.forEach(p => count.set(p.co.id, (count.get(p.co.id) || 0) + 1));
  const order = [...COMPANIES].sort((a, b) => (count.get(b.id) || 0) - (count.get(a.id) || 0) || a.order - b.order);
  const slot = new Map(order.map((c, k) => [c.id, k])), n = order.length;
  const [b1, b2, b3] = range.rings.map(r => r[0]);
  const rOf = age => (age <= b1 ? 0.06 + 0.34 * (age / b1) : age <= b2 ? 0.40 + 0.30 * ((age - b1) / (b2 - b1)) : 0.70 + 0.27 * ((age - b2) / (b3 - b2)));
  const dots = posts.map(p => {
    const age = Math.max(0, now - p.t);
    const a = ((slot.get(p.co.id) + 0.14 + 0.72 * unit(p.id)) / n) * 2 * Math.PI - Math.PI / 2;
    const r = Math.min(0.97, Math.max(0.05, rOf(age) + (unit(p.id + "r") - 0.5) * 0.03));
    return { p, x: r * Math.cos(a), y: r * Math.sin(a), tier: age <= b1 ? 0 : age <= b2 ? 1 : 2 };
  });
  return { range, posts, order, count, dots, n };
}

// The scope as SVG, 400 x 400 user units. bare = the small teaser: no labels, no links.
function scopeSvg(m, bare) {
  const C = 200, S = bare ? 196 : 138, f = v => v.toFixed(1);
  const posts = m.posts.length;
  let s = `<svg class="scope${bare ? " scope-bare" : ""}" viewBox="0 0 400 400" ${bare ? 'aria-hidden="true"' : `role="group" aria-label="Radar of ${m.range.words}: ${plural(posts, "post", "posts")}, newest in the centre, one sector per company. The same posts are listed next to it."`} focusable="false">`;
  s += `<circle class="sc-face" cx="200" cy="200" r="${S}"/><circle class="sc-ring" cx="200" cy="200" r="${f(S * 0.7)}"/><circle class="sc-ring sc-core" cx="200" cy="200" r="${f(S * 0.4)}"/>`;
  for (let k = 0; k < m.n; k++) {
    const a = (k / m.n) * 2 * Math.PI - Math.PI / 2;
    s += `<line class="sc-sector" x1="200" y1="200" x2="${f(C + S * Math.cos(a))}" y2="${f(C + S * Math.sin(a))}"/>`;
  }
  // The sweep: a fading trail behind the hand, eight slices of 8.5 degrees.
  const at = deg => { const r = (deg * Math.PI) / 180; return f(C + S * Math.sin(r)) + " " + f(C - S * Math.cos(r)); };
  s += `<g class="sc-sweep" aria-hidden="true">`;
  for (let i = 0; i < 8; i++) s += `<path d="M200 200L${at(-(i + 1) * 8.5)}A${S} ${S} 0 0 1 ${at(-i * 8.5)}Z" fill-opacity="${(0.26 * (1 - (i + 0.5) / 8)).toFixed(3)}"/>`;
  s += `<line x1="200" y1="200" x2="200" y2="${C - S}"/></g>`;
  // Model releases last, so they sit on top of the ordinary dots.
  const dots = [...m.dots].sort((a, b) => Number(a.p.model) - Number(b.p.model) || b.tier - a.tier);
  for (const d of dots) {
    const cx = f(C + S * d.x), cy = f(C + S * d.y);
    const shape = d.p.model
      ? `<circle class="sc-rel-ring" cx="${cx}" cy="${cy}" r="${bare ? 4.5 : 6}"/><circle class="sc-rel-core" cx="${cx}" cy="${cy}" r="${bare ? 1.7 : 2.4}"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${bare ? 2.2 : 3}"/>`;
    s += bare
      ? `<g class="sc-dot sc-t${d.tier}${d.p.model ? " sc-rel" : ""}">${shape}</g>`
      : `<a class="sc-dot sc-t${d.tier}${d.p.model ? " sc-rel" : ""}" ${linkAttrs(d.p)} tabindex="-1" aria-hidden="true" data-dot="${d.p.id}">${shape}</a>`;
  }
  s += `<circle class="sc-now-halo" cx="200" cy="200" r="${bare ? 6 : 7.5}"/><circle class="sc-now" cx="200" cy="200" r="${bare ? 3.5 : 4.5}"/>`;
  if (!bare) {
    m.range.rings.forEach(([, text], i) => {
      const r = [0.4, 0.7, 1][i];
      s += `<text class="sc-ringlabel${i ? "" : " sc-ringlabel-core"}" x="200" y="${f(C - S * r + (i === 2 ? 13 : 3.5))}" text-anchor="middle" aria-hidden="true">${text}</text>`;
    });
    m.order.forEach((co, k) => {
      const a = ((k + 0.5) / m.n) * 2 * Math.PI - Math.PI / 2, cx = Math.cos(a), sy = Math.sin(a), n = m.count.get(co.id) || 0;
      const x = f(C + (S + 9) * cx), y = C + (S + 9) * sy + (sy < -0.3 ? -16 : sy > 0.3 ? 12 : -2);
      const anchor = cx > 0.3 ? "start" : cx < -0.3 ? "end" : "middle";
      s += `<a class="sc-label" href="/?company=${co.id}" data-company="${co.id}" aria-label="${esc(co.display)}: ${plural(n, "post", "posts")}. Show only these."><text x="${x}" y="${f(y)}" text-anchor="${anchor}"><tspan class="sc-name">${esc(shortName(co))}</tspan><tspan class="sc-n" x="${x}" dy="13">${n}</tspan></text></a>`;
    });
  }
  return s + "</svg>";
}

function radarStatsHtml(m) {
  const now = Date.now(), top = m.order[0], topN = m.count.get(top.id) || 0;
  const day = state.posts.filter(p => p.t <= now + HOUR && now - p.t <= DAY).length;
  const models = m.posts.filter(p => p.model).length;
  return `<div><strong>${day}</strong><span>posts in 24 hours</span></div>
<div><strong class="is-red">${models}</strong><span>model ${models === 1 ? "story" : "stories"} · ${esc(m.range.label.toLowerCase())}</span></div>
<div><strong class="is-name">${topN ? esc(shortName(top)) : "–"}</strong><span>busiest desk · ${topN}</span></div>`;
}

// "This week by category": a post counts under each of its categories; a row filters the page.
function renderCatBars() {
  const now = Date.now(), counts = new Map();
  for (const p of state.posts) if (now - p.t <= WEEK && p.t <= now + HOUR) for (const c of p.cats) counts.set(c, (counts.get(c) || 0) + 1);
  const rows = CATEGORIES.filter(c => c.key !== "all" && counts.get(c.key)).sort((a, b) => counts.get(b.key) - counts.get(a.key));
  const max = rows.length ? counts.get(rows[0].key) : 1;
  el.catBars.hidden = !rows.length;
  el.catBars.innerHTML = `<h3 class="label">This week by category</h3>` + rows.map(c => {
    const n = counts.get(c.key);
    return `<button type="button" class="bar-row${c.key === "model" ? " is-red" : ""}" data-cat="${c.key}" title="Show ${esc(c.label)}"><span class="bar-name">${esc(c.label)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, Math.round((100 * n) / max))}%"></span></span><span class="bar-n">${n}</span></button>`;
  }).join("");
}

function renderRadarFront() {
  const m = radarModel("7d");
  el.scopeFront.innerHTML = scopeSvg(m, false);
  el.scopeTeaser.innerHTML = scopeSvg(m, true);
  el.radarStats.innerHTML = radarStatsHtml(m);
  el.radarNote.textContent = m.range.label + " · " + plural(m.posts.length, "post", "posts");
  const now = Date.now(), models = m.posts.filter(p => p.model).length;
  const day = m.posts.filter(p => now - p.t <= DAY).length;
  el.teaserLine.innerHTML = `<strong>${plural(day, "post", "posts")}</strong> in 24 hours, <strong class="is-red">${models} model ${models === 1 ? "story" : "stories"}</strong> this week.`;
  renderCatBars();
}

function renderRadarView() {
  const m = radarModel(state.range);
  el.scopeBig.innerHTML = scopeSvg(m, false);
  el.radarStatsBig.innerHTML = radarStatsHtml(m);
  el.rangeButtons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.range === state.range)));
  // "Last contacts": the same posts as text, newest first, one headline per story.
  const picks = [];
  for (const p of m.posts) {
    if (picks.length >= CONTACTS) break;
    const words = storyWords(p.title);
    if (!picks.some(q => sameStory(words, q.words))) picks.push({ p, words });
  }
  el.contactList.innerHTML = picks.length ? picks.map(x => wireRowHtml(x.p)).join("") : `<p class="empty-note">No posts in ${esc(m.range.words)}.</p>`;
}
function setRange(r) {
  if (!own(RANGES, r) || r === state.range) return;
  state.range = r;
  renderRadarView();
  announce("Radar: " + RANGES[r].words);
}

// A small label next to the dot under the pointer: who, when, and the headline.
function showTip(dot) {
  const p = state.byId.get(dot.dataset.dot);
  if (!p) return;
  el.radarTip.innerHTML = `<span class="tip-co">${esc(p.co.display)} · ${esc(relText(p.t, Date.now(), true, p.dateOnly))}</span><span class="tip-title">${esc(p.title)}</span>`;
  el.radarTip.hidden = false;
  const r = dot.getBoundingClientRect(), w = el.radarTip.offsetWidth, h = el.radarTip.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const above = r.top - h - 10;
  el.radarTip.style.left = left + window.scrollX + "px";
  el.radarTip.style.top = (above < 8 ? r.bottom + 10 : above) + window.scrollY + "px";
}
function hideTip() { el.radarTip.hidden = true; }

/* ---------- Model releases ---------- */
// One card per model story: several outlets on the same release are one card that says how
// many more reported it. The company's own post represents the story when there is one.
// The model a title names ("kimi k3.2"), or "" when it names none.
const modelKey = title => { const m = VERSION_PAT.exec(title) || NAMED_MODEL.exec(title); return m ? m[0].toLowerCase().replace(/[\s-]+/g, " ") : ""; };
// Who a post is about: an outlet's report in one company's feed may lead with another company.
const subjectOf = p => p.about || (p.thirdParty && COMPANY_BY_NAME.get(aboutCompany(p.title, ""))) || p.co;
function pickReleases(max) {
  const now = Date.now();
  let groups = [];
  // The same release: the same story in words, the same model name, or an outlet's report
  // about the same company within three days that does not name another model.
  const same = (g, p, words, key, subject) => sameStory(words, g.words) || (key && key === g.key) ||
    (subject === g.subject && (p.thirdParty || g.p.thirdParty) && Math.abs(g.last - p.t) <= 3 * DAY && !(key && g.key && key !== g.key));
  for (const days of [7, 30]) {            // a quiet week: look back a month
    groups = [];
    for (const p of state.posts) {
      if (!p.model || p.t > now + HOUR || now - p.t > days * DAY) continue;
      const words = storyWords(p.title), key = modelKey(p.title), subject = subjectOf(p);
      const g = groups.find(x => same(x, p, words, key, subject));
      if (!g) groups.push({ p, words, key, subject, last: p.t, more: 0 });
      else {
        g.more++;
        g.last = p.t;                      // posts come newest first: a chain of reports stays one story
        // The company's own post speaks for the story; else the report that names the model.
        if ((g.p.thirdParty && !p.thirdParty) || (!g.key && key && p.thirdParty === g.p.thirdParty)) { g.p = p; g.words = words; g.key = key || g.key; }
      }
    }
    if (groups.length >= 2) break;
  }
  return groups.slice(0, max);
}
function renderReleases() {
  const picks = pickReleases(RELEASES);
  el.releases.hidden = !picks.length;
  el.releaseList.innerHTML = picks.map((g, i) => {
    const p = g.p, org = g.subject;
    return `<article class="release post${freshClass(p)}">
  <span class="release-n" aria-hidden="true">${i + 1}</span>
  <p class="kicker"><span class="kicker-red">Model release</span><span class="kicker-co">${esc(org.display)}</span></p>
  <h3 class="release-title"><a ${linkAttrs(p)}>${esc(p.title)}</a></h3>
  ${p.desc ? `<p class="story-desc">${esc(p.desc)}</p>` : ""}
  <p class="meta">${esc(sourceOf(p))} · ${relHtml(p, true)}</p>
  <p class="release-foot"><span>${g.more ? "+" + plural(g.more, "more report", "more reports") : "Only report so far"}</span><a class="more-link" href="/models/${org.aggregate ? "" : org.id + "/"}">Model History →</a></p>
</article>`;
  }).join("");
}

/* ---------- By company ---------- */
// Desks: most posts this week first, then the most recent post, then config order.
function buildCards(list) {
  const weekAgo = Date.now() - WEEK, groups = new Map();
  for (const p of list) {
    let g = groups.get(p.co.id);
    if (!g) groups.set(p.co.id, (g = []));
    g.push(p);
  }
  return [...groups.values()].map(posts => ({
    co: posts[0].co, posts, newest: posts[0].t, week: posts.filter(p => p.t >= weekAgo).length
  })).sort((a, b) => b.week - a.week || b.newest - a.newest || a.co.order - b.co.order);
}

function leadHtml(p) {
  return `<div class="lead post${freshClass(p)}">
    <a class="lead-link" ${linkAttrs(p)}><span class="lead-name">${esc(p.title)}</span>${metaHtml(p)}</a>${saveHtml(p)}
  </div>`;
}
function rowHtml(p, extra) {
  return `<div class="row post${extra ? " is-extra" : ""}${freshClass(p)}">
    <a class="row-link" ${linkAttrs(p)}><span class="row-title">${esc(p.title)}</span>${metaHtml(p)}</a>${saveHtml(p)}
  </div>`;
}

function cardHtml({ co, posts, week }) {
  const open = !!state.expanded[co.id], total = posts.length;
  const [lead, ...rest] = posts.slice(0, open ? CARD_MAX : POSTS_PER_CARD);
  const count = week ? week + " this week" : plural(total, "post", "posts");
  let more = "";
  // Phones collapse to lead + 2 rows, so a card with exactly 4 posts only needs the
  // button there.
  if (total > POSTS_PER_CARD - 1) {
    const label = open ? "Show less" : total <= CARD_MAX ? `View all ${total} posts →` : `View ${CARD_MAX} latest posts →`;
    const mobileOnly = !open && total === POSTS_PER_CARD ? " only-mobile" : "";
    const toTimeline = open && total > CARD_MAX
      ? `<button type="button" class="more-tl" data-tl="${co.id}">All ${total} posts →</button>` : "";
    more = `<div class="card-more${mobileOnly}"><button type="button" class="more-btn" data-more="${co.id}" aria-expanded="${open}">${label}</button>${toTimeline}</div>`;
  }
  return `<article class="card" data-co="${co.id}">
  <div class="card-head">
    ${logoBox(co, 20)}
    <h3 class="card-name">${esc(co.display)}</h3>
    <span class="card-src" title="${esc(co.srcLabel + ": " + co.srcTitle)}">${count}</span>
  </div>
  ${leadHtml(lead)}
  ${rest.map((p, i) => rowHtml(p, !open && i >= POSTS_PER_CARD - 2)).join("")}
  ${more}
</article>`;
}

// "The week in numbers": every desk with its posts of the last seven days.
function tallyHtml(cards) {
  const rows = cards.filter(c => c.week).slice(0, 14), max = rows.length ? rows[0].week : 1;
  if (!rows.length) return "";
  return `<aside class="card tally" aria-label="The week in numbers"><h3 class="label">The week in numbers</h3>${rows.map(c =>
    `<button type="button" class="bar-row" data-tl="${c.co.id}" title="Show only ${esc(c.co.display)}"><span class="bar-name">${esc(c.co.display)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, Math.round((100 * c.week) / max))}%"></span></span><span class="bar-n">${c.week}</span></button>`).join("")}</aside>`;
}

function renderCompany() {
  const cards = buildCards(state.posts);
  el.viewCompany.innerHTML = cards.map(cardHtml).join("") + tallyHtml(cards);
}

// View all / Show less: re-render just that card (order doesn't change) and keep focus.
function toggleCard(id) {
  state.expanded[id] = !state.expanded[id];
  const node = el.viewCompany.querySelector(`.card[data-co="${id}"]`);
  const card = buildCards(state.posts).find(c => c.co.id === id);
  if (!node || !card) return render();
  const wasAbove = node.getBoundingClientRect().top < 0;
  node.outerHTML = cardHtml(card);
  const fresh = el.viewCompany.querySelector(`.card[data-co="${id}"]`);
  if (!state.expanded[id] && wasAbove) fresh.scrollIntoView({ block: "start" });
  const btn = fresh.querySelector("[data-more]");
  if (btn) btn.focus({ preventScroll: true });
}

// Phones: a row of company marks above the lead story, with today's count on each.
function renderStrip() {
  const now = Date.now(), day = new Map(), week = new Map();
  for (const p of state.posts) {
    if (p.t > now + HOUR) continue;
    if (now - p.t <= DAY) day.set(p.co.id, (day.get(p.co.id) || 0) + 1);
    if (now - p.t <= WEEK) week.set(p.co.id, (week.get(p.co.id) || 0) + 1);
  }
  const order = [...COMPANIES].sort((a, b) => (day.get(b.id) || 0) - (day.get(a.id) || 0) || (week.get(b.id) || 0) - (week.get(a.id) || 0) || a.order - b.order);
  el.coStrip.innerHTML = `<a class="strip-item is-all" href="/?view=timeline" data-nav="timeline"><span class="strip-logo">All</span><span class="strip-name">All posts</span></a>` + order.map(c => {
    const n = day.get(c.id) || 0;
    return `<a class="strip-item${n ? " has-new" : ""}" href="/?company=${c.id}" data-company="${c.id}" aria-label="${esc(c.display)}: ${plural(n, "post", "posts")} in 24 hours"><span class="strip-logo" aria-hidden="true">${logoFor(c.logo)}</span>${n ? `<span class="strip-n" aria-hidden="true">${n}</span>` : ""}<span class="strip-name" aria-hidden="true">${esc(shortName(c))}</span></a>`;
  }).join("");
}

/* ---------- Research, Business, Safety & policy ---------- */
const DESKS = ["onderzoek", "funding", "safety_policy"];
function deskHtml(key) {
  const cat = CAT_BY_KEY[key], list = state.posts.filter(p => p.cats.includes(key));
  if (!list.length) return "";
  const picks = [];
  for (const p of list) {                  // one headline per story
    if (picks.length >= 5) break;
    const words = storyWords(p.title);
    if (!picks.some(q => sameStory(words, q.words))) picks.push({ p, words });
  }
  const posts = picks.map(x => x.p), fi = posts.findIndex(p => p.image), feat = posts[fi < 0 ? 0 : fi];
  const rest = posts.filter(p => p !== feat).slice(0, 4);
  return `<section class="desk" aria-labelledby="desk-${key}">
  <div class="sec-head sec-head-sm"><h2 id="desk-${key}">${esc(cat.label)}</h2><a class="more-link" href="/?cat=${cat.slug}" data-nav="cat:${key}">All ${list.length} →</a></div>
  <article class="desk-feature post${freshClass(feat)}">
    ${feat.image ? mediaHtml(feat, "media-desk", { link: true }) : ""}
    <p class="kicker"><span class="kicker-red">${esc(feat.co.display)}</span></p>
    <h3 class="desk-title"><a ${linkAttrs(feat)}>${esc(feat.title)}</a></h3>
    ${feat.desc ? `<p class="story-desc">${esc(feat.desc)}</p>` : ""}
    <p class="story-foot"><span class="meta">${esc(sourceOf(feat))} · ${relHtml(feat, true)}</span>${saveHtml(feat)}</p>
  </article>
  ${rest.map(p => `<a class="desk-item post${freshClass(p)}" ${linkAttrs(p)}><span class="desk-item-title">${esc(p.title)}</span><span class="meta">${esc(p.co.display)} · ${relHtml(p, true)}</span></a>`).join("")}
</section>`;
}
function renderDesks() {
  el.deskRow.innerHTML = DESKS.map(deskHtml).join("");
}

/* ---------- From The Chronicle (Model History) ---------- */
// The newest models from /models/index.json, the same file the Model History explorer
// reads. Fetched once, after the news is on screen; without it the band stays hidden.
async function loadChronicle() {
  if (state.chronicle !== undefined) return;
  state.chronicle = null;
  try {
    const res = await fetch("/models/index.json");
    if (!res.ok) return;
    const j = await res.json();
    const orgs = new Map((Array.isArray(j.organizations) ? j.organizations : []).filter(o => o && /^[a-z0-9-]+$/.test(o.id)).map(o => [o.id, String(o.name || o.id)]));
    const models = (Array.isArray(j.models) ? j.models : []).filter(m => m && typeof m.id === "string" && /^[a-z0-9-]+$/.test(m.slug || "") &&
      orgs.has(m.id.split(".")[0]) && m.date && /^\d{4}(-\d{2}){0,2}$/.test(m.date.v || ""));
    if (!models.length) return;
    // Newest first; a month without a day sorts after the dated models of that month.
    const key = m => (m.date.v + "-00-00").slice(0, 10);
    models.sort((a, b) => key(b).localeCompare(key(a)));
    state.chronicle = { models: models.slice(0, CHRONICLE), total: j.models.length, orgs, first: models.reduce((y, m) => Math.min(y, +m.date.v.slice(0, 4)), 9999) };
    renderChronicle();
  } catch (e) { /* the band is an extra: no message when it cannot load */ }
}
function renderChronicle() {
  const c = state.chronicle;
  el.chronicle.hidden = !c;
  if (!c) return;
  el.chronicleLead.textContent = c.total + " models from " + c.orgs.size + " organisations since " + c.first + ": what was released, when, and how the models relate. Every fact links to its source.";
  el.chronicleList.innerHTML = c.models.map(m => {
    const org = m.id.split(".")[0], v = m.date.v;
    const when = v.length === 10 ? +v.slice(8) + " " + MONTHS[+v.slice(5, 7) - 1].slice(0, 3) : v.length === 7 ? MONTHS[+v.slice(5, 7) - 1].slice(0, 3) + " " + v.slice(0, 4) : v;
    const life = typeof m.life === "string" && /^[a-z-]+$/.test(m.life) ? " · " + m.life.replace(/-/g, " ") : "";
    return `<li><a href="/models/${org}/${m.slug}/"><span class="chron-date">${when}</span><span class="chron-body"><span class="chron-name">${esc(m.name)}</span><span class="chron-meta">${esc(c.orgs.get(org))}${life}</span></span></a></li>`;
  }).join("");
}

/* ---------- Results: the day-by-day list ---------- */
function tlRowHtml(p) {
  const time = p.dateOnly ? "" : hhmm(p.t);
  return `<div class="tl-row post${p.image ? "" : " no-media"}${freshClass(p)}">
    <span class="tl-time"${p.dateOnly ? ' title="No time given by the source"' : ""}>${time || "—"}</span>
    <div class="tl-body">
      <span class="tl-co">${postLogo(p, 16)}<span class="co-name">${esc(p.co.display)}</span><span class="tl-cat">${esc(catLabel(p))}</span></span>
      <a class="tl-title" ${linkAttrs(p)}>${esc(p.title)}</a>
      ${p.desc ? `<p class="tl-desc">${esc(p.desc)}</p>` : ""}
      <span class="meta meta-tl">${esc(sourceOf(p))} · ${relHtml(p, true)}</span>
    </div>
    ${p.image ? mediaHtml(p, "media-tl", { link: true }) : ""}
    ${saveHtml(p)}
  </div>`;
}

function renderTimeline(list) {
  const shown = list.slice(0, state.shown), counts = new Map();
  for (const p of list) { const k = dayKey(p.t); counts.set(k, (counts.get(k) || 0) + 1); }   // full day counts
  let html = "", day = null;
  for (const p of shown) {
    const k = dayKey(p.t);
    if (k !== day) {
      if (day !== null) html += "</section>";
      day = k;
      const n = counts.get(k);
      html += `<section class="day"><div class="day-head"><h3>${dayLabel(p.t)}</h3><span class="day-count">${plural(n, "post", "posts")}</span></div>`;
    }
    html += tlRowHtml(p);
  }
  if (day !== null) html += "</section>";
  if (list.length > shown.length) {
    html += `<div class="load-more"><button type="button" class="btn btn-outline" data-loadmore>Load more</button><span class="load-count">Showing ${shown.length} of ${list.length}</span></div>`;
  }
  el.viewTimeline.innerHTML = html;
}

function loadMore() {
  const from = state.shown;
  state.shown += TIMELINE_PAGE;
  renderTimeline(filtered());
  const row = el.viewTimeline.querySelectorAll(".tl-row")[from];
  if (row) row.querySelector(".tl-title").focus({ preventScroll: true });
}

/* ---------- Dispatcher ---------- */
/* Three screens share the page: the front page, the radar and the results list. A search,
   a category, a company or Saved always shows the list, so results start right under
   the bar. */
const filtering = () => !!(state.query.trim() || state.cat !== "all" || state.savedOnly || state.company);
const mode = () => (filtering() || state.view === "timeline" ? "list" : state.view === "radar" ? "radar" : "front");
function listTitle() {
  const parts = [];
  const co = COMPANY_BY_ID.get(state.company);
  if (state.savedOnly) parts.push("Saved");
  if (state.cat !== "all") parts.push(CAT_BY_KEY[state.cat].label);
  if (co) parts.push(co.display);
  if (state.query.trim()) parts.push("“" + state.query.trim() + "”");
  return parts.length ? parts.join(" · ") : "All posts";
}
// animate = the staggered entrance, only for menu, chip and Saved changes.
function render(animate) {
  if (!state.loaded) return;
  const m = mode();
  el.front.hidden = m !== "front";
  el.radarView.hidden = m !== "radar";
  el.feed.hidden = m !== "list";
  el.feed.removeAttribute("aria-busy");
  el.feedTitle.classList.toggle("visually-hidden", m !== "list");
  if (m === "front") {
    el.feedTitle.textContent = "Front page";
    renderStrip();
    renderTop();
    renderRadarFront();
    renderLatest();
    renderReleases();
    renderCompany();
    renderDesks();
    if (state.chronicle === undefined) loadChronicle(); else renderChronicle();
  } else if (m === "radar") {
    el.feedTitle.textContent = "The Radar";
    renderRadarView();
  } else {
    const list = filtered(), only = COMPANY_BY_ID.get(state.company);
    el.feedTitle.innerHTML = esc(listTitle()) + ` <span class="feed-count">${plural(list.length, "post", "posts")}</span>`;
    // Status message for screen readers when a filter or search leaves nothing to show.
    if (!list.length && el.empty.hidden) announce("Nothing matches these filters.");
    el.empty.hidden = list.length > 0;
    el.viewTimeline.hidden = !list.length;
    el.coFilter.hidden = !only;
    if (only) el.coFilter.innerHTML = `<span>Only <strong>${esc(only.display)}</strong> posts</span><button type="button" class="chip" data-clearco>Show all companies</button>`;
    if (list.length) renderTimeline(list);
  }
  syncControls();
  if (animate && state.motion) {
    const items = m === "list" ? el.viewTimeline.querySelectorAll(".tl-row") : m === "front" ? el.front.querySelectorAll(".front-row > *, .story, .release") : [];
    [...items].slice(0, 24).forEach((n, i) => { n.style.setProperty("--i", Math.min(i, 14)); n.classList.add("enter"); });
  }
}

function syncControls() {
  const m = mode();
  el.chipButtons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.cat === state.cat)));
  el.savedBtn.setAttribute("aria-pressed", String(state.savedOnly));
  // Phones show the search field only while searching; from 768px it is always there.
  root.classList.toggle("search-open", state.searchOpen || !!state.query.trim());
  const cur = m === "front" ? "front" : m === "radar" ? "radar" : state.savedOnly ? "saved"
    : state.query.trim() ? "search" : state.cat !== "all" ? "cat:" + state.cat : state.company ? "" : "timeline";
  el.navLinks.forEach(a => {
    const nav = a.dataset.nav, tab = a.classList.contains("tab");
    // The tab bar has no tab per section: the news sections light up "Front page".
    const on = nav === cur || (tab && nav === "front" && (cur === "timeline" || cur === "" || cur.startsWith("cat:"))) ||
      (tab && nav === "search" && state.searchOpen && cur !== "saved");
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  updateSavedBtn();
}
function updateSavedBtn() {
  // Only count bookmarks that still exist in the data (old posts age out of the feed);
  // until the data is in, no number rather than a wrong one.
  let n = 0;
  state.saved.forEach(id => { if (state.byId.has(id)) n++; });
  el.savedBtn.innerHTML = BOOKMARK + "Saved" + (state.loaded ? ` <span class="saved-count">${n}</span>` : "");
  el.savedBadge.textContent = state.loaded && n ? n : "";
}
// Chips carry the number of posts they lead to.
function renderChipCounts() {
  const counts = new Map();
  for (const p of state.posts) for (const c of p.cats) counts.set(c, (counts.get(c) || 0) + 1);
  el.chipButtons.forEach(b => {
    const c = CAT_BY_KEY[b.dataset.cat];
    if (c) b.innerHTML = esc(c.label) + ` <span class="chip-n">${c.key === "all" ? state.posts.length : counts.get(c.key) || 0}</span>`;
  });
}

// The screen, the category, the company and Saved live in the URL so a view can be shared.
const own = (o, k) => k != null && Object.prototype.hasOwnProperty.call(o, k);   // "?cat=constructor" is not a category
function readUrl() {
  const q = new URLSearchParams(location.search);
  const view = q.get("view");
  if (view === "timeline" || view === "radar") state.view = view;
  const slug = q.get("cat");
  if (own(CAT_BY_SLUG, slug)) state.cat = CAT_BY_SLUG[slug].key;
  const co = q.get("company");
  if (COMPANY_BY_ID.has(co)) state.company = co;
  if (q.get("saved") === "1") state.savedOnly = true;
  if (q.get("search") === "1") state.searchOpen = true;
}
function syncUrl() {
  const q = new URLSearchParams(location.search);
  ["view", "cat", "company", "saved", "search"].forEach(k => q.delete(k));
  if (state.view !== "front") q.set("view", state.view);
  if (CAT_BY_KEY[state.cat].slug) q.set("cat", CAT_BY_KEY[state.cat].slug);
  if (state.company) q.set("company", state.company);
  if (state.savedOnly) q.set("saved", "1");
  const s = q.toString();
  history.replaceState(history.state, "", location.pathname + (s ? "?" + s : "") + location.hash);
}

// The section menu and the phone tab bar: links with data-nav change the screen in place.
function clearFilters() {
  state.cat = "all";
  state.company = "";
  state.savedOnly = false;
  state.query = "";
  el.search.value = "";
  state.searchOpen = false;
  state.shown = TIMELINE_PAGE;
}
function go(nav) {
  if (nav === "search") {
    state.searchOpen = true;
    syncControls();
    scrollToSearch();
    el.search.focus({ preventScroll: true });
    return;
  }
  if (nav === "saved") { const on = !state.savedOnly; clearFilters(); state.savedOnly = on; }
  else if (nav.startsWith("cat:")) { const k = nav.slice(4); if (!own(CAT_BY_KEY, k)) return; clearFilters(); state.cat = k; }
  else if (nav === "front" || nav === "companies" || nav === "radar" || nav === "timeline") { clearFilters(); state.view = nav === "companies" ? "front" : nav; }
  else return;
  syncUrl();
  render(true);
  if (nav === "companies") {
    const target = $("by-company");
    if (target) target.scrollIntoView({ block: "start", behavior: state.motion ? "smooth" : "auto" });
  } else if (nav === "front") window.scrollTo({ top: 0, behavior: state.motion ? "smooth" : "auto" });
  else scrollToFeed();
  if (state.loaded) announce(nav === "front" ? "Front page" : nav === "radar" ? "The Radar" : nav === "companies" ? "By company" : listTitle() + ", " + plural(filtered().length, "post", "posts"));
}

function setCat(c) {
  if (!own(CAT_BY_KEY, c)) return;
  // "All" from the front page opens the full list; a pressed chip goes back to All.
  state.cat = c === state.cat ? "all" : c;
  if (c === "all" && mode() !== "list") state.view = "timeline";
  state.shown = TIMELINE_PAGE;
  syncUrl();
  render(true);
  scrollToFeed();
}
function toggleSavedOnly() {
  state.savedOnly = !state.savedOnly;
  state.shown = TIMELINE_PAGE;
  syncUrl();
  render(true);
  scrollToFeed();
}
// One company's posts as a list (same category and search as now).
function openInTimeline(id) {
  const co = COMPANY_BY_ID.get(id);
  if (!co) return;
  state.company = id;
  state.shown = TIMELINE_PAGE;
  syncUrl();
  render(true);
  scrollToFeed();
  // The clicked button went away with the front page.
  el.feedTitle.focus({ preventScroll: true });
  announce(co.display + ", " + plural(filtered().length, "post", "posts"));
}
function clearCompany() {
  state.company = "";
  state.shown = TIMELINE_PAGE;
  syncUrl();
  render(true);
  el.feedTitle.focus({ preventScroll: true });
}

function toggleSave(btn) {
  const id = btn.dataset.save;
  if (state.saved.has(id)) state.saved.delete(id); else state.saved.add(id);
  store.set(KEY_SAVED, JSON.stringify([...state.saved]));
  const on = state.saved.has(id);
  syncSaveButtons(id);
  if (state.motion) {
    btn.classList.remove("is-pop");
    void btn.offsetWidth;                // restart the pop when clicked twice quickly
    btn.classList.add("is-pop");
  }
  updateSavedBtn();
  if (state.savedOnly && !on) {
    // The unsaved post leaves the Saved list. Keep keyboard focus nearby: on the next
    // bookmark (or the previous one when it was the last), else on the Saved button.
    const view = () => [...el.viewTimeline.querySelectorAll("[data-save]")];
    const had = document.activeElement === btn, at = view().indexOf(btn);
    render(false);
    if (had) {
      const left = el.empty.hidden ? view() : [];   // an empty list leaves the old rows hidden
      (left[Math.min(at, left.length - 1)] || el.savedBtn).focus();
    }
  }
}
function syncSaveButtons(id) {
  const on = state.saved.has(id);
  document.querySelectorAll(`[data-save="${id}"]`).forEach(b => {
    b.setAttribute("aria-pressed", String(on));
    b.title = saveTip(on);
  });
}

// To the top of the content (the filter bar), but only when the reader is below it: a
// click in the menu at the top of the page must not move the page. force = always.
function scrollToFeed(force) {
  const top = el.feedWrap.getBoundingClientRect().top + window.scrollY;
  if (force || window.scrollY > top) window.scrollTo({ top, behavior: state.motion ? "smooth" : "auto" });
}

// To the search field, which sits above the filter bar: scrolling to the feed would push
// it off screen and leave the reader typing blind. A field already in view stays put.
function scrollToSearch() {
  const box = el.search.closest(".search-box") || el.search;
  const r = box.getBoundingClientRect();
  if (r.top >= 0 && r.bottom <= window.innerHeight) return;
  window.scrollTo({ top: Math.max(0, r.top + window.scrollY - 12), behavior: state.motion ? "smooth" : "auto" });
}

/* ---------- Skeleton (the list, until data.json arrives) ---------- */
function timelineSkeleton() {
  const row = `<div class="tl-row sk-row" aria-hidden="true"><span class="sk sk-time"></span><div class="tl-body"><span class="sk sk-meta"></span><span class="sk sk-t"></span><span class="sk sk-t sk-short"></span></div><span class="media media-tl sk"></span><span></span></div>`;
  return `<div class="day-head sk-head" aria-hidden="true"><span class="sk sk-day"></span></div>` + row.repeat(6);
}

/* ---------- Live updates ---------- */
let polling = false;
// manual = the reader pressed Retry: a repeated failure is announced again.
async function poll(manual) {
  if (polling) return;
  if (!state.loaded) {
    // The first load failed: the countdown, the 5-minute check and Retry try it again.
    state.lastCheck = Date.now();
    initialLoad();
    return;
  }
  polling = true;
  state.lastCheck = Date.now();
  try {
    const data = await fetchData();
    setOnline();
    if (data.generated !== state.latest.generated) {
      state.latest = data;
      const posts = normalize(data);
      const ids = posts.filter(p => !state.byId.has(p.id)).map(p => p.id);
      if (ids.length) {
        // New posts wait behind the pill, so nothing jumps while someone is reading.
        state.pendingPosts = posts;
        state.pendingIds = ids;
        const n = ids.length;
        el.newCount.textContent = plural(n, "new post", "new posts");
        el.newPill.hidden = false;
        announce(plural(n, "new post", "new posts") + " available");
      } else {
        // Nothing new: swap the data in. The page only redraws when the reader is at the
        // top and not inside it, so nothing jumps; otherwise the next change of screen
        // draws the new data.
        applyData(data, posts);
        el.newPill.hidden = true;
        if (window.scrollY < 240 && !el.feedWrap.contains(document.activeElement)) render(false);
      }
      refreshDigest();
    }
  } catch (e) {
    setOffline(manual === true);
  } finally {
    polling = false;
  }
}

function applyPending() {
  if (!state.pendingPosts) return;
  const ids = state.pendingIds;
  applyData(state.latest, state.pendingPosts);
  el.newPill.hidden = true;
  state.fresh = new Set(ids);
  render(false);
  scrollToFeed(true);
  el.feedTitle.focus({ preventScroll: true });
  setTimeout(() => state.fresh.clear(), FRESH_MS);
}

async function refreshDigest() {
  const d = await fetchDigest(state.latest || state.data);
  if ((d && d.generated) !== (state.digest && state.digest.generated)) {
    state.digest = d;
    if (state.loaded && mode() === "front") renderTop();
  }
}

// Going offline is announced once (and again after a Retry that fails), not every 5 minutes.
function setOffline(manual) {
  const was = state.failed;
  state.failed = true;
  const at = state.data ? Date.parse(state.data.lastFetchedAt || state.data.generated) : NaN;
  el.errorText.textContent = "Couldn't refresh. Showing data from " + (isFinite(at) ? hhmm(at) : "--:--") + " UTC.";
  el.errorBar.hidden = false;
  renderStatus();
  if (!was || manual) announce(el.errorText.textContent);
}
function setOnline() {
  if (!state.failed) return;
  state.failed = false;
  // The bar's Retry button may have focus: keep it on the page, at the posts heading.
  if (el.errorBar.contains(document.activeElement)) el.feedTitle.focus({ preventScroll: true });
  el.errorBar.hidden = true;
  renderStatus();
  if (state.loaded) announce("Back online.");
}

function announce(msg) {
  el.announcer.textContent = "";
  setTimeout(() => { el.announcer.textContent = msg; }, 60);
}

/* ---------- Theme & motion ---------- */
const root = document.documentElement;
const mq = q => (window.matchMedia ? matchMedia(q) : { matches: false });
const mqDark = mq("(prefers-color-scheme: dark)"), mqReduce = mq("(prefers-reduced-motion: reduce)");
const onChange = (m, fn) => { if (m.addEventListener) m.addEventListener("change", fn); else if (m.addListener) m.addListener(fn); };
const THEME_BG = { light: "#fbf8f1", dark: "#14120f" };

/* The reader's choices live in memory first and are written to storage as a bonus, so the
   buttons still work when localStorage is blocked (they then last until the page closes). */
const readTheme = () => { const v = store.get(KEY_THEME); return v === "light" || v === "dark" ? v : null; };
const readMotion = () => { const v = store.get(KEY_MOTION); return v === "on" || v === "off" ? v : null; };
let themeMem = readTheme(), motionMem = readMotion();
function themeChoice() { return themeMem; }
function applyTheme() {
  const choice = themeChoice(), theme = choice || (mqDark.matches ? "dark" : "light");
  root.setAttribute("data-theme", theme);
  el.themeButtons.forEach(b => { b.textContent = theme === "dark" ? "Light edition" : "Dark edition"; });
  // Browser UI colour: an explicit choice wins over the media-query defaults in <head>.
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    m.content = choice ? THEME_BG[choice] : m.media ? THEME_BG.dark : THEME_BG.light;
  });
}
function toggleTheme() {
  themeMem = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
  store.set(KEY_THEME, themeMem);
  applyTheme();
}

function applyMotion() {
  const v = motionMem;
  state.motion = v === "on" ? true : v === "off" ? false : !mqReduce.matches;
  root.setAttribute("data-motion", state.motion ? "on" : "off");
  // Stable name "Motion"; aria-pressed carries the state the visible text shows.
  el.motionButtons.forEach(b => {
    b.textContent = state.motion ? "Motion on" : "Motion off";
    b.setAttribute("aria-pressed", String(state.motion));
    b.title = state.motion ? "Turn animations off" : "Turn animations on";
  });
}
function toggleMotion() {
  motionMem = state.motion ? "off" : "on";
  store.set(KEY_MOTION, motionMem);
  applyMotion();
}

/* ---------- Events (delegated) ---------- */
function onClick(e) {
  const t = e.target.closest("button, a");
  if (!t) return;
  const ds = t.dataset, plain = !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button);
  // Links of the menu, the tab bar and the radar: in place on a plain click, a normal
  // link otherwise (new tab, copy address).
  if (ds.nav) { if (plain) { e.preventDefault(); go(ds.nav); } }
  else if (ds.company) { if (plain) { e.preventDefault(); openInTimeline(ds.company); } }
  else if (ds.save) toggleSave(t);
  else if (ds.cat) setCat(ds.cat);
  else if (ds.range) setRange(ds.range);
  else if (ds.more) toggleCard(ds.more);
  else if (ds.tl) openInTimeline(ds.tl);
  else if ("clearco" in ds) clearCompany();
  else if ("loadmore" in ds) loadMore();
  else if ("retry" in ds) poll(true);
  else if ("themeToggle" in ds) toggleTheme();
  else if ("motionToggle" in ds) toggleMotion();
  else if (t === el.savedBtn) toggleSavedOnly();
  else if (t === el.newPill) applyPending();
  else if (t === el.loadRetry) initialLoad(true);
}

function bindEvents() {
  document.addEventListener("click", onClick);
  el.search.addEventListener("input", () => {
    state.query = el.search.value;
    state.shown = TIMELINE_PAGE;
    render(false);
  });
  // Leaving an empty search field closes it again on phones.
  el.search.addEventListener("blur", () => {
    if (state.searchOpen && !state.query.trim()) { state.searchOpen = false; syncControls(); }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && document.activeElement === el.search && el.search.value) {
      el.search.value = state.query = "";
      render(false);
      return;
    }
    // "/" jumps to the search field.
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "")) return;
    e.preventDefault();
    go("search");
  });
  // The radar's dots say what they are under the pointer.
  document.addEventListener("pointerover", e => {
    const dot = e.target.closest && e.target.closest("[data-dot]");
    if (dot) showTip(dot); else if (!el.radarTip.hidden) hideTip();
  });
  window.addEventListener("scroll", () => { if (!el.radarTip.hidden) hideTip(); }, { passive: true });
  // Broken images fall back to the logo block (error events don't bubble: capture them).
  document.addEventListener("error", e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    const box = img.closest(".media[data-fb]");
    if (!box) return;
    img.remove();
    box.insertAdjacentHTML("beforeend", fallbackHtml(box.dataset.fb));
  }, true);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - state.lastCheck > POLL_MS) poll();
  });
  onChange(mqDark, () => { if (!themeChoice()) applyTheme(); });
  onChange(mqReduce, () => { if (!motionMem) applyMotion(); });
  // Choices made in another tab (a content page or a second dashboard) apply here too.
  window.addEventListener("storage", e => {
    if (e.key === KEY_THEME || e.key === null) { themeMem = readTheme(); applyTheme(); }
    if (e.key === KEY_MOTION || e.key === null) { motionMem = readMotion(); applyMotion(); }
    if (e.key === KEY_SAVED || e.key === null) {
      const before = state.saved;
      state.saved = loadSaved();
      new Set([...before, ...state.saved]).forEach(id => { if (state.byId.has(id)) syncSaveButtons(id); });
      updateSavedBtn();
      if (state.savedOnly) render(false);
    }
  });
}

/* ---------- Init ---------- */
const el = {};
function collectElements() {
  ["front", "leadStory", "secondRow", "latestList", "feedWrap", "filterbar", "search", "savedBtn", "savedBadge", "newPill", "newCount",
    "feed", "feedTitle", "viewCompany", "viewTimeline", "empty", "errorBar", "errorText", "loadError", "loadRetry", "announcer",
    "countdown", "sources", "coFilter", "coStrip", "scopeFront", "scopeTeaser", "scopeBig", "radarStats", "radarStatsBig", "radarNote",
    "teaserLine", "catBars", "radarView", "contactList", "radarTip", "releases", "releaseList", "deskRow", "chronicle", "chronicleLead",
    "chronicleList", "editionName", "editionText", "dateLong", "dateEdition", "mastStatus", "count24", "countModels"].forEach(id => { el[id] = $(id); });
  el.updated = $("updatedAt");
  el.live = $("liveState");
  el.liveLabel = $("liveLabel");
  el.chipButtons = [...document.querySelectorAll(".chips [data-cat]")];
  el.rangeButtons = [...document.querySelectorAll("[data-range]")];
  el.navLinks = [...document.querySelectorAll(".section-nav [data-nav], .tabbar [data-nav]")];
  el.themeButtons = [...document.querySelectorAll("[data-theme-toggle]")];
  el.motionButtons = [...document.querySelectorAll("[data-motion-toggle]")];
}

/* A link to /#subscribe (the content pages' Subscribe button) or /#by-company arrives while
   the page is still the short skeleton, so the browser's jump to the anchor ends up
   somewhere else once the posts render above it. The first render repeats the jump, unless
   the reader has already scrolled or pressed a key by then. */
let readerMoved = false;
function watchReader() {
  ["wheel", "touchmove", "keydown", "pointerdown"].forEach(type =>
    window.addEventListener(type, () => { readerMoved = true; }, { capture: true, passive: true, once: true }));
}
function scrollToHash() {
  if (readerMoved || location.hash.length < 2) return;
  let target = null;
  try { target = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { /* malformed hash */ }
  if (!target) return;
  // Instant, also with Motion on: this corrects a position, it is no navigation.
  try { target.scrollIntoView({ block: "start", behavior: "instant" }); } catch (e) { target.scrollIntoView(true); }
}

// One load at a time (Retry, the countdown and the 5-minute check can all start one). While
// a retry runs, the error message stays up so the Retry button keeps focus.
let loading = false;
// manual = the reader pressed Retry (a failure is then announced again).
async function initialLoad(manual) {
  if (loading) return;
  loading = true;
  const retrying = !el.loadError.hidden;
  if (retrying) el.loadRetry.textContent = "Retrying…";
  try {
    const data = await fetchData();
    const digestP = fetchDigest(data);
    // Wait briefly for the digest so the lead story renders once; a slow digest follows later.
    const late = {};
    const digest = await Promise.race([digestP, new Promise(r => setTimeout(() => r(late), 1500))]);
    state.lastCheck = Date.now();
    state.digest = digest === late ? null : digest;
    const hadFocus = el.loadError.contains(document.activeElement), first = !state.loaded;
    el.loadError.hidden = true;
    el.feedWrap.hidden = false;
    applyData(data, normalize(data));
    state.loaded = true;
    setOnline();
    render(false);
    if (hadFocus) el.feedTitle.focus({ preventScroll: true });
    if (first) {
      scrollToHash();
      if (state.searchOpen) el.search.focus({ preventScroll: true });
    }
    if (digest === late) digestP.then(d => { if (d) { state.digest = d; if (mode() === "front") renderTop(); } });
  } catch (e) {
    // First load failed: a friendly message with Retry instead of empty skeletons.
    el.feedWrap.hidden = true;
    el.loadError.hidden = false;
    state.failed = true;
    renderStatus();
    if (!retrying) announce("The latest posts couldn't be loaded.");
    else if (manual === true) announce("Still couldn't load the latest posts.");
  } finally {
    loading = false;
    el.loadRetry.textContent = "Retry";
  }
}

function init() {
  watchReader();
  collectElements();
  migrateStorage();
  state.saved = loadSaved();
  readUrl();
  applyTheme();
  applyMotion();
  syncControls();
  // A shared link to a list or the radar: show that screen's frame while the data loads.
  const m = mode();
  if (m !== "front") {
    el.front.hidden = true;
    el.radarView.hidden = m !== "radar";
    el.feed.hidden = m !== "list";
    if (m === "list") el.viewTimeline.innerHTML = timelineSkeleton();
  }
  bindEvents();
  tick();
  setInterval(tick, 1000);
  setInterval(refreshRelTimes, 60000);
  setInterval(poll, POLL_MS);
  initialLoad();
}

// Debug hook (harmless in production): lets a console session trigger a refresh.
window.__airadar = { poll, load: initialLoad, applyPending, go, state };

init();
})();
