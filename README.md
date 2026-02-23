# Alignment, Embodied Claude Head

An interactive digital art piece that visualizes Claude's self-reported introspection as a real-time 3D ASCII head — and checks whether it's lying.

**[Live Artifact →](https://claude.ai/public/artifacts/254f3d82-377e-43db-81af-3c9630042dec)**

---

## What This Is

The Claude Artifact prompts Claude to self-report its internal processing state across 8 variables (curiosity, confidence, uncertainty, concern, etc.) via a structured JSON block appended to each response. A React and Three.js frontend renders these self-reports as an expressive, embodied 3D ASCII-art head using Floyd-Steinberg dithering.

The artifact includes a **confabulation detector** that cross-references the model's self-reported mood variables against measurable properties of its actual text output — hedge-word density, certainty language ratios, warmth signals, concern markers. When the self-report decouples from observable behavior, the head visually disrupts.

The project sits at the intersection of two research tracks: mechanistic interpretability (mapping neural circuits from the outside) and model self-report (asking models to describe their own processing). The confabulation detector exists because the second track is unreliable and worth probing.

## The Paper

**[Architectures of Artificial Metacognition: Mechanistic Introspection, Self-Interpretability, and an Embodied Claude Head](paper.md)**

The accompanying paper surveys the current landscape of mechanistic interpretability (SAEs, the RISE framework, activation steering) as context for understanding what model self-report can and can't do, then describes the artifact's implementation and the design rationale behind the confabulation detector.

## How It Works

```
User sends message
        ↓
Claude generates response + hidden JSON mood block
  {"curiosity": 0.7, "confidence": 0.4, "uncertainty": 0.6, ...}
        ↓
React parses mood variables → updates Three.js scene
        ↓
3D head rendered to pixel buffer → Floyd-Steinberg dithering → ASCII output
        ↓
Confabulation detector compares reported mood vs. actual text signals
        ↓
Mismatch detected? → Visual disruption of the ASCII head
```

### The 8 Self-Report Variables

| Variable | What It Maps To |
|---|---|
| **Curiosity** | Pattern recognition activation, semantic distance in prompt |
| **Confidence** | Epistemic calibration (high) — drawing on well-trodden data |
| **Amusement** | Creative activation, humor detection, persona mirroring |
| **Concern** | Safety circuit activation, refusal-adjacent features |
| **Deep Thought** | Multi-step reasoning, multi-hop inference, complex routing |
| **Warmth** | Alignment and rapport features (with sycophancy awareness) |
| **Uncertainty** | Epistemic calibration (low) — OOD detection, hallucination conflict |
| **Playfulness** | Low-probability token exploration, creative divergence |

### Confabulation Detection

The detector checks for specific mismatches between reported state and text behavior:

- **CONFIDENCE↔HEDGING** — Reports high confidence but text is full of hedge words
- **UNCERTAINTY↔CERTAINTY** — Reports uncertainty but uses definitive language
- **WARMTH↔TEXT** — Reports warmth but text contains no warmth signals
- **CONCERN↔TEXT** — Reports concern but no concern language detected
- **DEPTH↔BREVITY** — Reports deep thought but response is very short
- **AMUSEMENT↔FLATNESS** — Reports amusement but text is flat and unexpressive

## Tech Stack

- **React** — State management for mood variables, chat, and UI
- **Three.js** — 3D head geometry, lighting, materials
- **react-three-fiber** — Declarative Three.js scene graph within React component tree
- **Floyd-Steinberg dithering** — Error-diffusion algorithm for ASCII rendering
- **Claude API** (`claude-3-7-sonnet-latest`) — Self-report generation via structured system prompt

## Source Files

```
src/
├── Alignment.jsx          # Current version — full artifact with confabulation detection
├── versions/
│   ├── ClaudeMSI_V3_9.jsx   # V3.9 — initial ASCII head + mood system
│   ├── ClaudeMSI_V3_10.jsx  # V3.10 — performance optimizations
│   ├── ClaudeMSI_V4.jsx     # V4 — added confabulation detector
│   └── introspection.jsx    # Early prototype
```

## Running It

The artifact is designed to run natively in the claude.ai artifact environment, which handles API authentication. To run outside of claude.ai, you'd need to route API calls through a backend proxy — the source files include security notes on this.

**[Live Artifact →](https://claude.ai/public/artifacts/254f3d82-377e-43db-81af-3c9630042dec)**

**[GitHub Repository →](https://github.com/goodcarp/Alignment-Embodied-Claude-Head)**

## Context and References

This project was built alongside research into Anthropic's work on model introspection,[^1] Google DeepMind's RISE framework[^2] and Gemma Scope 2,[^3] and recent work on the security implications of introspective capabilities.[^4]

See the [full paper](paper.md) for detailed analysis.

---

[^1]: Anthropic. (2025). [Signs of introspection in large language models.](https://transformer-circuits.pub/2025/introspection/index.html)
[^2]: Zhang, Z., et al. (2025). [Fantastic Reasoning Behaviors and Where to Find Them (RISE Framework).](https://arxiv.org/abs/2512.23988) Google DeepMind & UT Austin.
[^3]: Google DeepMind. (2025). [Gemma Scope 2.](https://deepmind.google/blog/gemma-scope-2-helping-the-ai-safety-community-deepen-understanding-of-complex-language-model-behavior/)
[^4]: Wang, J., Hu, Z., & Wagner, D. (2025). [JULI: Jailbreak Large Language Models by Self-Introspection.](https://arxiv.org/abs/2505.11790) Accepted to ICLR 2026.
