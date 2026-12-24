import { CampaignDraftPlanSchema, type CampaignDraftPlan } from "@clipper/shared";

interface DraftResult {
  name: string;
  plan: CampaignDraftPlan;
  modelUsed: string;
}

function buildSystemPrompt(requirementsText: string, explicitName?: string): string {
  return `You are an expert short-form clipping campaign director (Whop Content Rewards, TikTok, Reels, YouTube Shorts).

Carefully read the campaign brief below. Notice that real clipping briefs vary widely:
- Some forbid clickbait and ONLY want an organic brand watermark PNG on screen + exact @mentions and #hashtags in specific positions (e.g. @brand on first line of TikTok/IG caption, @brand in YouTube TITLE, #Partner as first hashtag).
- Others want an opening hook text overlay, a promo code badge, and a closing CTA.
- NEVER invent fake promo codes or clickbait hooks if the brief doesn't ask for them or forbids clickbait!

${explicitName ? `Campaign name hint: ${explicitName}\n` : ""}Campaign Brief:
"""
${requirementsText.slice(0, 9000)}
"""

Return ONLY valid JSON matching this exact schema (no markdown fences):
{
  "name": "Clear campaign name (max 70 chars)",
  "summary": "2-sentence summary of what clips must show and follow",
  "brandName": "Sponsor/brand being promoted",
  "contentFilter": "Exact footage/topic filter (e.g. 'Caylus YouTube Channel — REAL GTA 6 CONTENT ONLY')",
  "requiredMentions": ["@handle1"],
  "hookText": "Only set if brief wants an opening on-screen text hook; otherwise empty string",
  "badgeText": "Short on-screen text badge (e.g. promo code or @brand); leave short",
  "ctaText": "Only set if brief wants a closing on-screen CTA; otherwise empty string",
  "enableHookOverlay": false,
  "enableBadgeOverlay": true,
  "enableCtaOverlay": false,
  "enableImageOverlay": true,
  "captionTemplate": "Exact TikTok/Reels caption following line-1 mention and first-hashtag rules, non-clickbait if required",
  "youtubeTitleTemplate": "Exact YouTube Shorts title template following title @mention rules if specified",
  "hashtags": ["#FirstRequiredTag", "#Tag2"],
  "doRules": ["Every required DO / must-follow rule extracted verbatim/clearly"],
  "dontRules": ["Every DON'T / forbidden / disqualification rule"],
  "checklist": ["Top 5 concise compliance checks before posting"],
  "referenceLinks": [{"label": "Logos", "url": "https://..."}],
  "imagePrompt": "Prompt for generating a clean brand overlay graphic if user doesn't upload an official transparent PNG logo",
  "imagePlacement": "bottom_right_watermark",
  "imageOpacity": 0.85,
  "imageScalePct": 22,
  "imageStartPct": 0,
  "imageDurationSec": 0,
  "textOverlays": []
}
Allowed imagePlacement values: "top_left_watermark", "top_right_watermark", "bottom_left_watermark", "bottom_right_watermark", "top_banner", "bottom_card", "top_right_badge", "end_card".
Use imageDurationSec = 0 for a full-clip persistent organic watermark.`;
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function tryOpenAiCompatibleDraft(
  url: string,
  apiKey: string,
  model: string,
  requirementsText: string,
  explicitName?: string
): Promise<DraftResult | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        temperature: 0.25,
        messages: [{ role: "user", content: buildSystemPrompt(requirementsText, explicitName) }],
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content;
    if (!text) return null;
    const obj = parseJsonObject(String(text));
    if (!obj) return null;

    const validated = CampaignDraftPlanSchema.safeParse(obj);
    if (!validated.success) return null;
    return {
      name: (explicitName || String(obj.name || validated.data.brandName || "AI Campaign")).slice(0, 120),
      plan: validated.data,
      modelUsed: model,
    };
  } catch {
    return null;
  }
}

async function tryGeminiDraft(
  requirementsText: string,
  explicitName?: string
): Promise<DraftResult | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: buildSystemPrompt(requirementsText, explicitName) }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.25,
          },
        }),
      }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    const obj = parseJsonObject(String(text));
    if (!obj) return null;

    const validated = CampaignDraftPlanSchema.safeParse(obj);
    if (!validated.success) return null;
    return {
      name: (explicitName || String(obj.name || validated.data.brandName || "AI Campaign")).slice(0, 120),
      plan: validated.data,
      modelUsed: model,
    };
  } catch {
    return null;
  }
}

/**
 * High-precision structured brief parser for Whop / Content Rewards / Sponsor briefs.
 * Understands DO/DON'T sections, @mentions, first-hashtag rules, YouTube title rules,
 * organic watermark guidelines, content filters, and embedded markdown/plain links.
 */
export function buildRuleBasedDraft(requirementsText: string, explicitName?: string): DraftResult {
  const text = requirementsText.trim();
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Extract markdown links [Label](https://...) and bare URLs
  const referenceLinks: Array<{ label: string; url: string }> = [];
  const seenUrls = new Set<string>();
  for (const m of text.matchAll(/\[([^\]]{1,80})\]\((https?:\/\/[^\s)]+)\)/g)) {
    const url = m[2].trim();
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      referenceLinks.push({ label: m[1].trim(), url });
    }
  }
  for (const m of text.matchAll(/(?<!\()(https?:\/\/[^\s)>"']+)/g)) {
    const url = m[1].replace(/[.,;]+$/, "");
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      const label = url.includes("drive.google")
        ? "Google Drive Asset"
        : url.includes("youtube.com") || url.includes("youtu.be")
          ? "Source YouTube Channel"
          : new URL(url).hostname;
      referenceLinks.push({ label, url });
    }
  }

  // Strip markdown link syntax from lines for cleaner rule reading
  const cleanLines = rawLines.map((l) =>
    l
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
      .replace(/^[-*•\d.)]+\s*/, "")
      .trim()
  );

  // 2. Extract @mentions and #hashtags (preserving exact order — first hashtag matters!)
  const requiredMentions = Array.from(
    new Set(text.match(/@[A-Za-z0-9._-]{2,40}/g) ?? [])
  ).slice(0, 8);
  const rawTags = Array.from(new Set(text.match(/#[A-Za-z0-9_]{2,40}/g) ?? [])).slice(0, 10);
  const hashtags = rawTags.length > 0 ? rawTags : [];

  // 3. Extract Brand Name (handles "Promote Good Kernel through...", "Brand: ...", or @handle)
  const promoteMatch = text.match(/promote\s+([A-Z][A-Za-z0-9 &'’-]{1,36}?)(?:\s+(?:through|via|on|in|with|using)\b|[.!,\n])/i);
  const brandLabelMatch = text.match(/(?:brand|sponsor|client|product)\s*[:\-–]\s*([A-Za-z0-9 .&'’-]{2,40})/i);
  const brandName = (
    promoteMatch?.[1]?.trim() ||
    brandLabelMatch?.[1]?.trim() ||
    (requiredMentions[0] ? requiredMentions[0].replace(/^@/, "") : "") ||
    explicitName ||
    cleanLines[0]?.slice(0, 36) ||
    "Brand Campaign"
  ).trim();

  // 4. Extract Campaign Title & Content Filter (e.g. "Content: Caylus YouTube Channel (REAL GTA 6 CONTENT ONLY)")
  const contentLine = cleanLines.find((l) => /^content\s*:/i.test(l));
  const contentFilter = contentLine
    ? contentLine.replace(/^content\s*:\s*/i, "").trim().slice(0, 220)
    : "";

  const inferredName = (
    explicitName ||
    (cleanLines[0] && cleanLines[0].length <= 68 && !/^content:/i.test(cleanLines[0])
      ? cleanLines[0]
      : `${brandName} Clipping Campaign`)
  ).slice(0, 110);

  // 5. Parse DO vs DON'T sections accurately
  const doRules: string[] = [];
  const dontRules: string[] = [];
  let section: "neutral" | "do" | "dont" = "neutral";

  for (const line of cleanLines) {
    const upper = line.toUpperCase();
    if (/^DO$/.test(upper) || /^DO\s*:/.test(upper)) {
      section = "do";
      continue;
    }
    if (/^DON['’]?T$/.test(upper) || /^DON['’]?T\s*:/.test(upper)) {
      section = "dont";
      continue;
    }
    if (/^(ACCOUNT|POST|GENERAL|CAMPAIGN SPECIFIC)\s+.*GUIDELINES|REQUIREMENTS/i.test(line)) {
      section = "neutral";
      continue;
    }
    if (line.length < 6) continue;

    const isNegative =
      section === "dont" ||
      line.startsWith("❌") ||
      /^(do not|don['’]?t|no\s+|never\s+)/i.test(line);
    const isPositive =
      section === "do" ||
      line.startsWith("✅") ||
      /^(must\b|follow\b|promote\b|all clips must\b|youtube clippers:|place the watermark|watermarks:)/i.test(line);

    const cleanedRule = line.replace(/^[✅❌]+\s*/, "").trim();
    if (isNegative) {
      if (dontRules.length < 14 && !dontRules.includes(cleanedRule)) dontRules.push(cleanedRule);
    } else if (isPositive) {
      if (doRules.length < 14 && !doRules.includes(cleanedRule)) doRules.push(cleanedRule);
    }
  }

  // 6. Detect promo code ONLY if explicitly written (never hallucinate!)
  const codeMatch = text.match(
    /(?:promo\s*code|coupon\s*code|discount\s*code|use\s*code)\s*[:\-]?\s*["'`]?([A-Z0-9_-]{3,20})["'`]?/i
  );
  const promoCode = codeMatch?.[1]?.toUpperCase() || "";

  // 7. Detect tone & overlay constraints from the brief
  const lower = text.toLowerCase();
  const forbidsClickbait = /no\s+clickbait|do not create clickbait|don['’]?t.*clickbait/i.test(text);
  const wantsOrganicWatermark =
    /watermark|logo|placement guide/i.test(text) || /organically/i.test(text);
  const wantsOpeningHook =
    !forbidsClickbait && /\b(opening hook|hook overlay|bold.*hook|first 3 seconds)\b/i.test(text);
  const wantsCta = /\b(cta|call to action|link in bio|use code|promo code)\b/i.test(text);

  const ytTitleMention = /youtube.*title/i.test(text) && requiredMentions[0];
  const firstLineMention = /first line.*(description|caption)/i.test(text) && requiredMentions[0];

  // 8. Build Platform-Accurate Caption & YouTube Title Templates
  const primaryMention = requiredMentions[0] || "";
  const tagLine = hashtags.join(" ");

  const captionLines: string[] = [];
  if (firstLineMention) {
    captionLines.push(`${primaryMention}`);
    captionLines.push(
      forbidsClickbait
        ? `[Write a unique, genuine reaction to this ${contentFilter ? "clip" : brandName + " moment"} — no clickbait]`
        : `Insane moment from this stream 🔥`
    );
  } else {
    captionLines.push(
      primaryMention
        ? `${primaryMention} — ${forbidsClickbait ? "[Unique clip description]" : `Check out ${brandName}`}`
        : `[Unique clip caption for ${brandName}]`
    );
  }
  if (promoCode) {
    captionLines.push(`Use code ${promoCode}`);
  }
  if (tagLine) {
    captionLines.push(tagLine);
  }
  const captionTemplate = captionLines.join("\n").slice(0, 750);

  const youtubeTitleTemplate = ytTitleMention
    ? `[Unique Clip Moment Title] ${primaryMention}${hashtags[0] ? ` ${hashtags[0]}` : ""}`.slice(0, 120)
    : `[Unique Clip Title]${hashtags[0] ? ` ${hashtags[0]}` : ""}`.slice(0, 120);

  // 9. Build sensible on-screen overlays (respecting "organic watermark" & "no clickbait"!)
  const hookText = wantsOpeningHook
    ? (promoCode ? `${brandName.toUpperCase()} · CODE ${promoCode}` : `${brandName.toUpperCase()}`)
    : "";
  const badgeText = promoCode
    ? `CODE: ${promoCode}`
    : primaryMention || brandName;
  const ctaText = wantsCta
    ? promoCode
      ? `Use code ${promoCode} — ${brandName}`
      : `Check out ${brandName}`
    : "";

  const imagePlacement: CampaignDraftPlan["imagePlacement"] = lower.includes("top left")
    ? "top_left_watermark"
    : lower.includes("top right")
      ? "top_right_watermark"
      : lower.includes("bottom left")
        ? "bottom_left_watermark"
        : lower.includes("bottom right") || wantsOrganicWatermark
          ? "bottom_right_watermark"
          : lower.includes("top banner")
            ? "top_banner"
            : lower.includes("end card") || lower.includes("outro")
              ? "end_card"
              : "bottom_card";

  const checklist = [
    ...doRules.slice(0, 4),
    ...dontRules.slice(0, 3).map((r) => `AVOID: ${r}`),
  ].slice(0, 8);

  const summary = `Campaign for ${brandName}${contentFilter ? ` (${contentFilter})` : ""}. ${
    wantsOrganicWatermark
      ? "Places brand watermark organically on screen"
      : "Applies branded overlays"
  }${primaryMention ? `, tags ${primaryMention}` : ""}${
    hashtags[0] ? `, and leads hashtags with ${hashtags[0]}` : ""
  }${forbidsClickbait ? " without clickbait." : "."}`;

  const imagePrompt = `Minimal clean transparent-style brand logo watermark badge for "${brandName}", sleek flat vector emblem on deep solid black background, crisp readable typography, high contrast, designed to sit organically in the corner of a gaming/creator short-form video`;

  const plan: CampaignDraftPlan = {
    summary: summary.slice(0, 580),
    brandName: brandName.slice(0, 80),
    contentFilter,
    requiredMentions,
    hookText,
    badgeText: badgeText.slice(0, 60),
    ctaText,
    enableHookOverlay: wantsOpeningHook,
    enableBadgeOverlay: !wantsOrganicWatermark || Boolean(promoCode),
    enableCtaOverlay: wantsCta,
    enableImageOverlay: true,
    captionTemplate,
    youtubeTitleTemplate,
    hashtags,
    doRules,
    dontRules,
    customRules: [
      ...doRules.slice(0, 6).map((rule) => ({ category: "Required", rule, severity: "required" as const })),
      ...dontRules.slice(0, 6).map((rule) => ({ category: "Avoid", rule, severity: "avoid" as const })),
    ],
    checklist,
    referenceLinks: referenceLinks.slice(0, 8),
    imagePrompt: imagePrompt.slice(0, 580),
    imagePlacement,
    imageOpacity: wantsOrganicWatermark ? 0.82 : 0.95,
    imageScalePct: wantsOrganicWatermark ? 22 : 34,
    imageStartPct: wantsOrganicWatermark ? 0 : 62,
    imageDurationSec: wantsOrganicWatermark ? 0 : 5, // 0 = entire clip duration
    textOverlays: [],
  };

  return {
    name: inferredName,
    plan,
    modelUsed: "smart-brief-parser",
  };
}

export async function draftCampaignFromRequirements(
  requirementsText: string,
  explicitName?: string
): Promise<DraftResult> {
  const fromGemini = await tryGeminiDraft(requirementsText, explicitName);
  if (fromGemini) return fromGemini;

  const deepseekKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (deepseekKey) {
    const res = await tryOpenAiCompatibleDraft(
      "https://api.deepseek.com/chat/completions",
      deepseekKey,
      "deepseek-chat",
      requirementsText,
      explicitName
    );
    if (res) return res;
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    const res = await tryOpenAiCompatibleDraft(
      "https://openrouter.ai/api/v1/chat/completions",
      openRouterKey,
      process.env.OPENROUTER_MODEL?.trim() || "deepseek/deepseek-chat",
      requirementsText,
      explicitName
    );
    if (res) return res;
  }

  return buildRuleBasedDraft(requirementsText, explicitName);
}
