(function registerAcbThreadHeader() {
  class AcbThreadHeader extends HTMLElement {
    connectedCallback() {
      if (this.childElementCount > 0) return;

      this.innerHTML = `
        <div id="thread-header" class="ink-thread-header" style="display:none">
          <div class="ink-thread-header__left">
            <button id="desktop-sidebar-toggle" type="button" class="ink-icon-btn" aria-label="Toggle sidebar" title="Toggle sidebar">
              <svg id="sidebar-toggle-icon" class="ink-icon" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                <polyline points="15 18 9 12 15 6"/>
              </svg>
            </button>
            <div class="thread-header__title-stack">
              <h2 id="thread-title"></h2>
              <div id="thread-admin-label" class="thread-header__admin" hidden></div>
            </div>
            <div id="online-presence" class="ink-chip" title="">
              <span class="ink-dot"></span>
              <span id="online-count">1</span>
            </div>
          </div>
          <div class="ink-thread-header__actions">
            <button id="search-toggle-btn" class="ink-icon-btn" type="button" title="Search messages (Ctrl+F)" aria-label="Search messages" onclick="window.AcbSearch && window.AcbSearch.toggle()">
              <svg class="ink-icon" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
            </button>
            <button id="thread-agent-panel-toggle" class="thread-header-cta ink-header-btn" type="button" title="Show agent panel" aria-label="Show agent panel" onclick="window.AcbCliSessions && window.AcbCliSessions.toggleTerminalVisibility()">
              <svg class="ink-icon" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2"/>
                <path d="M9 4v16"/>
              </svg>
              <span class="thread-agent-panel-toggle__label">Show Agent Panel</span>
            </button>
            <button id="thread-add-agent-btn" class="thread-header-cta ink-header-btn" type="button" title="Add agent to this thread" aria-label="Add agent to this thread" onclick="window.openAddAgentModal && window.openAddAgentModal()">
              <svg class="ink-icon" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14"/>
                <path d="M5 12h14"/>
              </svg>
              <span>Add Agent</span>
            </button>
            <button id="thread-restart-btn" class="thread-header-cta ink-header-btn" type="button" title="Restart this thread" aria-label="Restart this thread" onclick="window.openRestartThreadModal && window.openRestartThreadModal()">
              <svg class="ink-icon" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M21 4v5h-5"/>
                <path d="M20.1 14.5A8.5 8.5 0 1 1 18 6.4L21 9"/>
              </svg>
              <span>Restart Thread</span>
            </button>
            <button id="export-thread-btn" class="ink-icon-btn" type="button" title="Export as Markdown" aria-label="Export thread as Markdown" onclick="exportFromHeader()">
              <svg class="ink-icon" width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 1v9M4.5 6.5 8 10l3.5-3.5M2 11v2.5A1.5 1.5 0 0 0 3.5 15h9A1.5 1.5 0 0 0 14 13.5V11"/>
              </svg>
            </button>
            <button id="thread-settings-btn" class="ink-icon-btn" type="button" title="Thread Settings" aria-label="Thread settings" onclick="openThreadSettingsModal()">
              <svg class="ink-icon" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="3"/>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
              </svg>
            </button>
          </div>
        </div>`;
    }
  }

  if (!customElements.get('acb-thread-header')) {
    customElements.define('acb-thread-header', AcbThreadHeader);
  }
})();
