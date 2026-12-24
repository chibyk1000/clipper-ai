import crypto from "node:crypto";

const CATEGORY_LEXICON: Record<string, string[]> = {
  shock: ["wait", "what", "no", "way", "wtf", "shocked", "serious", "hold", "stop", "bro", "omg", "unreal"],
  fail: ["fail", "died", "lost", "rip", "wasted", "cooked", "sold", "choked", "disaster", "oof", "bruh"],
  roast: ["emotional", "damage", "roast", "ratio", "cooked", "destroyed", "savage", "burned", "brutal"],
  cap: ["cap", "lying", "lie", "fake", "scam", "fraud", "sus", "doubt", "bs", "really"],
  awkward: ["awkward", "cricket", "silence", "pause", "uh", "um", "weird", "cringe", "quiet"],
  hype: ["clip", "insane", "clutch", "win", "goat", "lets", "go", "fire", "crazy", "w", "massive"],
};

const EMBED_DIM = 64;

/** Matches Python services/ai-worker/src/models/meme_director.py embed_meme_intent */
export function embedMemeIntent(text: string): number[] {
  const vec = new Array<number>(EMBED_DIM).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const categories = Object.keys(CATEGORY_LEXICON);

  categories.forEach((cat, catIdx) => {
    const lex = CATEGORY_LEXICON[cat];
    const hits = tokens.filter((t) => lex.includes(t) || t === cat).length;
    if (hits > 0) {
      vec[catIdx * 2] += 2.2 * hits;
      vec[catIdx * 2 + 1] += 1.4 * Math.sqrt(hits);
    }
  });

  for (const tok of tokens) {
    const hashHex = crypto.createHash("sha256").update(tok).digest("hex").slice(0, 8);
    const h = parseInt(hashHex, 16);
    const slot = 12 + (h % (EMBED_DIM - 12));
    const sign = (h & 1) === 0 ? 1.0 : -1.0;
    vec[slot] += sign * 0.65;
  }

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1.0;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}
