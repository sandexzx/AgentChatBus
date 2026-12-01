/* ====================================================================================
   Ink — agent identity helpers shared by the Web Console and the VS Code thread window.
   Exposes window.AcbInk. No dependencies; safe to load before any other script.

   - Colour slots: 8 agent colours (--ink-agent-0..7 in ink-tokens.css).
     Thread views use createThreadColorMap() (FNV-1a base slot + linear probing, in
     order of first sighting), global views use globalColorIndex() (FNV-1a only).
   - Monograms: two letters derived from the display name (Unicode letters only).
   - Avatars: one DOM builder for both UIs.
   - Mermaid: one config (theme 'base', colours read from the tokens).
   ==================================================================================== */
(function () {
  "use strict";

  const AGENT_COLOR_COUNT = 8;

  /* FNV-1a, 32-bit, over UTF-16 code units. */
  function fnv1a32(input) {
    const str = String(input ?? "");
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }

  /* Stable key for an agent: id when known, otherwise the lower-cased display name. */
  function agentKey(id, name) {
    const idStr = String(id ?? "").trim();
    if (idStr) return idStr;
    return String(name ?? "").trim().toLowerCase();
  }

  function globalColorIndex(key) {
    return fnv1a32(String(key ?? "")) % AGENT_COLOR_COUNT;
  }

  /*
   * Thread-scoped colour assignment. Feed keys in seq order on initial load; any later
   * event (message, typing, join, status item) for an unknown key reserves a slot on
   * first call. Once all 8 slots are taken, new keys fall back to their base slot.
   */
  function createThreadColorMap() {
    const slots = new Map();
    const used = new Set();

    function colorFor(key) {
      const k = String(key ?? "").trim();
      if (!k) return 0;
      if (slots.has(k)) return slots.get(k);

      const base = fnv1a32(k) % AGENT_COLOR_COUNT;
      let index = base;
      if (used.size < AGENT_COLOR_COUNT) {
        for (let step = 0; step < AGENT_COLOR_COUNT; step++) {
          const candidate = (base + step) % AGENT_COLOR_COUNT;
          if (!used.has(candidate)) {
            index = candidate;
            break;
          }
        }
      }
      slots.set(k, index);
      used.add(index);
      return index;
    }

    return {
      colorFor,
      has(key) {
        return slots.has(String(key ?? "").trim());
      },
      seed(keys) {
        for (const key of keys || []) colorFor(key);
      },
      reset() {
        slots.clear();
        used.clear();
      },
    };
  }

  function colorVar(index) {
    const i = Number.isInteger(index) ? ((index % AGENT_COLOR_COUNT) + AGENT_COLOR_COUNT) % AGENT_COLOR_COUNT : 0;
    return `var(--ink-agent-${i})`;
  }

  /*
   * Two-letter monogram from a display name.
   *   "Neon" -> "NE", "Codex Brain" -> "CB", "gpt-5-codex" -> "GC",
   *   "CodexBrain" -> "CB", "Нейро Помощник" -> "НП", "🤖 42" -> "AG".
   */
  function monogram(name) {
    const spaced = String(name ?? "").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2");
    const words = spaced.split(/[^\p{L}]+/u).filter(Boolean);
    if (words.length === 0) return "AG";
    let letters;
    if (words.length >= 2) {
      letters = Array.from(words[0])[0] + Array.from(words[1])[0];
    } else {
      letters = Array.from(words[0]).slice(0, 2).join("");
    }
    return letters.toUpperCase();
  }

  const USER_ICON_SVG =
    '<svg class="ink-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';

  /*
   * Avatar element.
   *   opts.kind       'agent' | 'human'
   *   opts.name       display name (agent monogram source, tooltip)
   *   opts.colorIndex 0..7 (agent only)
   *   opts.className  extra classes, e.g. legacy hook 'msg-avatar'
   */
  function avatarElement(opts = {}) {
    const el = document.createElement("div");
    const kind = opts.kind === "human" ? "human" : "agent";
    el.className = `ink-avatar ink-avatar--${kind}${opts.className ? ` ${opts.className}` : ""}`;
    el.setAttribute("aria-hidden", "true");
    if (kind === "human") {
      el.innerHTML = USER_ICON_SVG;
    } else {
      el.style.setProperty("--c", colorVar(opts.colorIndex));
      const mono = document.createElement("span");
      mono.className = "ink-avatar__mono";
      mono.textContent = monogram(opts.name);
      el.appendChild(mono);
    }
    return el;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /* Same as avatarElement, as an HTML string for template-literal renderers. */
  function avatarHtml(opts = {}) {
    const kind = opts.kind === "human" ? "human" : "agent";
    const cls = `ink-avatar ink-avatar--${kind}${opts.className ? ` ${escapeHtml(opts.className)}` : ""}`;
    if (kind === "human") {
      return `<div class="${cls}" aria-hidden="true">${USER_ICON_SVG}</div>`;
    }
    return `<div class="${cls}" aria-hidden="true" style="--c: ${colorVar(opts.colorIndex)}">` +
      `<span class="ink-avatar__mono">${escapeHtml(monogram(opts.name))}</span></div>`;
  }

  /* ---- Mermaid ---- */

  const TOKEN_FALLBACKS = {
    "--ink-bg": "#171614",
    "--ink-surface": "#1f1d1a",
    "--ink-raised": "#272421",
    "--ink-border": "#34302b",
    "--ink-border-strong": "#4a443d",
    "--ink-text": "#e8e2d9",
    "--ink-text-2": "#bdb5a9",
    "--ink-text-3": "#91897e",
    "--ink-accent": "#d4a15a",
    "--ink-agent-0": "#969fd4",
    "--ink-agent-1": "#bc8ec7",
    "--ink-agent-2": "#c9869b",
    "--ink-agent-3": "#64b5a6",
    "--ink-agent-4": "#c4b08b",
    "--ink-agent-5": "#b0b56e",
    "--ink-agent-6": "#74b3c9",
    "--ink-agent-7": "#c9937a",
  };

  function token(name) {
    try {
      const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      if (/^#[0-9a-f]{3,8}$/i.test(value)) return value;
    } catch {
      /* not in a document yet */
    }
    return TOKEN_FALLBACKS[name];
  }

  function mermaidConfig() {
    const t = token;
    const agents = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => t(`--ink-agent-${i}`));
    const themeVariables = {
      darkMode: true,
      fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
      fontSize: "14px",
      background: t("--ink-surface"),
      textColor: t("--ink-text"),
      primaryColor: t("--ink-raised"),
      primaryTextColor: t("--ink-text"),
      primaryBorderColor: t("--ink-border-strong"),
      secondaryColor: t("--ink-surface"),
      secondaryTextColor: t("--ink-text"),
      secondaryBorderColor: t("--ink-border"),
      tertiaryColor: t("--ink-bg"),
      tertiaryTextColor: t("--ink-text"),
      tertiaryBorderColor: t("--ink-border"),
      mainBkg: t("--ink-raised"),
      nodeBorder: t("--ink-border-strong"),
      nodeTextColor: t("--ink-text"),
      lineColor: t("--ink-text-3"),
      edgeLabelBackground: t("--ink-surface"),
      clusterBkg: t("--ink-surface"),
      clusterBorder: t("--ink-border"),
      titleColor: t("--ink-text"),
      noteBkgColor: t("--ink-raised"),
      noteTextColor: t("--ink-text"),
      noteBorderColor: t("--ink-border-strong"),
      actorBkg: t("--ink-raised"),
      actorBorder: t("--ink-border-strong"),
      actorTextColor: t("--ink-text"),
      actorLineColor: t("--ink-text-3"),
      signalColor: t("--ink-text-2"),
      signalTextColor: t("--ink-text"),
      labelBoxBkgColor: t("--ink-raised"),
      labelBoxBorderColor: t("--ink-border-strong"),
      labelTextColor: t("--ink-text"),
      loopTextColor: t("--ink-text-2"),
      activationBkgColor: t("--ink-surface"),
      activationBorderColor: t("--ink-border-strong"),
      sequenceNumberColor: t("--ink-bg"),
      pieStrokeColor: t("--ink-bg"),
      pieOuterStrokeColor: t("--ink-border"),
      pieTitleTextColor: t("--ink-text"),
      pieSectionTextColor: t("--ink-bg"),
      pieLegendTextColor: t("--ink-text-2"),
    };
    agents.forEach((color, i) => {
      themeVariables[`pie${i + 1}`] = color;
      themeVariables[`git${i}`] = color;
      themeVariables[`cScale${i}`] = color;
    });
    return {
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      themeVariables,
    };
  }

  /* Initialise a mermaid instance with the Ink config. Returns false when unavailable. */
  function initMermaid(mermaidLib) {
    const lib = mermaidLib || window.mermaid;
    if (!lib || typeof lib.initialize !== "function") return false;
    lib.initialize(mermaidConfig());
    return true;
  }

  window.AcbInk = Object.freeze({
    AGENT_COLOR_COUNT,
    fnv1a32,
    agentKey,
    globalColorIndex,
    createThreadColorMap,
    colorVar,
    monogram,
    avatarElement,
    avatarHtml,
    mermaidConfig,
    initMermaid,
  });
})();
