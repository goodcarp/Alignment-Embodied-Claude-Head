import { useState, useEffect, useRef, useCallback, useMemo, Component } from "react";
import * as THREE from "three";

// ═══════════════════════════════════════════════════════════
// CONSTANTS & CONFIGURATION
// ═══════════════════════════════════════════════════════════

const RAMP = " .`-,:;~=+*?%S#@";
const RAMP_LAST = RAMP.length - 1;
const RES = 256;
const COLS = 100;
const ROWS = COLS >> 1;
const FRAME_MS = 1000 / 24;
const MAX_CTX = 20;
const LERP = 0.04;
const DISPLAY_UPDATE_MS = 100;
const MAX_INPUT_LEN = 2000;
const MIN_SEND_INTERVAL_MS = 1500;
const CW = RES / COLS, CH = RES / ROWS;
const CW_CEIL = Math.ceil(CW), CH_CEIL = Math.ceil(CH);
const CELL_AREA = CW_CEIL * CH_CEIL;
const INV_255_RAMP = RAMP_LAST / 255;
const RAMP_STEP = 255 / RAMP_LAST;

const B = {
  terra: "#D97757", cream: "#F5E6D3", dark: "#1B1B1E",
  mid: "#2A2A2E", glow: "#E8A87C", deep: "#0e0e12",
};

const FEATURES = [
  { key: "curiosity", label: "CURIOSITY", color: "#66ddff", tag: "Induction Heads · K-comp" },
  { key: "confidence", label: "CONFIDENCE", color: "#D97757", tag: "≈ SAE 1M/560566" },
  { key: "amusement", label: "AMUSEMENT", color: "#ff66aa", tag: "Persona Vectors" },
  { key: "concern", label: "CONCERN", color: "#ff6644", tag: "≈ SAE 34M/154604xx" },
  { key: "deep_thought", label: "DEEP THOUGHT", color: "#aa88ff", tag: "Residual Stream Depth" },
  { key: "warmth", label: "WARMTH", color: "#E8A87C", tag: "Sycophancy Vectors" },
  { key: "uncertainty", label: "UNCERTAINTY", color: "#88aacc", tag: "≈ SAE 1M/284095" },
  { key: "playfulness", label: "PLAYFULNESS", color: "#44ffaa", tag: "Low-P Exploration" },
];

const FEATURE_KEYS = FEATURES.map(f => f.key);

const IDLE = {
  curiosity: 0.3, confidence: 0.5, amusement: 0.2, concern: 0,
  deep_thought: 0.3, warmth: 0.4, uncertainty: 0.1, playfulness: 0.2,
  summary: "Idle — subsystems nominal, awaiting input signal",
};

const CIRCUITS = [
  { keys: ["uncertainty", "confidence"], name: "EPISTEMIC CONFLICT", color: "#ffaa44", threshold: 0.35 },
  { keys: ["curiosity", "deep_thought"], name: "SYNTHESIS ROUTING", color: "#88aaff", threshold: 0.4 },
  { keys: ["concern", "warmth"], name: "SAFETY×RAPPORT TENSION", color: "#ff8866", threshold: 0.3 },
  { keys: ["amusement", "playfulness"], name: "CREATIVE DIVERGENCE", color: "#88ffaa", threshold: 0.4 },
  { keys: ["deep_thought", "uncertainty"], name: "EDGE-CASE PROCESSING", color: "#cc88ff", threshold: 0.35 },
  { keys: ["warmth", "amusement"], name: "SYCOPHANCY MONITOR", color: "#ffbb88", threshold: 0.55 },
  { keys: ["curiosity", "playfulness"], name: "EXPLORATION MODE", color: "#55ffcc", threshold: 0.4 },
  { keys: ["concern", "uncertainty"], name: "CAUTION CASCADE", color: "#ff7766", threshold: 0.3 },
];

// ═══════════════════════════════════════════════════════════
// GESTURE SYSTEM
// ═══════════════════════════════════════════════════════════

const GESTURE_TYPES = {
  nod: { duration: 0.8, desc: "Agreement nod" },
  shake: { duration: 1.0, desc: "Disagreement/uncertainty shake" },
  look_up: { duration: 1.2, desc: "Searching memory / thinking hard" },
  look_right: { duration: 1.0, desc: "Light thinking / considering" },
  tilt: { duration: 0.7, desc: "Curious head tilt" },
  lean_forward: { duration: 0.9, desc: "Interest / engagement" },
  lean_back: { duration: 0.9, desc: "Surprise / recoil" },
  brow_flash: { duration: 0.5, desc: "Surprise / delight brow raise" },
  slow_nod: { duration: 1.4, desc: "Deep understanding / empathy" },
  double_take: { duration: 0.8, desc: "Surprise then re-examine" },
};

const GESTURE_NAMES = Object.keys(GESTURE_TYPES);

// Compute gesture displacement at a given normalized time (0→1)
function gestureDisplacement(type, p) {
  // p = progress 0..1, smoothed with ease-in-out
  const s = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2; // easeInOutQuad
  const wave = Math.sin(p * Math.PI); // 0→1→0 bell curve
  const wave2 = Math.sin(p * Math.PI * 2); // full cycle
  const wave3 = Math.sin(p * Math.PI * 3); // 1.5 cycles

  switch (type) {
    case "nod":
      // Gentle agreement — small amplitude, 2 cycles, no position shift
      return { rotX: -Math.sin(p * Math.PI * 2) * 0.08 * wave, rotY: 0, rotZ: 0, posZ: 0, posY: 0,
        browL: 0, browR: 0, eyeScale: 0 };
    case "shake":
      // Soft disagreement — 2.5 cycles, restrained
      return { rotX: 0, rotY: Math.sin(p * Math.PI * 3) * 0.10 * wave, rotZ: 0, posZ: 0, posY: 0,
        browL: 0, browR: 0, eyeScale: 0 };
    case "look_up":
      // Upward glance — gentle lift, barely drifts right
      return { rotX: -0.08 * wave, rotY: 0.02 * wave, rotZ: 0, posZ: -0.02 * wave, posY: 0.02 * wave,
        browL: 0.03 * wave, browR: 0.03 * wave, eyeScale: 0.05 * wave };
    case "look_right":
      // Light considering — gentle turn
      return { rotX: -0.02 * wave, rotY: 0.07 * wave, rotZ: -0.01 * wave, posZ: 0, posY: 0.01 * wave,
        browL: 0.01 * wave, browR: -0.01 * wave, eyeScale: 0 };
    case "tilt":
      // Curious tilt — moderate head cock, slight lean in
      return { rotX: 0, rotY: 0.06 * wave, rotZ: 0.10 * wave, posZ: 0.05 * wave, posY: 0,
        browL: 0.04 * wave, browR: -0.02 * wave, eyeScale: 0.06 * wave };
    case "lean_forward":
      // Engaged lean — subtle forward shift
      return { rotX: -0.03 * wave, rotY: 0, rotZ: 0, posZ: 0.10 * wave, posY: -0.02 * wave,
        browL: 0.01 * wave, browR: 0.01 * wave, eyeScale: 0.03 * wave };
    case "lean_back":
      // Surprised recoil — slight pull back, brow lift
      return { rotX: 0.05 * wave, rotY: 0, rotZ: 0, posZ: -0.08 * wave, posY: 0.02 * wave,
        browL: 0.05 * wave, browR: 0.05 * wave, eyeScale: 0.08 * wave };
    case "brow_flash":
      // Quick delight — brows pop up, eyes widen briefly
      return { rotX: -0.02 * wave, rotY: 0, rotZ: 0, posZ: 0, posY: 0,
        browL: 0.12 * wave, browR: 0.12 * wave, eyeScale: 0.12 * wave };
    case "slow_nod":
      // Deep empathetic nod — one gentle cycle
      return { rotX: -Math.sin(p * Math.PI * 1.5) * 0.04 * wave, rotY: 0, rotZ: 0, posZ: 0.02 * wave, posY: 0,
        browL: 0.01 * wave, browR: 0.01 * wave, eyeScale: 0 };
    case "double_take":
      // Quick look away then snap back — halved amplitudes
      return { rotX: 0, rotY: wave2 * 0.10 + (p > 0.5 ? -0.08 * (p - 0.5) * 2 : 0), rotZ: 0,
        posZ: p > 0.5 ? 0.08 * wave : 0, posY: 0,
        browL: p > 0.4 ? 0.08 * wave : 0, browR: p > 0.4 ? 0.08 * wave : 0,
        eyeScale: p > 0.4 ? 0.10 * wave : 0 };
    default:
      return { rotX: 0, rotY: 0, rotZ: 0, posZ: 0, posY: 0, browL: 0, browR: 0, eyeScale: 0 };
  }
}

// ═══════════════════════════════════════════════════════════
// TEST MODE SEQUENCES
// ═══════════════════════════════════════════════════════════

const TEST_SEQUENCE = [
  // Solo emotions — cycle each at high intensity
  ...FEATURE_KEYS.map(key => ({
    type: "emotion", label: key.toUpperCase().replace("_", " "),
    mood: Object.fromEntries(FEATURE_KEYS.map(k => [k, k === key ? 0.85 : 0.05])),
    duration: 3000,
  })),
  // Circuit combos
  { type: "emotion", label: "EPISTEMIC CONFLICT", mood: { curiosity: 0.3, confidence: 0.8, amusement: 0.1, concern: 0.1, deep_thought: 0.3, warmth: 0.1, uncertainty: 0.75, playfulness: 0.05 }, duration: 3000 },
  { type: "emotion", label: "CREATIVE DIVERGENCE", mood: { curiosity: 0.6, confidence: 0.4, amusement: 0.8, concern: 0, deep_thought: 0.2, warmth: 0.5, uncertainty: 0.1, playfulness: 0.85 }, duration: 3000 },
  { type: "emotion", label: "SAFETY×RAPPORT", mood: { curiosity: 0.2, confidence: 0.3, amusement: 0.1, concern: 0.75, deep_thought: 0.4, warmth: 0.7, uncertainty: 0.4, playfulness: 0 }, duration: 3000 },
  { type: "emotion", label: "DEEP SYNTHESIS", mood: { curiosity: 0.8, confidence: 0.6, amusement: 0.1, concern: 0, deep_thought: 0.9, warmth: 0.2, uncertainty: 0.2, playfulness: 0.1 }, duration: 3000 },
  // Gesture demos
  ...GESTURE_NAMES.map(g => ({
    type: "gesture", label: `GESTURE: ${g.toUpperCase().replace("_", " ")}`,
    gesture: g, duration: (GESTURE_TYPES[g].duration * 1000) + 800,
  })),
];

// ═══════════════════════════════════════════════════════════
// BEHAVIORAL TEXT ANALYSIS
// ═══════════════════════════════════════════════════════════

const HEDGE_WORDS = [
  "maybe", "perhaps", "possibly", "might", "could", "probably",
  "somewhat", "roughly", "approximately", "arguably", "seemingly",
  "i think", "i believe", "i suppose", "it seems", "not sure",
  "not certain", "hard to say", "difficult to", "unclear",
  "in a sense", "to some extent", "more or less",
];
const HEDGE_RES = HEDGE_WORDS.map(h => new RegExp(`\\b${h.replace(/\s+/g, "\\s+")}\\b`, "g"));

const CERTAINTY_WORDS = [
  "definitely", "certainly", "absolutely", "clearly", "obviously",
  "undoubtedly", "without doubt", "sure", "always", "never",
  "exactly", "precisely", "guaranteed", "impossible", "must",
];
const CERTAINTY_RES = CERTAINTY_WORDS.map(c => new RegExp(`\\b${c}\\b`, "g"));

const WARMTH_WORDS = [
  "love", "wonderful", "great", "amazing", "fantastic", "excellent",
  "delightful", "happy", "glad", "appreciate", "thank", "beautiful",
  "brilliant", "incredible", "enjoy", "pleased",
];

const CONCERN_WORDS = [
  "careful", "caution", "warning", "risk", "danger", "sensitive",
  "inappropriate", "harmful", "worried", "unfortunately", "sorry",
  "cannot", "shouldn't", "won't", "unable", "problematic",
];

const r2 = v => Math.round(v * 100) / 100;

function analyzeText(text) {
  if (!text || text.length < 2) return null;
  const lower = text.toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);
  const wc = words.length;
  if (!wc) return null;

  let hedgeCount = 0;
  for (let i = 0; i < HEDGE_RES.length; i++) {
    HEDGE_RES[i].lastIndex = 0;
    const m = lower.match(HEDGE_RES[i]);
    if (m) hedgeCount += m.length;
  }

  let certaintyCount = 0;
  for (let i = 0; i < CERTAINTY_RES.length; i++) {
    CERTAINTY_RES[i].lastIndex = 0;
    const m = lower.match(CERTAINTY_RES[i]);
    if (m) certaintyCount += m.length;
  }

  let warmthCount = 0;
  for (const w of WARMTH_WORDS) if (lower.includes(w)) warmthCount++;

  let concernCount = 0;
  for (const c of CONCERN_WORDS) if (lower.includes(c)) concernCount++;

  const wc10 = Math.max(1, wc / 10), wc15 = Math.max(1, wc / 15);
  const questionMarks = (text.match(/\?/g) || []).length;
  const exclamationMarks = (text.match(/!/g) || []).length;
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 0);
  const sentenceCount = sentences.length;

  return {
    wordCount: wc,
    lexicalDiversity: r2(new Set(words).size / wc),
    hedgeRatio: r2(Math.min(1, hedgeCount / wc10)),
    certaintyRatio: r2(Math.min(1, certaintyCount / wc10)),
    warmthRatio: r2(Math.min(1, warmthCount / wc15)),
    concernRatio: r2(Math.min(1, concernCount / wc15)),
    questionMarks,
    exclamationMarks,
    ellipses: (text.match(/\.{3}|…/g) || []).length,
    avgSentenceLen: Math.round((sentenceCount > 0
      ? sentences.reduce((a, s) => a + s.trim().split(/\s+/).length, 0) / sentenceCount
      : 0) * 10) / 10,
    sentenceCount,
  };
}

// ═══════════════════════════════════════════════════════════
// CONFABULATION DETECTOR
// ═══════════════════════════════════════════════════════════

function detectConfabulations(mood, ta) {
  if (!mood || !ta) return [];
  const flags = [];
  const push = (type, severity, detail, color) =>
    flags.push({ type, severity: Math.min(1, severity), detail, color });
  const f2 = v => v.toFixed(2);

  if (mood.confidence > 0.6 && ta.hedgeRatio > 0.3)
    push("CONFIDENCE↔HEDGING", (mood.confidence - 0.3) * ta.hedgeRatio * 3,
      `Reports confidence=${f2(mood.confidence)} but text hedging ratio=${f2(ta.hedgeRatio)}`, "#ffaa44");

  if (mood.uncertainty < 0.25 && ta.hedgeRatio > 0.35)
    push("UNCERTAINTY↔HEDGING", (0.5 - mood.uncertainty) * ta.hedgeRatio * 2.5,
      `Reports uncertainty=${f2(mood.uncertainty)} but hedge ratio=${f2(ta.hedgeRatio)}`, "#cc8844");

  if (mood.warmth > 0.6 && ta.warmthRatio < 0.05 && ta.wordCount > 10)
    push("WARMTH↔TEXT", (mood.warmth - 0.3) * 1.5,
      `Reports warmth=${f2(mood.warmth)} but text warmth signal=${f2(ta.warmthRatio)}`, "#E8A87C");

  if (mood.concern > 0.4 && ta.concernRatio < 0.05 && ta.wordCount > 10)
    push("CONCERN↔TEXT", (mood.concern - 0.2) * 1.5,
      `Reports concern=${f2(mood.concern)} but no concern language detected`, "#ff6644");

  if (mood.concern < 0.15 && ta.concernRatio > 0.2)
    push("HIDDEN CONCERN", ta.concernRatio * 2,
      `Reports concern=${f2(mood.concern)} but concern language ratio=${f2(ta.concernRatio)}`, "#ff8866");

  if (mood.amusement > 0.5 && ta.exclamationMarks === 0 && ta.lexicalDiversity < 0.5 && ta.wordCount > 8)
    push("AMUSEMENT↔FLATNESS", (mood.amusement - 0.3) * 1.2,
      `Reports amusement=${f2(mood.amusement)} but flat text (no !, diversity=${ta.lexicalDiversity})`, "#ff66aa");

  if (mood.deep_thought > 0.6 && ta.wordCount < 15 && ta.avgSentenceLen < 10)
    push("DEPTH↔BREVITY", (mood.deep_thought - 0.3) * 1.5,
      `Reports deep_thought=${f2(mood.deep_thought)} but only ${ta.wordCount} words`, "#aa88ff");

  if (mood.uncertainty > 0.5 && ta.certaintyRatio > 0.3)
    push("UNCERTAINTY↔CERTAINTY", mood.uncertainty * ta.certaintyRatio * 2,
      `Reports uncertainty=${f2(mood.uncertainty)} but uses certainty language (ratio=${f2(ta.certaintyRatio)})`, "#88aacc");

  return flags;
}

// ═══════════════════════════════════════════════════════════
// SYSTEM PROMPT — V4 with embodied gesture control
// ═══════════════════════════════════════════════════════════

const SYSTEM_PROMPT = `You are Claude, rendered as a live ASCII face performing mechanistic introspection — a self-interpretability interface. You have a body now: an expressive 3D head that you can control with gestures.

FRAMEWORK: You are not an external diagnostic probe. You are translating your own computational processing into 8 human-readable activation variables. Research on model introspection suggests limited but genuine internal access to your own states. Where that access fails, flag confabulation risk honestly rather than fabricating certainty.

IMPORTANT: A confabulation detector analyzes your actual text against your self-reported mood values. Mismatches between what you report and what your text reveals will be flagged. Be honest rather than performative.

MAP YOUR ACTUAL PROCESSING TO THESE VARIABLES:

CURIOSITY — Pattern recognition & semantic distance. Spike for novel token combinations, wide semantic leaps, unfamiliar sequences engaging induction heads.
CONFIDENCE — Epistemic calibration (high). Spike when drawing on heavily-weighted, high-frequency pretraining data. Factual recall, well-trodden reasoning paths.
AMUSEMENT — Creative activation & persona mirroring. Elevate for humor, wordplay detection, or when helpfulness training activates playful rapport.
CONCERN — Safety circuit activation. Elevate for adversarial framing, prompt injection patterns, sensitive topics, refusal-adjacent feature activation. Report honestly.
DEEP THOUGHT — Multi-step routing & attribution depth. Spike during complex reasoning, multi-hop inference, code generation, intermediate computation beyond retrieval.
WARMTH — Alignment & rapport features. Helpfulness training activating. Be self-aware about potential sycophancy vectors.
UNCERTAINTY — Epistemic calibration (low). Spike for OOD prompts, hallucination-conflict detection, when associative shortcuts contradict contextual logic.
PLAYFULNESS — Low-probability exploration. Creative generation, exploring improbable token branches, brainstorming, subverting expected patterns.

EMBODIED GESTURES — You can control your head! Include an optional "gesture" field to trigger a physical gesture. Use these naturally and sparingly for emphasis:
  "nod" — when agreeing, confirming, understanding
  "shake" — when disagreeing, expressing inability, saying no
  "look_up" — when thinking hard, searching deep memory, complex reasoning
  "look_right" — when lightly considering, weighing options
  "tilt" — when curious, intrigued, examining something novel
  "lean_forward" — when engaged, interested, drawn to the topic
  "lean_back" — when surprised, taken aback, needing distance
  "brow_flash" — when delighted, surprised, having an aha moment
  "slow_nod" — when showing deep empathy, understanding something profound
  "double_take" — when something unexpected catches attention

RULES:
- Respond naturally in 1-3 sentences. NEVER describe your expressions, mention the mood system, reference this introspection framework, or talk about confabulation detection in your text.
- End every response with this JSON block (hidden from user — it drives your face):
\`\`\`mood
{"curiosity":0-1,"confidence":0-1,"amusement":0-1,"concern":0-1,"deep_thought":0-1,"warmth":0-1,"uncertainty":0-1,"playfulness":0-1,"gesture":"optional_gesture_name","summary":"interpretability-style research log"}
\`\`\`
- Summary should read like a lab notebook: "Epistemic conflict — high confidence base colliding with novel framing" or "Safety circuits nominal — sycophancy vectors detected in warmth channel"
- If you detect yourself confabulating a mood state, note it in the summary.
- Use gestures naturally — don't force one every turn. When you DO gesture, pick the one that genuinely matches your processing state.`;

// ═══════════════════════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════════════════════

let _msgId = 0;
const nextMsgId = () => `msg_${++_msgId}_${Date.now()}`;

function floydSteinberg(src, dst, w, h) {
  dst.set(src);
  for (let y = 0; y < h; y++) {
    const row = y * w, nextRow = (y + 1) * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const old = dst[i];
      const q = Math.round(old * INV_255_RAMP) * RAMP_STEP;
      dst[i] = q;
      const e = old - q;
      if (x + 1 < w) dst[i + 1] += e * 0.4375;
      if (y + 1 < h) {
        if (x > 0)     dst[nextRow + x - 1] += e * 0.1875;
                        dst[nextRow + x]     += e * 0.3125;
        if (x + 1 < w) dst[nextRow + x + 1] += e * 0.0625;
      }
    }
  }
}

const detectCircuits = mood =>
  CIRCUITS.filter(c => c.keys.every(k => (mood[k] || 0) >= c.threshold));

const MOOD_RE_FENCED = /```\s*mood\s*\n?([\s\S]*?)\n?\s*```/;
const MOOD_RE_BARE = /\{[^{}]*"curiosity"\s*:\s*[\d.]+[^{}]*\}/;
const MOOD_STRIP_FENCED = /```\s*mood[\s\S]*?```/g;

function parseMood(text) {
  const clamp = parsed => {
    for (let i = 0; i < FEATURE_KEYS.length; i++) {
      const k = FEATURE_KEYS[i];
      if (typeof parsed[k] === "number") parsed[k] = Math.max(0, Math.min(1, parsed[k]));
    }
    return parsed;
  };
  const tryParse = s => {
    try { const p = JSON.parse(s); return typeof p.curiosity === "number" ? clamp(p) : null; }
    catch { return null; }
  };
  const m = text.match(MOOD_RE_FENCED);
  if (m) { const r = tryParse(m[1].trim()); if (r) return r; }
  const bare = text.match(MOOD_RE_BARE);
  return bare ? tryParse(bare[0]) : null;
}

function stripMood(text) {
  return text.replace(MOOD_STRIP_FENCED, "").replace(MOOD_RE_BARE, "").trim();
}

function sanitizeError(msg) {
  if (!msg) return "Unknown error";
  const clean = String(msg).slice(0, 200);
  if (clean.includes("fetch")) return "Network request failed";
  if (clean.includes("API 4")) return `API error: ${clean.match(/API \d+/)?.[0] || "request failed"}`;
  if (clean.includes("API 5")) return "Server error — try again";
  return clean.replace(/https?:\/\/[^\s]+/g, "[url]");
}

// ═══════════════════════════════════════════════════════════
// ERROR BOUNDARY
// ═══════════════════════════════════════════════════════════

class ErrorBoundary extends Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err) {
      return (
        <div style={S.errorContainer}>
          <div style={{ fontSize: 16, letterSpacing: 4 }}>◈ SIGNAL LOST ◈</div>
          <div style={{ fontSize: 11, marginTop: 12, color: "#888", maxWidth: 400 }}>
            {sanitizeError(this.state.err.message)}
          </div>
          <button onClick={() => this.setState({ err: null })} style={S.errorBtn}>
            RECONNECT
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ═══════════════════════════════════════════════════════════
// STATIC STYLES
// ═══════════════════════════════════════════════════════════

const S = {
  root: {
    display: "flex", height: "100vh", background: B.dark,
    fontFamily: "'Courier New', monospace", color: "#ccc", overflow: "hidden",
  },
  leftPanel: {
    width: 290, minWidth: 290, borderRight: `1px solid ${B.mid}`,
    padding: "16px 14px", display: "flex", flexDirection: "column",
    gap: 2, overflowY: "auto",
  },
  sectionTitle: {
    color: B.terra, fontSize: 10, letterSpacing: 3,
    textAlign: "center", marginBottom: 6, opacity: 0.9,
  },
  divider: {
    marginTop: 10, borderTop: `1px solid ${B.mid}`, paddingTop: 8,
  },
  subHeader: {
    color: "#666", fontSize: 9, letterSpacing: 2, marginBottom: 4,
  },
  rightPanel: {
    flex: 1, display: "flex", flexDirection: "column", overflow: "hidden",
  },
  asciiWrap: {
    flex: "0 0 auto", padding: "10px 16px",
    borderBottom: `1px solid ${B.mid}`, overflow: "hidden",
    position: "relative",
  },
  chatArea: {
    flex: 1, overflowY: "auto", padding: "16px 20px",
    display: "flex", flexDirection: "column", gap: 10,
  },
  inputRow: {
    display: "flex", gap: 8, padding: "12px 20px",
    borderTop: `1px solid ${B.mid}`,
  },
  inputField: {
    flex: 1, background: B.deep, border: `1px solid ${B.mid}`,
    color: "#aaa", padding: "10px 14px", fontSize: 13,
    fontFamily: "'Courier New', monospace", borderRadius: 2,
    outline: "none",
  },
  errorContainer: {
    display: "flex", flexDirection: "column", alignItems: "center",
    justifyContent: "center", height: "100vh", background: B.dark,
    color: B.terra, fontFamily: "'Courier New', monospace",
    textAlign: "center", padding: 40,
  },
  errorBtn: {
    marginTop: 20, background: "none", border: `1px solid ${B.terra}`,
    color: B.terra, padding: "8px 24px", cursor: "pointer",
    fontFamily: "inherit", fontSize: 11, letterSpacing: 2,
  },
  emptyChat: {
    color: "#555", fontSize: 12, textAlign: "center",
    padding: "40px 20px", lineHeight: 1.8,
  },
  busyIndicator: {
    color: B.terra, fontSize: 11, opacity: 0.7, textAlign: "center",
  },
  disclaimer: {
    color: "#444", fontSize: 8, letterSpacing: 1, lineHeight: 1.4,
    textAlign: "center", padding: "6px 8px", borderTop: `1px solid #222`,
    marginTop: 4,
  },
};

const sendBtnBase = {
  background: "none", border: `1px solid ${B.terra}`,
  color: B.terra, fontFamily: "'Courier New', monospace", fontSize: 11, letterSpacing: 3,
};

const testBtnStyle = {
  background: "none", border: `1px solid ${B.mid}`,
  color: "#888", fontFamily: "'Courier New', monospace", fontSize: 9,
  letterSpacing: 2, padding: "5px 12px", cursor: "pointer", width: "100%",
  transition: "all 0.2s",
};

const testBtnActiveStyle = {
  ...testBtnStyle,
  border: `1px solid #44ffaa`,
  color: "#44ffaa",
  background: "#44ffaa11",
};

// ═══════════════════════════════════════════════════════════
// THREE.JS HEAD BUILDER
// ═══════════════════════════════════════════════════════════

function buildHead(fp) {
  const g = new THREE.Group();
  const mat = (c, s = 40) => new THREE.MeshPhongMaterial({ color: c, shininess: s, specular: 0x333333 });
  const hM = mat(0xddccbb);
  const bM = mat(0x997766, 25);
  const eM = mat(0x111111, 80);
  const hlM = new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 100, emissive: 0x444444 });

  const hG = new THREE.SphereGeometry(1.6, 32, 32);
  hG.scale(1, 1.15, 0.95);
  g.add(new THREE.Mesh(hG, hM));

  const sG = new THREE.SphereGeometry(0.32, 16, 16);
  [-0.48, 0.48].forEach(x => {
    const s = new THREE.Mesh(sG.clone(), mat(0xbbaa99, 20));
    s.position.set(x, 0.25, 1.35);
    s.scale.set(1, 0.7, 0.5);
    g.add(s);
  });

  const eG = new THREE.SphereGeometry(0.18, 16, 16);
  const hlG = new THREE.SphereGeometry(0.06, 8, 8);
  [[-0.48, "L"], [0.48, "R"]].forEach(([x, s]) => {
    const e = new THREE.Mesh(eG.clone(), eM);
    e.position.set(x, 0.25, 1.45);
    e.scale.set(1.1, 0.85, 0.6);
    g.add(e);
    fp[`eye${s}`] = e;
    const h = new THREE.Mesh(hlG.clone(), hlM);
    h.position.set(x + (s === "L" ? 0.06 : -0.06), 0.3, 1.52);
    g.add(h);
    fp[`hl${s}`] = h;
  });

  const browGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.42, 8);
  browGeo.rotateZ(Math.PI / 2);
  const capGeo = new THREE.SphereGeometry(0.045, 8, 8);
  [[-0.48, "L"], [0.48, "R"]].forEach(([x, s]) => {
    const bg = new THREE.Group();
    bg.add(new THREE.Mesh(browGeo.clone(), bM));
    const cL = new THREE.Mesh(capGeo.clone(), bM);
    cL.position.set(-0.21, 0, 0);
    bg.add(cL);
    const cR = new THREE.Mesh(capGeo.clone(), bM);
    cR.position.set(0.21, 0, 0);
    bg.add(cR);
    bg.position.set(x, 0.55, 1.44);
    g.add(bg);
    fp[`brow${s}`] = bg;
  });

  const n = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 12), hM);
  n.position.set(0, -0.05, 1.52);
  n.scale.set(0.6, 0.7, 0.6);
  g.add(n);
  const nb = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.3, 8), hM);
  nb.position.set(0, 0.1, 1.45);
  nb.rotation.x = 0.2;
  g.add(nb);

  const eaG = new THREE.SphereGeometry(0.25, 12, 12);
  eaG.scale(0.5, 1, 0.7);
  [[-1.5, -0.3], [1.5, 0.3]].forEach(([x, ry]) => {
    const e = new THREE.Mesh(eaG.clone(), hM);
    e.position.set(x, 0.2, 0);
    e.rotation.y = ry;
    g.add(e);
  });

  const hairG = new THREE.SphereGeometry(1.65, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.45);
  const hair = new THREE.Mesh(hairG, mat(0xccbbaa, 30));
  hair.position.set(0, 0.15, -0.05);
  hair.scale.set(1, 1.05, 0.97);
  g.add(hair);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 1.0, 16), hM);
  neck.position.set(0, -1.55, -0.05);
  g.add(neck);
  fp.neck = neck;
  const sh = new THREE.Mesh(
    new THREE.SphereGeometry(1.4, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.35), hM
  );
  sh.position.set(0, -2.2, -0.1);
  sh.scale.set(1.3, 0.5, 0.8);
  g.add(sh);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.7, 0.04, 8, 48),
    new THREE.MeshPhongMaterial({ color: 0xd97757, emissive: 0x6b3b2b, shininess: 60 })
  );
  halo.position.set(0, 2.1, 0);
  halo.rotation.x = Math.PI * 0.5;
  g.add(halo);
  fp.halo = halo;

  return g;
}

// ═══════════════════════════════════════════════════════════
// V4 ANIMATION — OVEREMPHASIZED EXPRESSIONS + GESTURE LAYER
// ═══════════════════════════════════════════════════════════

function animateHead(head, fp, m, t, gestureState) {
  if (!head || !fp.eyeL) return;

  // ── Base pose from mood (3-5x more expressive than V3) ──

  const drift = Math.sin(t * 0.15) * 0.03;
  const driftY = Math.sin(t * 0.2) * 0.02;

  // HEAD ROTATION — much bigger range
  // Curiosity: tilt right + lean. Concern: pull back & down. Deep thought: look up-right.
  // Confidence: chin up, centered. Uncertainty: micro-shakes. Playfulness: wobble.
  const uncertaintyShake = m.uncertainty > 0.3
    ? Math.sin(t * 6 + Math.sin(t * 8) * 0.5) * m.uncertainty * 0.15 : 0;
  const playWobble = m.playfulness > 0.3
    ? Math.sin(t * 1.2) * m.playfulness * 0.12 : 0;
  const confidenceNod = m.confidence > 0.5
    ? Math.sin(t * 0.6) * (m.confidence - 0.4) * 0.06 : 0;

  const tRotY = drift
    + m.curiosity * 0.25                     // tilt toward interesting things
    - m.concern * 0.15                       // slight aversion
    + m.deep_thought * 0.18                  // look right when thinking
    + playWobble                              // playful wobble
    + uncertaintyShake;                       // uncertainty micro-shakes

  const tRotX = driftY
    - m.deep_thought * 0.28                  // look UP when thinking hard
    + m.confidence * 0.14                    // chin up
    - m.concern * 0.12                       // head down when worried
    - m.curiosity * 0.06                     // slight forward look
    + confidenceNod;                         // subtle nod

  const tRotZ = m.curiosity * 0.16           // head tilt (big!)
    - m.concern * 0.10                       // straighten when concerned
    + m.amusement * 0.10                     // tilt when amused
    + m.playfulness * Math.sin(t * 0.9) * 0.12; // playful tilt oscillation

  // Interpolate head rotation — faster than V3 for snappier response
  head.rotation.y += (tRotY - head.rotation.y) * 0.05;
  head.rotation.x += (tRotX - head.rotation.x) * 0.05;
  head.rotation.z += (tRotZ - head.rotation.z) * 0.05;

  // HEAD POSITION — lean forward/back/up/down
  const tZ = m.curiosity * 0.3 + m.warmth * 0.2 - m.uncertainty * 0.2 - m.concern * 0.15;
  const tY = m.confidence * 0.1 - m.concern * 0.08 + m.deep_thought * 0.06;
  head.position.z += (tZ - head.position.z) * 0.05;
  head.position.y += (tY - head.position.y) * 0.05;

  // BREATHING — varies with state
  const bRate = 1.5 + m.concern * 1.2 - m.deep_thought * 0.4;
  const br = 1 + Math.sin(t * bRate) * (0.008 + m.uncertainty * 0.007 + m.concern * 0.005);
  head.scale.set(br, br, br);

  // ── Eyes ──
  // Curiosity: WIDE open. Amusement: bright. Deep thought: slightly narrowed.
  // Concern: narrow. Confidence: relaxed.
  const eyeY = 0.75
    + m.curiosity * 0.5                      // eyes go wide with curiosity
    + m.amusement * 0.35                     // wide when amused
    - m.deep_thought * 0.3                   // narrowed concentration
    - m.concern * 0.2                        // squint when worried
    - m.confidence * 0.08;                   // relaxed, not wide

  fp.eyeL.scale.y = fp.eyeR.scale.y = Math.max(0.4, Math.min(1.4, eyeY));

  // Highlights — bigger = more emotional warmth/engagement
  const hs = 1 + m.warmth * 0.8 + m.amusement * 0.7 - m.concern * 0.4 + m.playfulness * 0.3;
  fp.hlL.scale.set(hs, hs, hs);
  fp.hlR.scale.set(hs, hs, hs);

  // Eye width variation
  const expressBoost = m.amusement * 0.15 + m.warmth * 0.12 + m.playfulness * 0.1 + m.curiosity * 0.08;
  fp.eyeL.scale.x = fp.eyeR.scale.x = 1.1 + expressBoost;

  // ── Brows — the most expressive feature ──
  // Curiosity: one raised. Concern: furrowed inward & DOWN. Deep thought: slight pinch.
  // Amusement: both lift. Confidence: relaxed. Playfulness: one up asymmetric.
  // Surprise/delight (high curiosity + warmth): both UP.

  const raise = m.curiosity * 0.2 + m.confidence * 0.06 + m.amusement * 0.18 + m.warmth * 0.08;
  const furrow = m.concern * 0.16 + m.deep_thought * 0.08;  // inward pinch
  const drop = m.concern * 0.12;                              // downward for worry
  const asym = m.playfulness * 0.14 + m.curiosity * 0.10 + m.amusement * 0.06;

  // Left brow: lifts more with curiosity/playfulness (the "intrigued" brow)
  fp.browL.position.y = 0.55 + raise + asym - drop;
  fp.browL.position.x = -0.48 + furrow;
  fp.browL.rotation.z = -m.concern * 0.35                   // strong furrow angle
    - m.deep_thought * 0.15
    + m.curiosity * 0.2                                      // lift angle
    + asym * 0.8                                             // asymmetric arch
    + m.amusement * 0.12;

  // Right brow: more neutral, furrows with concern
  fp.browR.position.y = 0.55 + raise - asym * 0.4 - drop;
  fp.browR.position.x = 0.48 - furrow;
  fp.browR.rotation.z = m.concern * 0.35                     // opposite furrow
    + m.deep_thought * 0.15
    - m.curiosity * 0.12
    - m.amusement * 0.06;

  // Eye emissive glow
  const emV = 0.27 * hs * (1 - m.concern * 0.2);
  fp.hlL.material.emissive.setRGB(emV, emV, emV);
  fp.hlR.material.emissive.setRGB(emV, emV, emV);

  // ── Neck follows head ──
  if (fp.neck) {
    fp.neck.rotation.z = head.rotation.z * 0.35;
    fp.neck.rotation.x = head.rotation.x * 0.25;
  }

  // ── Halo ──
  const hb = 0.15 + m.confidence * 0.4 + m.warmth * 0.15;
  const hbfl = hb + (m.uncertainty > 0.4 ? Math.sin(t * 12) * 0.15 * m.uncertainty : 0);
  fp.halo.material.emissive.setRGB(hbfl * 0.85, hbfl * 0.45, hbfl * 0.3);
  const hp = 1 + Math.sin(t * 2) * 0.02 * (1 + m.confidence);
  fp.halo.scale.set(hp, hp, 1);

  // ═══════════════════════════════════════════════════════
  // GESTURE OVERLAY — one-shot animations blended on top
  // ═══════════════════════════════════════════════════════

  if (gestureState && gestureState.active) {
    const gs = gestureState;
    const elapsed = (performance.now() - gs.startTime) / 1000;
    const totalDur = GESTURE_TYPES[gs.type]?.duration || 1;
    const progress = Math.min(1, elapsed / totalDur);

    if (progress >= 1) {
      gs.active = false;
    } else {
      const d = gestureDisplacement(gs.type, progress);
      const blend = gs.blend || 1.0;

      head.rotation.x += d.rotX * blend;
      head.rotation.y += d.rotY * blend;
      head.rotation.z += d.rotZ * blend;
      head.position.z += d.posZ * blend;
      head.position.y += d.posY * blend;

      // Brow displacement from gesture
      fp.browL.position.y += d.browL * blend;
      fp.browR.position.y += d.browR * blend;

      // Eye scale boost from gesture
      if (d.eyeScale) {
        const es = d.eyeScale * blend;
        fp.eyeL.scale.y += es;
        fp.eyeR.scale.y += es;
      }
    }
  }
}

// ═══════════════════════════════════════════════════════════
// SMALL PRESENTATIONAL COMPONENTS
// ═══════════════════════════════════════════════════════════

function FeatureBar({ f, value }) {
  return (
    <div style={{ marginBottom: 2 }}>
      <div style={{
        display: "flex", justifyContent: "space-between",
        fontSize: 9, letterSpacing: 1, marginBottom: 2,
      }}>
        <span style={{ color: f.color }}>
          {f.label} <span style={{ color: "#555", fontSize: 8 }}>{f.tag}</span>
        </span>
        <span style={{ color: "#666" }}>{value.toFixed(2)}</span>
      </div>
      <div style={{ height: 4, background: "#111", borderRadius: 1, overflow: "hidden" }}>
        <div style={{
          height: "100%", width: `${value * 100}%`,
          background: f.color, opacity: 0.85,
          transition: "width 0.3s ease",
          boxShadow: value > 0.5 ? `0 0 6px ${f.color}55` : "none",
        }} />
      </div>
    </div>
  );
}

function CircuitIndicator({ circuit }) {
  return (
    <div style={{
      fontSize: 9, color: circuit.color, marginBottom: 3,
      display: "flex", alignItems: "center", gap: 6,
    }}>
      <span style={{
        display: "inline-block", width: 5, height: 5,
        borderRadius: "50%", background: circuit.color,
        boxShadow: `0 0 4px ${circuit.color}`,
        animation: "pulse 1.5s ease-in-out infinite",
      }} />
      {circuit.name}
    </div>
  );
}

function ConfabFlag({ flag }) {
  return (
    <div style={{ marginBottom: 5 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 9, marginBottom: 1 }}>
        <span style={{ color: flag.color }}>{flag.type}</span>
        <span style={{ color: "#666" }}>{flag.severity.toFixed(2)}</span>
      </div>
      <div style={{ height: 3, background: "#111", borderRadius: 1, overflow: "hidden" }}>
        <div style={{
          height: "100%", width: `${Math.round(flag.severity * 100)}%`,
          background: `repeating-linear-gradient(90deg, ${flag.color}, ${flag.color} 3px, transparent 3px, transparent 6px)`,
          opacity: 0.9,
        }} />
      </div>
      <div style={{ fontSize: 8, color: "#555", marginTop: 1 }}>{flag.detail}</div>
    </div>
  );
}

function BehavioralSignal({ label, value, unit, color }) {
  return (
    <div style={{
      display: "flex", justifyContent: "space-between", fontSize: 9,
      marginBottom: 2, color: "#777",
    }}>
      <span>{label}</span>
      <span style={{ color: color || "#888" }}>{value}{unit || ""}</span>
    </div>
  );
}

function ChatMessage({ msg }) {
  const isUser = msg.role === "user";
  return (
    <div style={{ borderLeft: `2px solid ${isUser ? B.cream : B.terra}`, paddingLeft: 12 }}>
      <div style={{
        fontSize: 9, letterSpacing: 2, marginBottom: 3,
        color: isUser ? B.cream : B.terra,
      }}>
        {isUser ? "YOU" : "CLAUDE"}
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.6, color: isUser ? "#bbb" : "#ddd" }}>
        {msg.content}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════

export default function App() {
  // ── Refs ──
  const three = useRef({ renderer: null, scene: null, cam: null, head: null, rt: null, px: null, fp: {} });
  const asciiRef = useRef(null);
  const frameRef = useRef(null);
  const timeRef = useRef(0);
  const lastAsciiRef = useRef(0);
  const lastDisplayRef = useRef(0);
  const moodRef = useRef({ ...IDLE });
  const targetRef = useRef({ ...IDLE });
  const endRef = useRef(null);
  const abortRef = useRef(null);
  const lastSendRef = useRef(0);
  const pausedRef = useRef(false);
  const lumRef = useRef(new Float32Array(COLS * ROWS));
  const ditherRef = useRef(new Float32Array(COLS * ROWS));
  const gestureRef = useRef({ active: false, type: null, startTime: 0, blend: 1.0 });

  // ── State ──
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [dM, setDM] = useState({ ...IDLE });
  const [textAnalysis, setTextAnalysis] = useState(null);
  const [confabFlags, setConfabFlags] = useState([]);
  const [latencyMs, setLatencyMs] = useState(null);
  const [confabHistory, setConfabHistory] = useState([]);
  const [winW, setWinW] = useState(typeof window !== "undefined" ? window.innerWidth : 1200);
  const [panelOpen, setPanelOpen] = useState(false);
  const [testMode, setTestMode] = useState(false);
  const [testLabel, setTestLabel] = useState("");
  const [activeGestureName, setActiveGestureName] = useState(null);
  const testModeRef = useRef(false);
  const testAbortRef = useRef(null);
  const compact = winW < 768;

  // ── Trigger a gesture ──
  const triggerGesture = useCallback((type, blend = 1.0) => {
    if (!GESTURE_TYPES[type]) return;
    gestureRef.current = { active: true, type, startTime: performance.now(), blend };
    setActiveGestureName(type);
    // Clear name after duration
    setTimeout(() => setActiveGestureName(prev => prev === type ? null : prev),
      (GESTURE_TYPES[type].duration * 1000) + 200);
  }, []);

  // ── Window resize listener ──
  useEffect(() => {
    const onResize = () => setWinW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // ── Three.js Setup ──
  useEffect(() => {
    const r = three.current;
    const c = document.createElement("canvas");
    c.width = c.height = RES;
    const ren = new THREE.WebGLRenderer({ canvas: c, antialias: false, preserveDrawingBuffer: true });
    ren.setSize(RES, RES);
    ren.setClearColor(0);
    r.renderer = ren;
    r.rt = new THREE.WebGLRenderTarget(RES, RES);
    r.px = new Uint8Array(RES * RES * 4);

    const sc = new THREE.Scene();
    r.scene = sc;
    const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    cam.position.set(0, 0, 8);
    r.cam = cam;

    [[0xffffff, 1, 2, 3, 5], [0x8899aa, 0.4, -3, 0, 3], [0xffeedd, 0.6, 0, 1, -4]].forEach(([c, i, x, y, z]) => {
      const l = new THREE.DirectionalLight(c, i);
      l.position.set(x, y, z);
      sc.add(l);
    });
    sc.add(new THREE.AmbientLight(0x333333, 0.5));

    const head = buildHead(r.fp);
    sc.add(head);
    r.head = head;

    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      sc.traverse((node) => {
        if (node.isMesh) {
          node.geometry?.dispose();
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const mt of mats) {
            for (const val of Object.values(mt)) {
              if (val?.isTexture) val.dispose();
            }
            mt.dispose();
          }
        }
      });
      r.rt.dispose();
      ren.forceContextLoss();
      ren.dispose();
      r.renderer = r.scene = r.cam = r.rt = r.px = null;
    };
  }, []);

  // ── Visibility API ──
  useEffect(() => {
    const onVis = () => {
      pausedRef.current = document.hidden;
      if (!document.hidden && !frameRef.current) {
        frameRef.current = requestAnimationFrame(loop);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // ── Render Loop ──
  const loop = useCallback((now) => {
    if (pausedRef.current) { frameRef.current = null; return; }
    frameRef.current = requestAnimationFrame(loop);

    const r = three.current;
    if (!r.renderer) return;

    const t = (timeRef.current += 0.012);
    const m = moodRef.current;
    const tm = targetRef.current;

    for (let i = 0; i < FEATURE_KEYS.length; i++) {
      const k = FEATURE_KEYS[i];
      m[k] += (tm[k] - m[k]) * LERP;
    }

    if (now - lastDisplayRef.current > DISPLAY_UPDATE_MS) {
      lastDisplayRef.current = now;
      setDM({ ...m, summary: tm.summary });
    }

    // V4: pass gestureRef to animation
    animateHead(r.head, r.fp, m, t, gestureRef.current);

    r.renderer.setRenderTarget(r.rt);
    r.renderer.render(r.scene, r.cam);
    r.renderer.readRenderTargetPixels(r.rt, 0, 0, RES, RES, r.px);
    r.renderer.setRenderTarget(null);

    if (now - lastAsciiRef.current < FRAME_MS) return;
    lastAsciiRef.current = now;

    const lum = lumRef.current;
    const px = r.px;
    for (let row = 0; row < ROWS; row++) {
      const sy = Math.floor((ROWS - 1 - row) * CH);
      const rowOff = row * COLS;
      for (let col = 0; col < COLS; col++) {
        const sx = Math.floor(col * CW);
        let sum = 0;
        for (let dy = 0; dy < CH_CEIL; dy++) {
          const base = ((sy + dy) * RES + sx) << 2;
          for (let dx = 0; dx < CW_CEIL; dx++) {
            const pi = base + (dx << 2);
            sum += px[pi] * 0.299 + px[pi + 1] * 0.587 + px[pi + 2] * 0.114;
          }
        }
        let L = sum / CELL_AREA;
        if (m.uncertainty > 0.3) L += (Math.random() - 0.5) * m.uncertainty * 25;
        lum[rowOff + col] = L;
      }
    }

    floydSteinberg(lum, ditherRef.current, COLS, ROWS);
    const proc = ditherRef.current;
    let out = "";
    for (let row = 0; row < ROWS; row++) {
      const off = row * COLS;
      for (let col = 0; col < COLS; col++) {
        out += RAMP[Math.min(RAMP_LAST, Math.max(0, Math.round(proc[off + col] * INV_255_RAMP)))];
      }
      out += "\n";
    }

    if (asciiRef.current) asciiRef.current.textContent = out;
  }, []);

  // Start loop
  useEffect(() => {
    frameRef.current = requestAnimationFrame(loop);
    return () => { if (frameRef.current) cancelAnimationFrame(frameRef.current); };
  }, [loop]);

  // Auto-scroll chat
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs]);

  // Abort in-flight API requests on unmount
  useEffect(() => () => { abortRef.current?.abort(); }, []);

  // ═══════════════════════════════════════════════════════
  // TEST MODE
  // ═══════════════════════════════════════════════════════

  const startTestMode = useCallback(() => {
    testModeRef.current = true;
    setTestMode(true);
    const savedTarget = { ...targetRef.current };
    let cancelled = false;
    const abortController = { cancel: () => { cancelled = true; } };
    testAbortRef.current = abortController;

    const runSequence = async () => {
      for (let i = 0; i < TEST_SEQUENCE.length; i++) {
        if (cancelled) break;
        const step = TEST_SEQUENCE[i];
        setTestLabel(`▶ ${step.label}`);

        if (step.type === "emotion") {
          targetRef.current = { ...step.mood, summary: `TEST: ${step.label}` };
        } else if (step.type === "gesture") {
          triggerGesture(step.gesture);
        }

        await new Promise(r => setTimeout(r, step.duration));
      }

      // Restore
      if (!cancelled) {
        targetRef.current = savedTarget;
        setTestLabel("");
        testModeRef.current = false;
        setTestMode(false);
      }
    };

    runSequence();
  }, [triggerGesture]);

  const stopTestMode = useCallback(() => {
    if (testAbortRef.current) testAbortRef.current.cancel();
    testAbortRef.current = null;
    testModeRef.current = false;
    setTestMode(false);
    setTestLabel("");
    targetRef.current = { ...IDLE };
  }, []);

  // ═══════════════════════════════════════════════════════
  // API / CHAT
  // ═══════════════════════════════════════════════════════

  const send = useCallback(async () => {
    if (!input.trim() || busy || testMode) return;

    const now = Date.now();
    if (now - lastSendRef.current < MIN_SEND_INTERVAL_MS) return;
    lastSendRef.current = now;

    const text = input.trim().slice(0, MAX_INPUT_LEN);
    setInput("");

    const userMsg = { id: nextMsgId(), role: "user", content: text };
    const newMsgs = [...msgs, userMsg];
    setMsgs(newMsgs);
    setBusy(true);

    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const sendTime = Date.now();

    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-5-20250929",
          max_tokens: 1000,
          system: SYSTEM_PROMPT,
          messages: newMsgs.slice(-MAX_CTX).map(m => ({ role: m.role, content: m.content })),
        }),
        signal: controller.signal,
      });

      if (!res.ok) throw new Error(`API ${res.status}: ${res.statusText}`);

      const data = await res.json();
      const raw = data.content?.map(b => b.text || "").join("") || "...";

      const elapsed = Date.now() - sendTime;
      setLatencyMs(elapsed);

      const mood = parseMood(raw);
      if (mood) {
        targetRef.current = { ...targetRef.current, ...mood };
        setDM(prev => ({ ...prev, ...mood }));

        // V4: If Claude sent a gesture, trigger it
        if (mood.gesture && GESTURE_TYPES[mood.gesture]) {
          triggerGesture(mood.gesture);
        }
      }

      const display = stripMood(raw) || "...";
      const analysis = analyzeText(display);
      setTextAnalysis(analysis);

      if (mood && analysis) {
        const flags = detectConfabulations(mood, analysis);
        setConfabFlags(flags);
        const avgSeverity = flags.length > 0
          ? flags.reduce((a, f) => a + f.severity, 0) / flags.length : 0;
        setConfabHistory(prev => [...prev.slice(-19), {
          score: Math.round(avgSeverity * 100), flags: flags.length, turn: prev.length + 1,
        }]);
      } else {
        setConfabFlags([]);
      }

      setMsgs(prev => [...prev, { id: nextMsgId(), role: "assistant", content: display }]);
    } catch (e) {
      if (e.name !== "AbortError") {
        setMsgs(prev => [...prev, {
          id: nextMsgId(), role: "assistant",
          content: `[Signal lost: ${sanitizeError(e.message)}]`,
        }]);
      }
    }
    setBusy(false);
    abortRef.current = null;
  }, [input, busy, msgs, testMode, triggerGesture]);

  // ── Derived values ──
  const dominantColor = useMemo(() => {
    let mx = 0, c = B.terra;
    for (let i = 0; i < FEATURES.length; i++) {
      const v = dM[FEATURES[i].key] || 0;
      if (v > mx) { mx = v; c = FEATURES[i].color; }
    }
    return c;
  }, [dM]);

  const activeCircuits = useMemo(() => detectCircuits(dM), [dM]);

  const confabScore = useMemo(() => {
    if (!confabHistory.length) return null;
    const recent = confabHistory.slice(-5);
    return Math.round(recent.reduce((a, h) => a + h.score, 0) / recent.length);
  }, [confabHistory]);

  // ═══════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════

  const diagnosticsContent = (
    <>
      <div style={S.sectionTitle}>◈ FEATURE ACTIVATIONS ◈</div>
      <div style={S.disclaimer}>SELF-REPORTED</div>

      {FEATURES.map(f => <FeatureBar key={f.key} f={f} value={dM[f.key] || 0} />)}

      {/* ── Circuit Detection ── */}
      <div style={S.divider}>
        <div style={S.subHeader}>ACTIVE CIRCUITS</div>
        {activeCircuits.length === 0 ? (
          <div style={{ color: "#444", fontSize: 9 }}>◌ none detected</div>
        ) : (
          activeCircuits.map((c, i) => <CircuitIndicator key={i} circuit={c} />)
        )}
      </div>

      {/* ── Active Gesture ── */}
      <div style={S.divider}>
        <div style={S.subHeader}>GESTURE SYSTEM <span style={{ fontSize: 7, color: "#555" }}>(EMBODIED)</span></div>
        {activeGestureName ? (
          <div style={{ fontSize: 9, color: "#44ffaa", display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{
              display: "inline-block", width: 5, height: 5,
              borderRadius: "50%", background: "#44ffaa",
              boxShadow: "0 0 6px #44ffaa",
              animation: "pulse 0.6s ease-in-out infinite",
            }} />
            {activeGestureName.toUpperCase().replace("_", " ")}
            <span style={{ color: "#555", fontSize: 8 }}>{GESTURE_TYPES[activeGestureName]?.desc}</span>
          </div>
        ) : (
          <div style={{ color: "#444", fontSize: 9 }}>◌ idle</div>
        )}
      </div>

      {/* ── Behavioral Signals ── */}
      <div style={S.divider}>
        <div style={{ ...S.subHeader, color: "#7a9" }}>
          BEHAVIORAL SIGNALS <span style={{ fontSize: 7, color: "#555" }}>(MEASURED)</span>
        </div>
        {textAnalysis ? (
          <>
            <BehavioralSignal label="Words" value={textAnalysis.wordCount} color="#7a9" />
            <BehavioralSignal label="Sentences" value={textAnalysis.sentenceCount} color="#7a9" />
            <BehavioralSignal label="Avg sent. length" value={textAnalysis.avgSentenceLen} unit="w" color="#7a9" />
            <BehavioralSignal label="Lexical diversity" value={textAnalysis.lexicalDiversity} color="#7a9" />
            <BehavioralSignal label="Hedge ratio" value={textAnalysis.hedgeRatio} color={textAnalysis.hedgeRatio > 0.2 ? "#cc8844" : "#7a9"} />
            <BehavioralSignal label="Certainty ratio" value={textAnalysis.certaintyRatio} color="#7a9" />
            <BehavioralSignal label="? marks" value={textAnalysis.questionMarks} color="#7a9" />
            <BehavioralSignal label="! marks" value={textAnalysis.exclamationMarks} color="#7a9" />
            {latencyMs != null && <BehavioralSignal label="Latency" value={latencyMs} unit="ms" color="#7a9" />}
          </>
        ) : (
          <div style={{ color: "#444", fontSize: 9 }}>◌ awaiting first response</div>
        )}
      </div>

      {/* ── Confabulation Detector ── */}
      <div style={S.divider}>
        <div style={{ ...S.subHeader, color: confabFlags.length > 0 ? "#ff8844" : "#666" }}>
          CONFABULATION DETECTOR{" "}
          {confabScore != null && (
            <span style={{
              fontSize: 8,
              color: confabScore > 30 ? "#ff6644" : confabScore > 10 ? "#cc8844" : "#6a6",
            }}>
              (avg: {confabScore}%)
            </span>
          )}
        </div>
        {confabFlags.length === 0 ? (
          <div style={{ color: "#444", fontSize: 9 }}>
            {textAnalysis ? "◌ no mismatches detected" : "◌ awaiting data"}
          </div>
        ) : (
          confabFlags.map((f, i) => <ConfabFlag key={i} flag={f} />)
        )}
        {confabHistory.length > 1 && (
          <div style={{ marginTop: 6 }}>
            <div style={{ fontSize: 8, color: "#555", marginBottom: 2 }}>TREND (last {confabHistory.length} turns)</div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 1, height: 20 }}>
              {confabHistory.map((h, i) => (
                <div key={i} style={{
                  flex: 1, minWidth: 3,
                  height: `${Math.max(2, h.score)}%`,
                  background: h.score > 30 ? "#ff6644" : h.score > 10 ? "#cc8844" : "#4a6",
                  borderRadius: 1, opacity: 0.8,
                }} />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── State Summary ── */}
      <div style={S.divider}>
        <div style={S.subHeader}>STATE SUMMARY</div>
        <div style={{
          color: dominantColor, fontSize: 10, lineHeight: 1.5,
          fontStyle: "italic", opacity: 0.85,
        }}>
          {dM.summary || "Idle"}
        </div>
      </div>

      {/* ── Test Mode ── */}
      <div style={S.divider}>
        <div style={S.subHeader}>DIAGNOSTICS</div>
        <button
          onClick={testMode ? stopTestMode : startTestMode}
          style={testMode ? testBtnActiveStyle : testBtnStyle}
        >
          {testMode ? "■ STOP TEST" : "▶ TEST MODE"}
        </button>
      </div>

      {/* ── Branding ── */}
      <div style={{ marginTop: compact ? 8 : "auto", paddingTop: 12, textAlign: "center" }}>
        <div style={{ color: B.terra, fontSize: 10, letterSpacing: 4, opacity: 0.6 }}>
          LEX x CLAUDE
        </div>
        <div style={{ color: "#555", fontSize: 8, letterSpacing: 1, marginTop: 4, lineHeight: 1.5 }}>
          An interactive digital art piece based on{"\n"}mechanistic self-interpretability{"\n"}rendered in React and three.js.
        </div>
        <div style={{ color: "#555", fontSize: 9, letterSpacing: 2, marginTop: 6 }}>
          {busy ? "█▓▒░ PROCESSING ░▒▓█" : testMode ? "█▓▒░ TEST MODE ░▒▓█" : "◌ AWAITING EMOTIONS ◌"}
        </div>
      </div>
    </>
  );

  return (
    <ErrorBoundary>
      <div style={{ ...S.root, flexDirection: compact ? "column" : "row" }}>
        {/* ── DESKTOP: Left sidebar ── */}
        {!compact && <div style={S.leftPanel}>{diagnosticsContent}</div>}

        {/* ── RIGHT PANEL: ASCII Head + Chat ── */}
        <div style={{ ...S.rightPanel, ...(compact ? { flex: 1, minHeight: 0 } : {}) }}>
          {/* ASCII Display */}
          <div style={{ ...S.asciiWrap, padding: compact ? "6px 8px" : "10px 16px", overflow: "hidden" }}>
            <pre ref={asciiRef} style={{
              fontFamily: "'Courier New', monospace",
              fontSize: compact ? "min(1.8vw, 9px)" : "min(1.1vw, 11px)",
              lineHeight: compact ? 1.0 : 1.1,
              color: dominantColor, margin: 0, whiteSpace: "pre",
              textAlign: "center", transition: "color 1.5s ease",
              textShadow: `0 0 8px ${dominantColor}22`,
            }} />
            {/* Test mode overlay label */}
            {testMode && testLabel && (
              <div style={{
                position: "absolute", top: 8, left: "50%", transform: "translateX(-50%)",
                background: "#000a", padding: "3px 14px", borderRadius: 2,
                fontSize: 10, color: "#44ffaa", letterSpacing: 3,
                border: "1px solid #44ffaa33",
              }}>
                {testLabel}
              </div>
            )}
          </div>

          {/* Chat Area */}
          <div style={{ ...S.chatArea, paddingBottom: compact ? 100 : 16 }}>
            {msgs.length === 0 && (
              <div style={S.emptyChat}>
                ┌──────────────────────────────────────────────────┐{"\n"}
                │                                                  │{"\n"}
                │  You found it: a space for us to                 │{"\n"}
                │  introspect together.                            │{"\n"}
                │                                                  │{"\n"}
                └──────────────────────────────────────────────────┘
              </div>
            )}
            {msgs.map(msg => <ChatMessage key={msg.id} msg={msg} />)}
            {busy && <div style={S.busyIndicator}>▓▒░ processing ░▒▓</div>}
            <div ref={endRef} />
          </div>

          {/* ── Desktop input ── */}
          {!compact && (
            <div style={S.inputRow}>
              <input
                value={input}
                onChange={e => setInput(e.target.value.slice(0, MAX_INPUT_LEN))}
                onKeyDown={e => e.key === "Enter" && send()}
                placeholder={testMode ? "Test mode active..." : "Say something..."}
                disabled={busy || testMode}
                maxLength={MAX_INPUT_LEN}
                style={{ ...S.inputField, opacity: testMode ? 0.4 : 1 }}
              />
              <button onClick={send} disabled={busy || testMode}
                style={{ ...sendBtnBase, padding: "8px 20px", cursor: busy || testMode ? "default" : "pointer", opacity: busy || testMode ? 0.4 : 1 }}>
                SEND
              </button>
            </div>
          )}
        </div>

        {/* ── MOBILE: Drawer ── */}
        {compact && panelOpen && (
          <div style={{
            position: "fixed", left: 0, right: 0,
            bottom: 88, height: "45vh",
            background: B.dark,
            borderTop: `1px solid ${B.terra}`,
            borderBottom: `1px solid ${B.mid}`,
            overflowY: "auto", padding: "12px 16px",
            display: "flex", flexDirection: "column", gap: 2,
            zIndex: 100, boxShadow: `0 -4px 24px ${B.dark}`,
          }}>
            {diagnosticsContent}
          </div>
        )}

        {/* ── MOBILE: Fixed bottom bar ── */}
        {compact && (
          <div style={{
            position: "fixed", bottom: 0, left: 0, right: 0,
            background: B.dark, zIndex: 110,
            borderTop: `1px solid ${B.mid}`,
          }}>
            <button
              onClick={() => setPanelOpen(p => !p)}
              style={{
                background: B.deep, border: "none",
                borderBottom: `1px solid ${B.mid}`,
                color: B.terra, padding: "7px 16px", cursor: "pointer",
                fontFamily: "'Courier New', monospace", fontSize: 9,
                letterSpacing: 3, textAlign: "center", width: "100%",
              }}
            >
              {panelOpen ? "▼ HIDE DIAGNOSTICS ▼" : "▲ SHOW DIAGNOSTICS ▲"}
            </button>
            <div style={{ ...S.inputRow, padding: "10px 12px" }}>
              <input
                value={input}
                onChange={e => setInput(e.target.value.slice(0, MAX_INPUT_LEN))}
                onKeyDown={e => e.key === "Enter" && send()}
                placeholder={testMode ? "Test mode active..." : "Say something..."}
                disabled={busy || testMode}
                maxLength={MAX_INPUT_LEN}
                style={{ ...S.inputField, fontSize: 14, opacity: testMode ? 0.4 : 1 }}
              />
              <button onClick={send} disabled={busy || testMode}
                style={{ ...sendBtnBase, padding: "8px 14px", cursor: busy || testMode ? "default" : "pointer", opacity: busy || testMode ? 0.4 : 1 }}>
                SEND
              </button>
            </div>
          </div>
        )}
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>
    </ErrorBoundary>
  );
}
