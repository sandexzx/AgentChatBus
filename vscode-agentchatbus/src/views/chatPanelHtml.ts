import type { WebviewOptions, WebviewPanelOptions } from 'vscode';

export interface ChatPanelResources {
    /** web-ui/shared/ink-tokens.css — design tokens + fonts, must load first. */
    inkTokensStyleUri: string;
    /** web-ui/shared/ink-conversation.css — shared message feed styles. */
    inkConversationStyleUri: string;
    /** web-ui/shared/ink-identity.js — window.AcbInk, must load before the renderer. */
    inkIdentityScriptUri: string;
    rendererScriptUri: string;
    panelScriptUri: string;
    panelStyleUri: string;
}

export interface ChatPanelConfig {
    threadId: string;
    threadTopic: string;
    threadStatus: string;
    baseUrl: string;
    mermaidScriptUrl: string;
}

function escapeHtml(value: string): string {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/** Line icons, 24-unit viewBox, styled by .ink-icon (stroke = currentColor). */
const ICON_PATHS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chevronUp: '<path d="m18 15-6-6-6 6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    clip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
    arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    alert: '<path d="m10.29 3.86-8.47 14.14A2 2 0 0 0 3.53 21h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4M12 17h.01"/>',
} as const;

function icon(name: keyof typeof ICON_PATHS): string {
    return `<svg class="ink-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICON_PATHS[name]}</svg>`;
}

function escapeText(value: string): string {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

export function getChatPanelWebviewOptions(
    localResourceRoots: readonly unknown[]
): WebviewOptions & WebviewPanelOptions {
    return {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: localResourceRoots as readonly never[],
    };
}

export function getRecoveredChatPanelWebviewOptions(
    localResourceRoots: readonly unknown[]
): WebviewOptions & WebviewPanelOptions {
    return {
        enableScripts: false,
        localResourceRoots: localResourceRoots as readonly never[],
    };
}

export function buildRecoveredChatPanelHtml(): string {
    // Scripts are disabled here, so the Ink stylesheets are not loaded: colours are inlined.
    return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <style>
                html, body { margin: 0; min-height: 100%; background: #171614; }
                body { color: #e8e2d9; font: 400 14px/1.6 "IBM Plex Sans", "Segoe UI", system-ui, sans-serif; padding: 24px 16px; }
                .card { max-width: 520px; margin: 0 auto; background: #1f1d1a; border: 1px solid #34302b; border-radius: 12px; padding: 16px 20px; }
                h3 { margin: 0 0 8px; font-size: 15px; font-weight: 600; }
                p { margin: 0 0 6px; color: #b8b0a4; }
                .hint { color: #8a8378; font-size: 13px; }
                body.vscode-high-contrast .card { border-color: var(--vscode-contrastBorder, #fff); }
            </style>
        </head>
        <body>
            <div class="card">
                <h3>Chat session needs reload</h3>
                <p>This chat webview was restored from a previous session and was reset for stability.</p>
                <p class="hint">Please open the thread again from the Threads panel.</p>
            </div>
        </body>
        </html>`;
}

export function buildChatPanelHtml(
    resources: ChatPanelResources,
    config: ChatPanelConfig
): string {
    const topic = config.threadTopic || 'Thread';
    const status = config.threadStatus || '';
    return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>${escapeText(topic)}</title>
            <link rel="stylesheet" href="${resources.inkTokensStyleUri}">
            <link rel="stylesheet" href="${resources.inkConversationStyleUri}">
            <link rel="stylesheet" href="${resources.panelStyleUri}">
        </head>
        <body
            data-thread-id="${escapeHtml(config.threadId)}"
            data-thread-topic="${escapeHtml(config.threadTopic)}"
            data-thread-status="${escapeHtml(config.threadStatus)}"
            data-base-url="${escapeHtml(config.baseUrl)}"
            data-mermaid-script-url="${escapeHtml(config.mermaidScriptUrl)}"
        >
            <div id="chat-shell">
                <header id="chat-header">
                    <div id="chat-topbar">
                        <div id="topbar-left">
                            <h1 id="thread-title" class="tooltip-anchor" data-tooltip="${escapeHtml(topic)}">${escapeText(topic)}</h1>
                            <span id="thread-status" class="status-chip${status ? '' : ' hidden'}" data-status="${escapeHtml(status)}">
                                <span class="status-chip__dot" aria-hidden="true"></span>
                                <span id="thread-status-text">${escapeText(status)}</span>
                            </span>
                        </div>
                        <div id="topbar-actions">
                            <span id="connection-badge" class="tooltip-anchor" tabindex="0" data-tooltip="Connecting…">
                                <span id="connection-dot" class="connection-dot" aria-hidden="true"></span>
                                <span id="connection-text" class="visually-hidden">Connecting</span>
                            </span>
                            <button
                                id="search-toggle-btn"
                                class="icon-btn tooltip-anchor"
                                data-tooltip="Search this thread (Ctrl+F)"
                                aria-label="Search this thread"
                                aria-pressed="false"
                                type="button"
                            >${icon('search')}</button>
                            <button id="new-thread-btn" class="icon-btn tooltip-anchor" type="button" data-tooltip="New thread" aria-label="Create and switch to a new thread">${icon('plus')}</button>
                        </div>
                    </div>
                    <div id="connection-banner" class="hidden" role="status">
                        ${icon('alert')}
                        <span>Disconnected — retrying…</span>
                    </div>
                    <div id="search-bar" class="hidden" aria-hidden="true">
                        <label class="search-field">
                            ${icon('search')}
                            <input id="search-input" type="search" placeholder="Search this thread" spellcheck="false" />
                        </label>
                        <div id="search-counter">0 / 0</div>
                        <div class="chat-header-actions">
                            <button id="search-prev" class="icon-btn tooltip-anchor" type="button" data-tooltip="Previous match" aria-label="Previous match">
                                ${icon('chevronUp')}
                            </button>
                            <button id="search-next" class="icon-btn tooltip-anchor" type="button" data-tooltip="Next match" aria-label="Next match">
                                ${icon('chevronDown')}
                            </button>
                            <button id="search-close" class="icon-btn tooltip-anchor" type="button" data-tooltip="Close search (Esc)" aria-label="Close search">
                                ${icon('close')}
                            </button>
                        </div>
                    </div>
                </header>

                <section id="chat-body">
                    <div id="messages-scroll">
                        <div id="loading-indicator">
                            <div class="loading-spinner"></div>
                            <div class="loading-label">Loading thread…</div>
                        </div>
                        <div id="message-container" class="ink-feed"></div>
                    </div>
                    <nav id="nav-sidebar" aria-label="Message navigation"></nav>
                </section>

                <section id="composer-shell">
                    <div id="composer-box">
                        <div id="reply-preview" class="hidden"></div>
                        <div id="image-preview" class="hidden"></div>
                        <div id="compose-input" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Message" data-placeholder="Message the thread — type @ to mention an agent"></div>
                        <div id="composer-bar">
                            <button id="upload-button" class="icon-btn tooltip-anchor" type="button" data-tooltip="Attach an image" aria-label="Upload an image from file">${icon('clip')}</button>
                            <button id="mention-button" class="icon-btn tooltip-anchor" type="button" data-tooltip="Mention an agent" aria-label="Mention an agent in this thread">${icon('at')}</button>
                            <label id="author-wrap" class="author-chip tooltip-anchor" data-tooltip="Your display name for new messages">
                                <span class="author-chip__as">as</span>
                                <input id="author-input" type="text" maxlength="60" spellcheck="false" aria-label="Human display name" />
                            </label>
                            <span class="composer-spacer"></span>
                            <button id="send-button" type="button">${icon('arrowUp')}<span class="send-label">Send</span></button>
                        </div>
                    </div>
                    <input id="image-input" type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden />
                    <div id="mention-menu" class="floating-menu hidden" role="listbox" aria-label="Agents"></div>
                    <div id="reaction-menu" class="floating-menu hidden" role="menu" aria-label="Add reaction">
                        <button type="button" data-reaction="👍">👍</button>
                        <button type="button" data-reaction="❤️">❤️</button>
                        <button type="button" data-reaction="🎯">🎯</button>
                        <button type="button" data-reaction="🔥">🔥</button>
                        <button type="button" data-reaction="👀">👀</button>
                        <button type="button" data-reaction="✅">✅</button>
                    </div>
                    <div id="ui-tooltip" class="ui-tooltip hidden" role="tooltip"></div>
                </section>
            </div>

            <div id="modal-backdrop" class="hidden">
                <div id="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
                    <div id="modal-header">
                        <div id="modal-title">Details</div>
                        <button id="modal-close" class="icon-btn" type="button" aria-label="Close">${icon('close')}</button>
                    </div>
                    <div id="modal-content"></div>
                </div>
            </div>

            <div id="toast" class="hidden" role="status"></div>

            <script src="${resources.inkIdentityScriptUri}"></script>
            <script src="${resources.rendererScriptUri}"></script>
            <script src="${resources.panelScriptUri}"></script>
        </body>
        </html>`;
}
