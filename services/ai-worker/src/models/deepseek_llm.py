from __future__ import annotations

import json
import os
import re
from typing import Any, Dict, Optional, Tuple

import httpx

DEFAULT_DEEPSEEK_HF_MODEL = "deepseek-ai/DeepSeek-R1-Distill-Qwen-7B"

_CACHED_MODEL_ID: Optional[str] = None
_CACHED_MODEL: Any = None
_CACHED_TOKENIZER: Any = None


def _build_campaign_prompt(requirements_text: str, explicit_name: Optional[str] = None) -> str:
    name_hint = f"Suggested campaign name: {explicit_name}\n" if explicit_name else ""
    return (
        "You are an expert short-form clipping campaign director (Whop Content Rewards, TikTok, Reels, YouTube Shorts).\n"
        "Read the campaign brief below carefully. Every brief is different — adapt completely to what THIS specific brief asks for.\n"
        "Rules:\n"
        "- Extract EVERY unique requirement into categorized customRules (e.g. Branding, Captions, Audio/Sound, Clip Length, Account, Engagement, Disqualifiers).\n"
        "- NEVER invent promo codes or clickbait hooks if the brief does not ask for them or forbids clickbait.\n"
        "- If the brief asks for organic watermarks/logos, set enableImageOverlay=true, enableHookOverlay=false, enableCtaOverlay=false, imageDurationSec=0.\n"
        "- If the brief asks for specific on-screen callouts/text at specific times, put them in textOverlays[].\n"
        "- Extract exact @mentions, #hashtags in required order, TikTok/Reels caption template, and YouTube Shorts title template.\n"
        "- If the brief specifies clip length, set recommendedMinSeconds and recommendedMaxSeconds (between 10 and 180).\n\n"
        f"{name_hint}Campaign Brief:\n\"\"\"\n{requirements_text[:7000]}\n\"\"\"\n\n"
        "Respond with ONLY a single valid JSON object (no markdown fences) with these keys:\n"
        "{\n"
        '  "name": "Clear campaign name",\n'
        '  "summary": "2-sentence summary",\n'
        '  "brandName": "Brand being promoted",\n'
        '  "contentFilter": "Footage / topic restriction if any, else empty string",\n'
        '  "requiredMentions": ["@handle"],\n'
        '  "hashtags": ["#FirstTag"],\n'
        '  "hookText": "",\n'
        '  "badgeText": "",\n'
        '  "ctaText": "",\n'
        '  "enableHookOverlay": false,\n'
        '  "enableBadgeOverlay": false,\n'
        '  "enableCtaOverlay": false,\n'
        '  "enableImageOverlay": true,\n'
        '  "captionTemplate": "Ready-to-post TikTok/Reels caption",\n'
        '  "youtubeTitleTemplate": "Ready-to-post YouTube Shorts title",\n'
        '  "doRules": ["Required DO rule 1"],\n'
        '  "dontRules": ["Forbidden DON\'T rule 1"],\n'
        '  "customRules": [{"category": "Branding", "rule": "...", "severity": "required"}],\n'
        '  "checklist": ["Top 5 checks before posting"],\n'
        '  "recommendedMinSeconds": 15,\n'
        '  "recommendedMaxSeconds": 60,\n'
        '  "recommendedLayoutMode": "auto",\n'
        '  "recommendedMemeIntensity": "subtle",\n'
        '  "imagePrompt": "Clean visual prompt if AI needs to generate a graphic",\n'
        '  "imagePlacement": "bottom_right_watermark",\n'
        '  "imageOpacity": 0.85,\n'
        '  "imageScalePct": 22,\n'
        '  "imageStartPct": 0,\n'
        '  "imageDurationSec": 0,\n'
        '  "textOverlays": [{"kind": "callout", "text": "...", "position": "top", "startSec": 0.5, "durationSec": 4}]\n'
        "}\n"
        'Allowed imagePlacement: "top_left_watermark", "top_right_watermark", "bottom_left_watermark", "bottom_right_watermark", "top_banner", "bottom_card", "top_right_badge", "end_card".\n'
        'Allowed recommendedLayoutMode: "auto", "facecam_gameplay", "single_track", "split_duo", "fill_blur".\n'
        'Allowed recommendedMemeIntensity: "off", "subtle", "viral".\n'
        'Allowed customRules.severity: "required", "avoid", "tip".'
    )


def _extract_json_from_deepseek(raw_text: str) -> Optional[Dict[str, Any]]:
    # Strip DeepSeek-R1 <think>...</think> reasoning block before JSON parsing
    cleaned = re.sub(r"<think>.*?</think>", "", raw_text, flags=re.DOTALL | re.IGNORECASE).strip()
    cleaned = re.sub(r"^```(?:json)?", "", cleaned, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"```$", "", cleaned).strip()

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(cleaned[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            return None
    return None


def _run_self_hosted_deepseek(prompt: str) -> Tuple[Optional[str], Optional[str]]:
    """Run open-source DeepSeek-R1-Distill-Qwen-7B (MIT) directly on Modal CUDA GPU."""
    global _CACHED_MODEL_ID, _CACHED_MODEL, _CACHED_TOKENIZER

    try:
        import torch  # type: ignore

        if not torch.cuda.is_available():
            return None, None

        from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore

        model_id = os.getenv("DEEPSEEK_HF_MODEL", DEFAULT_DEEPSEEK_HF_MODEL).strip()
        if _CACHED_MODEL is None or _CACHED_MODEL_ID != model_id:
            print(f"[deepseek-llm] Loading open-source {model_id} onto CUDA GPU...")
            _CACHED_TOKENIZER = AutoTokenizer.from_pretrained(model_id)
            _CACHED_MODEL = AutoModelForCausalLM.from_pretrained(
                model_id,
                torch_dtype=torch.bfloat16,
                device_map="auto",
            )
            _CACHED_MODEL_ID = model_id

        messages = [{"role": "user", "content": prompt}]
        text_in = _CACHED_TOKENIZER.apply_chat_template(
            messages,
            tokenize=False,
            add_generation_prompt=True,
        )
        inputs = _CACHED_TOKENIZER([text_in], return_tensors="pt").to(_CACHED_MODEL.device)
        with torch.inference_mode():
            out_ids = _CACHED_MODEL.generate(
                **inputs,
                max_new_tokens=1800,
                temperature=0.3,
                top_p=0.9,
                do_sample=True,
                pad_token_id=_CACHED_TOKENIZER.eos_token_id,
            )
        new_tokens = out_ids[0][inputs["input_ids"].shape[1] :]
        decoded = _CACHED_TOKENIZER.decode(new_tokens, skip_special_tokens=True)
        short_name = model_id.split("/")[-1].lower()
        return decoded, f"{short_name} (self-hosted)"
    except Exception as exc:
        print(f"[deepseek-llm] Self-hosted DeepSeek GPU inference failed: {exc}")
        return None, None


def _run_deepseek_api_fallback(prompt: str) -> Tuple[Optional[str], Optional[str]]:
    api_key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    if not api_key:
        return None, None
    try:
        resp = httpx.post(
            "https://api.deepseek.com/chat/completions",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={
                "model": "deepseek-chat",
                "response_format": {"type": "json_object"},
                "temperature": 0.25,
                "messages": [{"role": "user", "content": prompt}],
            },
            timeout=60.0,
        )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"]
        return str(content), "deepseek-chat (api)"
    except Exception as exc:
        print(f"[deepseek-llm] DeepSeek API fallback failed: {exc}")
        return None, None


def draft_campaign_with_deepseek(
    requirements_text: str,
    existing_plan: Dict[str, Any],
    explicit_name: Optional[str] = None,
) -> Tuple[Optional[str], Dict[str, Any], Optional[str]]:
    """
    Use self-hosted open-source DeepSeek-R1-Distill-Qwen-7B on Modal GPU to understand
    ANY campaign brief and produce a rich, normalized campaign plan merged with reference links.
    Returns (new_name_or_none, merged_plan, model_used_or_none).
    """
    prompt = _build_campaign_prompt(requirements_text, explicit_name)
    raw_out, model_used = _run_self_hosted_deepseek(prompt)
    if not raw_out:
        raw_out, model_used = _run_deepseek_api_fallback(prompt)
    if not raw_out:
        return None, existing_plan, None

    parsed = _extract_json_from_deepseek(raw_out)
    if not parsed:
        print("[deepseek-llm] Could not parse valid JSON from DeepSeek output; keeping existing plan.")
        return None, existing_plan, None

    allowed_placements = {
        "top_left_watermark",
        "top_right_watermark",
        "bottom_left_watermark",
        "bottom_right_watermark",
        "top_banner",
        "bottom_card",
        "top_right_badge",
        "end_card",
    }
    allowed_layouts = {"auto", "facecam_gameplay", "single_track", "split_duo", "fill_blur"}
    allowed_memes = {"off", "subtle", "viral"}

    merged = dict(existing_plan)

    for str_key in (
        "summary",
        "brandName",
        "contentFilter",
        "hookText",
        "badgeText",
        "ctaText",
        "captionTemplate",
        "youtubeTitleTemplate",
        "imagePrompt",
    ):
        val = parsed.get(str_key)
        if isinstance(val, str):
            merged[str_key] = val.strip()[:750]

    for bool_key in (
        "enableHookOverlay",
        "enableBadgeOverlay",
        "enableCtaOverlay",
        "enableImageOverlay",
    ):
        if isinstance(parsed.get(bool_key), bool):
            merged[bool_key] = parsed[bool_key]

    for list_key in ("requiredMentions", "hashtags", "doRules", "dontRules", "checklist"):
        val = parsed.get(list_key)
        if isinstance(val, list):
            merged[list_key] = [str(x).strip()[:260] for x in val if str(x).strip()][:16]

    if isinstance(parsed.get("customRules"), list):
        clean_rules = []
        for item in parsed["customRules"][:20]:
            if isinstance(item, dict) and item.get("rule"):
                sev = str(item.get("severity") or "required").lower()
                if sev not in ("required", "avoid", "tip"):
                    sev = "required"
                clean_rules.append(
                    {
                        "category": str(item.get("category") or "Rule").strip()[:50],
                        "rule": str(item.get("rule")).strip()[:300],
                        "severity": sev,
                    }
                )
        if clean_rules:
            merged["customRules"] = clean_rules

    if isinstance(parsed.get("textOverlays"), list):
        clean_overlays = []
        for ov in parsed["textOverlays"][:12]:
            if isinstance(ov, dict) and str(ov.get("text") or "").strip():
                pos = str(ov.get("position") or "top").lower()
                if pos not in ("top", "center", "bottom"):
                    pos = "top"
                kind = str(ov.get("kind") or "callout").lower()
                if kind not in ("hook", "badge", "cta", "callout"):
                    kind = "callout"
                clean_overlays.append(
                    {
                        "kind": kind,
                        "text": str(ov["text"]).strip()[:140],
                        "position": pos,
                        "startSec": max(0.0, min(180.0, float(ov.get("startSec") or 0))),
                        "durationSec": max(0.0, min(180.0, float(ov.get("durationSec") or 4))),
                    }
                )
        merged["textOverlays"] = clean_overlays

    placement = str(parsed.get("imagePlacement") or "")
    if placement in allowed_placements:
        merged["imagePlacement"] = placement

    if isinstance(parsed.get("imageOpacity"), (int, float)):
        merged["imageOpacity"] = max(0.2, min(1.0, float(parsed["imageOpacity"])))
    if isinstance(parsed.get("imageScalePct"), (int, float)):
        merged["imageScalePct"] = max(10, min(85, int(round(float(parsed["imageScalePct"])))))
    if isinstance(parsed.get("imageStartPct"), (int, float)):
        merged["imageStartPct"] = max(0, min(95, int(round(float(parsed["imageStartPct"])))))
    if isinstance(parsed.get("imageDurationSec"), (int, float)):
        merged["imageDurationSec"] = max(0, min(180, int(round(float(parsed["imageDurationSec"])))))

    if isinstance(parsed.get("recommendedMinSeconds"), (int, float)):
        merged["recommendedMinSeconds"] = max(10, min(180, int(round(float(parsed["recommendedMinSeconds"])))))
    if isinstance(parsed.get("recommendedMaxSeconds"), (int, float)):
        rec_min = int(merged.get("recommendedMinSeconds") or 15)
        merged["recommendedMaxSeconds"] = max(rec_min, min(180, int(round(float(parsed["recommendedMaxSeconds"])))))
    if str(parsed.get("recommendedLayoutMode") or "") in allowed_layouts:
        merged["recommendedLayoutMode"] = str(parsed["recommendedLayoutMode"])
    if str(parsed.get("recommendedMemeIntensity") or "") in allowed_memes:
        merged["recommendedMemeIntensity"] = str(parsed["recommendedMemeIntensity"])

    new_name = str(parsed.get("name") or "").strip()[:120] or None
    return new_name, merged, model_used
