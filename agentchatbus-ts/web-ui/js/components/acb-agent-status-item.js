(function () {
  class AcbAgentStatusItem extends HTMLElement {
    constructor() {
      super();
      this._data = null;
    }

    connectedCallback() {
      this._render();
    }

    setData(data) {
      this._data = data || null;
      this._render();
    }

    _render() {
      if (!this._data) return;

      const {
        label,
        state,
        stateText,
        isAdministrator,
        offlineDisplay,
        isLongOffline,
        compressedChar,
        escapeHtml,
        isStdio,
        tooltipText,
      } = this._data;

      const esc = typeof escapeHtml === "function" ? escapeHtml : (v) => String(v ?? "");
      const stateLower = String(state ?? "").trim().toLowerCase();
      const resolvedStateText = String(stateText ?? state ?? "").trim();
      const displayLabel = String(label || "Agent").trim() || "Agent";

      const ink = window.AcbInk;
      const agentId = this._data.agentId || this.dataset.agentId || "";
      const key = ink ? ink.agentKey(agentId, displayLabel) : displayLabel.toLowerCase();
      const colorIndex = typeof window.AcbInkPrimaryColorFor === "function"
        ? window.AcbInkPrimaryColorFor(key)
        : (ink ? ink.globalColorIndex(key) : 0);
      const colorVar = ink ? ink.colorVar(colorIndex) : "var(--ink-text-2)";
      const mono = ink ? ink.monogram(displayLabel) : displayLabel.slice(0, 2).toUpperCase();

      this.className = "agent-status-item";
      this.dataset.state = stateLower;

      const isOffline = stateLower === "offline" || stateLower === "disconnected";
      const dotClass = isOffline
        ? "ink-asi__dot ink-asi__dot--offline"
        : (stateLower === "connecting" || stateLower === "starting")
          ? "ink-asi__dot ink-asi__dot--pending"
          : "ink-asi__dot ink-asi__dot--online";

      if (isLongOffline) {
        const compactTitle = compressedChar === "∞"
          ? "Offline since unknown time"
          : `Offline ${offlineDisplay || compressedChar}`;
        this.innerHTML = `
          <div class="agent-status-item agent-status-item--compact ink-asi ink-asi--compact" title="${esc(compactTitle)}">
            <span class="ink-asi__mono" style="--c: ${esc(colorVar)}">${esc(mono)}</span>
            <span class="${dotClass}" aria-hidden="true"></span>
            <span class="ink-asi__name">${esc(displayLabel)}</span>
            ${isAdministrator ? '<span class="ink-asi__admin" aria-label="Administrator">admin</span>' : ''}
          </div>
        `;
        return;
      }

      const transportLabel = isOffline ? "offline" : (isStdio ? "stdio" : "sse");
      this.innerHTML = `
        <div class="ink-asi" data-tooltip="${esc(tooltipText || resolvedStateText || state)}">
          <span class="ink-asi__mono" style="--c: ${esc(colorVar)}">${esc(mono)}</span>
          <span class="${dotClass}" aria-hidden="true"></span>
          <span class="ink-asi__name">${esc(displayLabel)}</span>
          <span class="ink-asi__transport">${esc(transportLabel)}</span>
          ${isAdministrator ? '<span class="ink-asi__admin" aria-label="Administrator">admin</span>' : ''}
        </div>
      `;

      // Remove all tooltip attributes from the card element itself so closest()
      // doesn't short-circuit to the card before reaching the child boxes.
      this.removeAttribute("title");
      this.removeAttribute("data-tooltip");
      this.removeAttribute("data-acb-tooltip");
    }
  }

  if (!customElements.get("acb-agent-status-item")) {
    customElements.define("acb-agent-status-item", AcbAgentStatusItem);
  }
})();
