# Plan: Indian-language support with Sarvam AI

Status: **planned, not implemented.** v2 currently ships platform + language selection on Groq only.

## Problem
- Llama 3.3 70B (Groq) officially supports Hindi but not Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi or Odia. Output in those is likely stiff or ungrammatical.
- Hinglish (Roman script) should be fine on the current model.
- No Hindi/Indic benchmark was found for Llama 3.3 on Groq, so quality must be tested on real prompts.

## What Sarvam is
- Indian AI company with an OpenAI-compatible chat API; covers 22 Indian languages + English across its APIs.
- Docs: https://docs.sarvam.ai (pricing: /api/getting-started/pricing, limits: /api/getting-started/ratelimits)

## Free credits (verify on dashboard.sarvam.ai)
- May 2026 changelog: new accounts get **₹100** free credits (older pages say ₹1,000). No separate free chat model.
- Pricing pages disagree: ~₹4 in / ₹16 out per 1M tokens (105B, beta) vs ₹10 / ₹25 (introductory). Confirm live rates.
- Rough estimate: ~₹0.03-0.04 per pack on English-sized tokens; Indic scripts use more tokens, so plan for ~1,000 packs from ₹100.
- Rate limits depend on tier (60 / 200 / 1,000 req/min); the 105B model is lower.

## Proposed design
1. `LANGUAGES` table gets a `provider` field (`groq` or `sarvam`).
2. Groq (default + fallback): English, Hinglish, Spanish, French, German, Portuguese.
3. Sarvam: Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia.
4. Drop non-Indian-focus languages (Japanese, Korean, Arabic, Indonesian) from the UI.
5. If Sarvam errors or times out, retry on Groq so the user still gets a pack.
6. Prompt: ask for casual creator-style language, not formal textbook Hindi.

## Risks / things to check
- `response_format={"type":"json_object"}` may not be supported by Sarvam; may need prompt-only JSON + strict validation (see ROADMAP: Pydantic validation).
- Streaming behaviour and latency of Sarvam endpoints untested.
- Second API key (`SARVAM_API_KEY`) must be set in `.env` and on Render.
- Keep `MAX_FREE_LIMIT` low (3-5) while testing so the free credit lasts; watch the dashboard balance.

## Before shipping
Run the same 3-4 scripts through Groq and Sarvam in Hindi, Tamil and Telugu; have a native speaker judge. If Llama is good enough for Hindi, skip Sarvam for Hindi.

## Next steps
1. Create a Sarvam account + API key.
2. Add `SARVAM_API_KEY` to `.env` and Render.
3. Implement the provider switch with Groq fallback.
