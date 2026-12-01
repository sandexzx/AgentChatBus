const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildChatPanelHtml,
  buildRecoveredChatPanelHtml,
  getChatPanelWebviewOptions,
  getRecoveredChatPanelWebviewOptions,
} = require('../out/views/chatPanelHtml');

test('chat panel webview options retain context and allow scripts', () => {
  const root = { path: '/extension-root' };
  const options = getChatPanelWebviewOptions([root]);

  assert.equal(options.enableScripts, true);
  assert.equal(options.retainContextWhenHidden, true);
  assert.deepEqual(options.localResourceRoots, [root]);
});

test('recovered chat panel disables scripts', () => {
  const root = { path: '/extension-root' };
  const options = getRecoveredChatPanelWebviewOptions([root]);

  assert.equal(options.enableScripts, false);
  assert.deepEqual(options.localResourceRoots, [root]);
});

test('chat panel html keeps mermaid support without CSP worker breakage', () => {
  const html = buildChatPanelHtml(
    {
      inkTokensStyleUri: 'vscode-resource:/ink-tokens.css',
      inkConversationStyleUri: 'vscode-resource:/ink-conversation.css',
      inkIdentityScriptUri: 'vscode-resource:/ink-identity.js',
      rendererScriptUri: 'vscode-resource:/renderer.js',
      panelScriptUri: 'vscode-resource:/panel.js',
      panelStyleUri: 'vscode-resource:/panel.css',
    },
    {
      threadId: 'thread-1',
      threadTopic: 'Topic <unsafe>',
      threadStatus: 'discuss',
      baseUrl: 'http://127.0.0.1:39765',
      mermaidScriptUrl: 'vscode-resource:/mermaid.min.js',
    }
  );

  assert.match(html, /data-mermaid-script-url="vscode-resource:\/mermaid\.min\.js"/);
  assert.match(html, /<script src="vscode-resource:\/renderer\.js"><\/script>/);
  assert.match(html, /<script src="vscode-resource:\/panel\.js"><\/script>/);
  // Ink: tokens -> conversation -> panel styles; AcbInk loads before the renderer.
  assert.match(
    html,
    /href="vscode-resource:\/ink-tokens\.css">\s*<link rel="stylesheet" href="vscode-resource:\/ink-conversation\.css">\s*<link rel="stylesheet" href="vscode-resource:\/panel\.css">/
  );
  assert.ok(!html.includes('renderer.css'));
  assert.match(
    html,
    /<script src="vscode-resource:\/ink-identity\.js"><\/script>\s*<script src="vscode-resource:\/renderer\.js"><\/script>/
  );
  assert.match(html, /id="search-toggle-btn"/);
  assert.match(html, /data-tooltip="Search this thread \(Ctrl\+F\)"/);
  assert.match(html, /aria-label="Search this thread"/);
  assert.match(html, /<div id="search-bar" class="hidden" aria-hidden="true">/);
  assert.match(html, /<input id="search-input" type="search" placeholder="Search this thread" spellcheck="false" \/>/);
  assert.match(html, /<div id="search-counter">0 \/ 0<\/div>/);
  assert.match(html, /data-tooltip="Previous match" aria-label="Previous match">\s*<svg class="ink-icon"/);
  assert.match(html, /data-tooltip="Next match" aria-label="Next match">\s*<svg class="ink-icon"/);
  assert.match(html, /data-thread-topic="Topic &lt;unsafe&gt;"/);
  assert.match(html, /<title>Topic &lt;unsafe&gt;<\/title>/);
  assert.match(html, /<h1 id="thread-title" class="tooltip-anchor" data-tooltip="Topic &lt;unsafe&gt;">Topic &lt;unsafe&gt;<\/h1>/);
  assert.ok(!html.includes('Topic <unsafe>'));
  assert.match(html, /id="thread-status" class="status-chip" data-status="discuss"/);
  assert.match(html, /<span id="connection-text" class="visually-hidden">/);
  assert.match(html, /<div id="connection-banner" class="hidden" role="status">/);
  assert.match(html, /id="search-close"/);
  assert.match(html, /<div id="message-container" class="ink-feed"><\/div>/);
  assert.match(html, /data-tooltip="Your display name for new messages"/);
  assert.match(html, /<input id="author-input" type="text" maxlength="60"/);
  assert.match(html, /aria-label="Mention an agent in this thread"><svg class="ink-icon"/);
  assert.match(html, /aria-label="Upload an image from file"><svg class="ink-icon"/);
  assert.match(html, /<button id="send-button" type="button"><svg class="ink-icon"[^>]*>[\s\S]*?<\/svg><span class="send-label">Send<\/span><\/button>/);
  assert.ok(!html.includes('engine-badge'));
  assert.ok(!html.includes('Content-Security-Policy'));
  assert.ok(!html.includes("default-src 'none'"));
});

test('recovered chat panel html shows reload guidance', () => {
  const html = buildRecoveredChatPanelHtml();

  assert.match(html, /Chat session needs reload/);
  assert.match(html, /Please open the thread again from the Threads panel\./);
  // Ink colours are inlined (scripts and stylesheets are not loaded on this page).
  assert.match(html, /background: #171614/);
  assert.ok(!html.includes('var(--vscode-editor-background)'));
});
