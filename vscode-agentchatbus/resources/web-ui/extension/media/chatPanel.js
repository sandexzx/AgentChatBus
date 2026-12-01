(function () {
  const vscode = acquireVsCodeApi();

  function readBootstrapConfig() {
    const root = document.body;
    if (!root) return {};
    return {
      threadId: root.dataset.threadId || '',
      threadTopic: root.dataset.threadTopic || '',
      threadStatus: root.dataset.threadStatus || '',
      baseUrl: root.dataset.baseUrl || '',
      mermaidScriptUrl: root.dataset.mermaidScriptUrl || '',
      nonce: root.dataset.nonce || '',
    };
  }

  const config = readBootstrapConfig();

  const state = {
    baseUrl: String(config.baseUrl || '').replace(/\/+$/, ''),
    mermaidScriptUrl: String(config.mermaidScriptUrl || ''),
    nonce: String(config.nonce || ''),
    threadId: String(config.threadId || ''),
    messages: [],
    authorName: localStorage.getItem('acb-vscode-author') || 'human',
    agents: [],
    uploadedImages: [],
    replyTarget: null,
    editingMessageId: null,
    searchOpen: false,
    searchQuery: '',
    searchMatchIds: [],
    searchIndex: -1,
    mentionCandidates: [],
    mentionIndex: 0,
    reactionTargetId: null,
    pendingSend: false,
    toastTimer: null,
    renderToken: 0,
    mermaidLoadPromise: null,
    uploadResolvers: new Map(),
    uploadRequestSeq: 0,
    agentsLoaded: false,
    agentsLoadPromise: null,
    connectionTimer: null,
    debugTapTimes: [],
    indicatorResolvers: new Map(),
    indicatorRequestSeq: 0,
  };

  const INITIAL_RECENT_RENDER_COUNT = 36;
  const OLDER_RENDER_BATCH_SIZE = 48;

  const refs = {};
  // Line icons, 24-unit viewBox, styled by .ink-icon.
  const ICONS = {
    reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    react: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
  };

  function iconSvg(name) {
    return `<svg class="ink-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
  }

  // Per-page agent colour slots (the page is rebuilt on every thread switch).
  const colorMap = window.AcbInk ? window.AcbInk.createThreadColorMap() : null;

  function init() {
    refs.messagesScroll = document.getElementById('messages-scroll');
    refs.messageContainer = document.getElementById('message-container');
    refs.loadingIndicator = document.getElementById('loading-indicator');
    refs.navSidebar = document.getElementById('nav-sidebar');
    refs.searchBar = document.getElementById('search-bar');
    refs.searchToggle = document.getElementById('search-toggle-btn');
    refs.searchInput = document.getElementById('search-input');
    refs.searchCounter = document.getElementById('search-counter');
    refs.searchPrev = document.getElementById('search-prev');
    refs.searchNext = document.getElementById('search-next');
    refs.composeInput = document.getElementById('compose-input');
    refs.sendButton = document.getElementById('send-button');
    refs.authorInput = document.getElementById('author-input');
    refs.uploadButton = document.getElementById('upload-button');
    refs.mentionButton = document.getElementById('mention-button');
    refs.imageInput = document.getElementById('image-input');
    refs.imagePreview = document.getElementById('image-preview');
    refs.replyPreview = document.getElementById('reply-preview');
    refs.mentionMenu = document.getElementById('mention-menu');
    refs.reactionMenu = document.getElementById('reaction-menu');
    refs.uiTooltip = document.getElementById('ui-tooltip');
    refs.modalBackdrop = document.getElementById('modal-backdrop');
    refs.modalTitle = document.getElementById('modal-title');
    refs.modalContent = document.getElementById('modal-content');
    refs.modalClose = document.getElementById('modal-close');
    refs.toast = document.getElementById('toast');
    refs.connectionBadge = document.getElementById('connection-badge');
    refs.connectionText = document.getElementById('connection-text');
    refs.connectionBanner = document.getElementById('connection-banner');
    refs.threadTitle = document.getElementById('thread-title');
    refs.threadStatus = document.getElementById('thread-status');
    refs.threadStatusText = document.getElementById('thread-status-text');
    refs.searchClose = document.getElementById('search-close');
    refs.newThreadBtn = document.getElementById('new-thread-btn');

    // Subscribe and announce readiness before anything else can throw: the host
    // queues loadMessages/loadError until it sees 'ready'. Host replies are
    // delivered asynchronously, so the rest of init() completes first.
    window.addEventListener('message', handleHostMessage);
    ensureLoadErrorView();
    vscode.postMessage({ command: 'ready' });

    setLoading(true);
    applyThreadHeader();
    void refreshServerIndicators();
    state.connectionTimer = window.setInterval(() => {
      void refreshServerIndicators();
    }, 30000);

    refs.authorInput.value = state.authorName;

    refs.authorInput.addEventListener('input', () => {
      state.authorName = refs.authorInput.value.trim() || 'human';
      localStorage.setItem('acb-vscode-author', state.authorName);
    });
    // "Own" / "mentions you" depend on the name: re-render once editing is done.
    refs.authorInput.addEventListener('change', () => {
      if (!refs.authorInput.value.trim()) {
        refs.authorInput.value = state.authorName;
      }
      renderAll(false);
    });
    refs.authorInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        refs.authorInput.blur();
        refs.composeInput.focus();
      }
    });

    refs.searchInput.addEventListener('input', () => {
      state.searchQuery = refs.searchInput.value.trim();
      runSearch(true);
    });
    if (refs.searchToggle) {
      refs.searchToggle.addEventListener('click', () => toggleSearch());
    }
    refs.searchPrev.addEventListener('click', () => moveSearch(-1));
    refs.searchNext.addEventListener('click', () => moveSearch(1));
    if (refs.searchClose) {
      refs.searchClose.addEventListener('click', () => closeSearch());
    }
    refs.searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        moveSearch(event.shiftKey ? -1 : 1);
      }
    });
    if (refs.newThreadBtn) {
      refs.newThreadBtn.addEventListener('click', () => {
        void requestNewThread();
      });
    }
    if (refs.connectionBadge) {
      refs.connectionBadge.addEventListener('click', onConnectionBadgeClick);
    }

    refs.sendButton.addEventListener('click', () => sendMessage());
    refs.uploadButton.addEventListener('click', () => refs.imageInput.click());
    refs.imageInput.addEventListener('change', async () => {
      await uploadFiles(Array.from(refs.imageInput.files || []));
      refs.imageInput.value = '';
    });
    refs.mentionButton.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await openMentionPicker();
    });

    refs.composeInput.addEventListener('input', onComposerInput);
    refs.composeInput.addEventListener('keydown', onComposerKeyDown);
    refs.composeInput.addEventListener('paste', onComposerPaste);
    refs.composeInput.addEventListener('drop', onComposerDrop);
    refs.composeInput.addEventListener('dragover', (event) => event.preventDefault());

    refs.messagesScroll.addEventListener('scroll', () => updateActiveNavEntry());

    refs.modalBackdrop.addEventListener('click', (event) => {
      if (event.target === refs.modalBackdrop) {
        closeModal();
      }
    });
    refs.modalClose.addEventListener('click', closeModal);

    refs.reactionMenu.addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-reaction]');
      const targetId = state.reactionTargetId;
      if (!button || !targetId) return;
      hideReactionMenu();
      await addReaction(targetId, button.getAttribute('data-reaction') || '');
    });

    document.addEventListener('click', (event) => {
      if (!event.target.closest('#mention-menu') && !event.target.closest('#mention-button')) {
        hideMentionMenu();
      }
      if (!event.target.closest('#reaction-menu') && !event.target.closest('.msg-action-react')) {
        hideReactionMenu();
      }
    });

    document.addEventListener('mouseover', (event) => {
      const anchor = event.target.closest('.tooltip-anchor[data-tooltip]');
      if (!anchor) return;
      showCustomTooltip(anchor);
    });

    document.addEventListener('mouseout', (event) => {
      const anchor = event.target.closest('.tooltip-anchor[data-tooltip]');
      if (!anchor) return;
      if (anchor.contains(event.relatedTarget)) return;
      hideCustomTooltip();
    });

    document.addEventListener('focusin', (event) => {
      const anchor = event.target.closest('.tooltip-anchor[data-tooltip]');
      if (!anchor) return;
      showCustomTooltip(anchor);
    });

    document.addEventListener('focusout', (event) => {
      const anchor = event.target.closest('.tooltip-anchor[data-tooltip]');
      if (!anchor) return;
      if (anchor.contains(event.relatedTarget)) return;
      hideCustomTooltip();
    });

    document.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        if (state.searchOpen) {
          focusSearchInput();
        } else {
          openSearch();
        }
        return;
      }

      if (event.key === 'Escape' && !refs.reactionMenu.classList.contains('hidden')) {
        event.preventDefault();
        hideReactionMenu();
        return;
      }

      if (event.key === 'Escape' && state.searchOpen) {
        if (document.activeElement === refs.searchInput || state.searchQuery) {
          event.preventDefault();
          closeSearch();
          refs.searchToggle?.focus();
        }
      }
    });

    window.addEventListener('scroll', hideCustomTooltip, true);
    window.addEventListener('resize', hideCustomTooltip);
    refs.messagesScroll.addEventListener('scroll', hideReactionMenu, { passive: true });

    // Agent lookup is non-critical for first paint. Defer it so thread open focuses on chat content.
    setTimeout(() => {
      void loadAgents();
    }, 250);
  }

  function handleHostMessage(event) {
    const message = event.data || {};
    switch (message.command) {
      case 'loadStarted':
        hideLoadError();
        setLoading(true);
        break;
      case 'loadError':
        setLoading(false);
        showLoadError(message.error, { retry: true });
        break;
      case 'loadMessages':
        hideLoadError();
        state.messages = normalizeMessages(message.messages || []);
        setLoading(true);
        // Yield one frame so loading state can paint before heavy DOM work starts.
        void (async () => {
          await nextFrame();
          renderAll(true);
          await nextFrame();
          setLoading(false);
        })();
        break;
      case 'appendMessages':
        for (const item of normalizeMessages(message.messages || [])) {
          upsertMessage(item);
        }
        renderAll(isNearBottom());
        break;
      case 'newMessage':
        upsertMessage(normalizeMessage(message.message));
        renderAll(true);
        break;
      case 'sendResult':
        state.pendingSend = false;
        updateSendButton();
        if (message.ok) {
          clearComposer();
        } else {
          showToast(message.error || 'Failed to send message.');
        }
        break;
      case 'uploadResult': {
        const resolver = state.uploadResolvers.get(message.requestId);
        if (!resolver) {
          break;
        }
        state.uploadResolvers.delete(message.requestId);
        if (message.ok) {
          resolver.resolve(message.image || null);
        } else {
          resolver.reject(new Error(message.error || 'Image upload failed.'));
        }
        break;
      }
      case 'agentsResult': {
        if (!state.agentsLoadPromise || state.agentsLoadPromise.requestId !== message.requestId) {
          break;
        }
        const pending = state.agentsLoadPromise;
        state.agentsLoadPromise = null;
        if (message.ok) {
          state.agents = Array.isArray(message.agents) ? message.agents.filter(Boolean) : [];
          state.agentsLoaded = true;
          pending.resolve(state.agents);
        } else {
          pending.reject(new Error(message.error || 'Failed to load agents.'));
        }
        break;
      }
      case 'createThreadResult':
        if (!message.ok) {
          showToast(message.error || 'Failed to create thread.');
        }
        break;
      case 'serverIndicatorsResult': {
        const resolver = state.indicatorResolvers.get(message.requestId);
        if (!resolver) {
          break;
        }
        state.indicatorResolvers.delete(message.requestId);
        if (message.ok) {
          resolver.resolve(message);
        } else {
          resolver.reject(new Error(message.error || 'Failed to load server indicators.'));
        }
        break;
      }
    }
  }

  function applyThreadHeader() {
    const topic = String(config.threadTopic || '').trim() || 'Thread';
    if (refs.threadTitle) {
      refs.threadTitle.textContent = topic;
      refs.threadTitle.setAttribute('data-tooltip', topic);
    }
    document.title = topic;
    const status = String(config.threadStatus || '').trim().toLowerCase();
    if (refs.threadStatus) {
      refs.threadStatus.dataset.status = status;
      refs.threadStatus.classList.toggle('hidden', !status);
    }
    if (refs.threadStatusText) {
      refs.threadStatusText.textContent = status;
    }
  }

  function setConnectionState(connected, engine) {
    const where = state.baseUrl || window.location.origin;
    const label = connected
      ? ['Connected', engine ? `${engine} engine` : '', where].filter(Boolean).join(' · ')
      : `Disconnected — retrying… · ${where}`;
    if (refs.connectionBadge) {
      refs.connectionBadge.classList.toggle('connected', connected);
      refs.connectionBadge.classList.toggle('disconnected', !connected);
      refs.connectionBadge.setAttribute('data-tooltip', label);
      refs.connectionBadge.setAttribute('aria-label', label);
    }
    if (refs.connectionText) {
      refs.connectionText.textContent = connected ? 'Connected' : 'Disconnected';
    }
    if (refs.connectionBanner) {
      refs.connectionBanner.classList.toggle('hidden', connected);
    }
  }

  async function refreshServerIndicators() {
    const isWebview = String(window.location.protocol || '').startsWith('vscode-webview');
    try {
      if (isWebview) {
        const requestId = `ind-${Date.now()}-${state.indicatorRequestSeq++}`;
        const indicatorsPromise = new Promise((resolve, reject) => {
          state.indicatorResolvers.set(requestId, { resolve, reject });
        });
        vscode.postMessage({ command: 'getServerIndicators', requestId });
        const indicators = await indicatorsPromise;
        setConnectionState(Boolean(indicators?.connected), String(indicators?.engine || '').toLowerCase());
        return;
      }

      const response = await fetch(`${state.baseUrl}/api/metrics`);
      if (!response.ok) throw new Error(await response.text());
      const metrics = await response.json();
      setConnectionState(true, String(metrics?.engine || '').toLowerCase());
    } catch {
      setConnectionState(false, '');
    }
  }

  // Browser-debug only: Ctrl + triple click on the connection dot opens the Web Console.
  function onConnectionBadgeClick(event) {
    if (!event.ctrlKey) {
      state.debugTapTimes.length = 0;
      return;
    }
    const isBrowserDebug = /^https?:$/i.test(window.location.protocol);
    if (!isBrowserDebug) {
      state.debugTapTimes.length = 0;
      return;
    }

    const now = Date.now();
    const windowMs = 1200;
    while (state.debugTapTimes.length > 0 && (now - state.debugTapTimes[0]) > windowMs) {
      state.debugTapTimes.shift();
    }
    state.debugTapTimes.push(now);
    if (state.debugTapTimes.length < 3) {
      return;
    }
    state.debugTapTimes.length = 0;
    const target = new URL('/', window.location.origin);
    window.location.assign(target.toString());
  }

  async function requestNewThread() {
    const topic = `New Thread ${new Date().toLocaleString()}`;
    vscode.postMessage({ command: 'createThread', topic });
  }

  function toggleSearch() {
    if (state.searchOpen) {
      closeSearch();
      return;
    }
    openSearch();
  }

  function openSearch() {
    if (!refs.searchBar) {
      return;
    }
    state.searchOpen = true;
    refs.searchBar.classList.remove('hidden');
    refs.searchBar.setAttribute('aria-hidden', 'false');
    if (refs.searchToggle) {
      refs.searchToggle.classList.add('active');
      refs.searchToggle.setAttribute('aria-pressed', 'true');
    }
    focusSearchInput();
  }

  function closeSearch() {
    if (!refs.searchBar) {
      return;
    }
    state.searchOpen = false;
    refs.searchBar.classList.add('hidden');
    refs.searchBar.setAttribute('aria-hidden', 'true');
    if (refs.searchToggle) {
      refs.searchToggle.classList.remove('active');
      refs.searchToggle.setAttribute('aria-pressed', 'false');
    }
    clearSearchState();
    hideCustomTooltip();
  }

  function focusSearchInput() {
    window.requestAnimationFrame(() => {
      refs.searchInput?.focus();
      refs.searchInput?.select();
    });
  }

  function clearSearchState() {
    state.searchQuery = '';
    state.searchMatchIds = [];
    state.searchIndex = -1;
    if (refs.searchInput) {
      refs.searchInput.value = '';
    }
    runSearch(false);
  }

  function normalizeMessages(items) {
    return Array.isArray(items) ? items.map(normalizeMessage).sort(compareMessagesForDisplay) : [];
  }

  function normalizeMessage(message) {
    const msg = message || {};
    const transcriptIndex = Number(msg.transcript_index);
    return {
      ...msg,
      seq: typeof msg.seq === 'number' ? msg.seq : (Number.isFinite(Number(msg.seq)) ? Number(msg.seq) : null),
      transcript_index: Number.isFinite(transcriptIndex) ? transcriptIndex : null,
      entry_kind: typeof msg.entry_kind === 'string' ? msg.entry_kind : 'message',
      edit_version: Number(msg.edit_version || 0),
      reactions: Array.isArray(msg.reactions) ? msg.reactions : [],
      metadata: parseMetadata(msg.metadata),
    };
  }

  function getMessageSortKey(message) {
    if (Number.isFinite(Number(message?.transcript_index))) {
      return Number(message.transcript_index);
    }
    if (Number.isFinite(Number(message?.seq))) {
      return Number(message.seq);
    }
    return Number.MAX_SAFE_INTEGER;
  }

  function compareMessagesForDisplay(left, right) {
    return getMessageSortKey(left) - getMessageSortKey(right);
  }

  function parseMetadata(metadata) {
    if (!metadata) return null;
    if (typeof metadata === 'string') {
      try {
        return JSON.parse(metadata);
      } catch {
        return null;
      }
    }
    return metadata;
  }

  function upsertMessage(message) {
    const normalized = normalizeMessage(message);
    const existingIndex = state.messages.findIndex((item) => {
      if (item.id && normalized.id && item.id === normalized.id) {
        return true;
      }
      if (
        Number.isFinite(Number(item.seq))
        && Number.isFinite(Number(normalized.seq))
        && item.entry_kind === 'message'
        && normalized.entry_kind === 'message'
        && Number(item.seq) === Number(normalized.seq)
      ) {
        return true;
      }
      return false;
    });
    if (existingIndex >= 0) {
      state.messages[existingIndex] = normalizeMessage({ ...state.messages[existingIndex], ...normalized });
    } else {
      state.messages.push(normalized);
      state.messages.sort(compareMessagesForDisplay);
    }
  }

  function renderAll(keepBottom) {
    const token = ++state.renderToken;
    const shouldStickBottom = keepBottom || isNearBottom();
    renderMessages(token, shouldStickBottom);
    rebuildNavSidebar();
    updateNavSidebarScrollbarState();
    if (state.searchQuery) {
      runSearch(false);
    } else {
      updateSearchCounter();
    }
    updateActiveNavEntry();
  }

  function renderMessages(token, shouldStickBottom) {
    refs.messageContainer.innerHTML = '';

    if (state.messages.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const title = document.createElement('div');
      title.className = 'empty-state__title';
      title.textContent = 'No messages yet';
      const hint = document.createElement('div');
      hint.className = 'empty-state__hint';
      hint.textContent = 'Write the first message below — type @ to mention an agent.';
      empty.append(title, hint);
      refs.messageContainer.appendChild(empty);
      return;
    }

    // Colour slots go to agents in order of first appearance (seq order), so they are
    // stable across re-renders and identical to the Web Console for the same thread.
    if (colorMap) {
      colorMap.seed(state.messages.filter((item) => !isOwnMessage(item)).map(messageAgentKey));
    }

    const byId = new Map(state.messages.map((item) => [item.id, item]));

    const recentStartIndex = Math.max(0, state.messages.length - INITIAL_RECENT_RENDER_COUNT);
    const olderMessages = state.messages.slice(0, recentStartIndex);
    const recentMessages = state.messages.slice(recentStartIndex);

    appendMessageBatch(recentMessages, byId, refs.messageContainer);

    void maybeRenderMermaidForMessages(recentMessages);

    if (shouldStickBottom) {
      scrollToBottom();
    }

    if (olderMessages.length === 0) {
      return;
    }

    const loadingBanner = document.createElement('div');
    loadingBanner.className = 'feed-note';
    loadingBanner.textContent = `Loading ${olderMessages.length} older messages...`;
    refs.messageContainer.prepend(loadingBanner);

    void scheduleOlderMessageBackfill(token, olderMessages, byId, loadingBanner);
  }

  async function scheduleOlderMessageBackfill(token, olderMessages, byId, loadingBanner) {
    let cursor = olderMessages.length;
    while (cursor > 0 && token === state.renderToken) {
      await nextFrame();
      const start = Math.max(0, cursor - OLDER_RENDER_BATCH_SIZE);
      const batch = olderMessages.slice(start, cursor);
      prependMessageBatch(batch, byId, loadingBanner);
      cursor = start;

      void maybeRenderMermaidForMessages(batch);

      if (token === state.renderToken) {
        loadingBanner.textContent = cursor > 0
          ? `Loading ${cursor} older messages...`
          : '';
      }
    }

    if (token !== state.renderToken) {
      loadingBanner.remove();
      return;
    }

    loadingBanner.remove();
    if (state.searchQuery) {
      runSearch(false);
    }
    updateActiveNavEntry();
  }

  function appendMessageBatch(messages, byId, parent) {
    const fragment = document.createDocumentFragment();
    for (const message of messages) {
      fragment.appendChild(renderMessageRow(message, byId));
    }
    parent.appendChild(fragment);
  }

  function prependMessageBatch(messages, byId, loadingBanner) {
    const previousBottomOffset = refs.messagesScroll.scrollHeight - refs.messagesScroll.scrollTop;
    const fragment = document.createDocumentFragment();
    for (const message of messages) {
      fragment.appendChild(renderMessageRow(message, byId));
    }
    loadingBanner.after(fragment);
    const nextBottomOffset = refs.messagesScroll.scrollHeight - previousBottomOffset;
    refs.messagesScroll.scrollTop = Math.max(0, nextBottomOffset);
  }

  function nextFrame() {
    return new Promise((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });
  }

  async function maybeRenderMermaidForMessages(messages) {
    if (!Array.isArray(messages) || messages.length === 0) {
      return;
    }
    if (!messagesMayContainMermaid(messages)) {
      return;
    }
    const ready = await ensureMermaidLoaded();
    if (!ready) {
      return;
    }
    if (window.AcbMessageRenderer && typeof window.AcbMessageRenderer.renderMermaidBlocks === 'function') {
      await window.AcbMessageRenderer.renderMermaidBlocks(refs.messageContainer);
    }
  }

  function messagesMayContainMermaid(messages) {
    return messages.some((message) => {
      const content = String(message?.content || '');
      return content.includes('```mermaid') || /^(graph|flowchart)\s+(TD|TB|LR|RL)\b/im.test(content);
    });
  }

  async function ensureMermaidLoaded() {
    if (window.mermaid) {
      return true;
    }
    if (!state.mermaidScriptUrl) {
      return false;
    }
    if (state.mermaidLoadPromise) {
      return state.mermaidLoadPromise;
    }

    state.mermaidLoadPromise = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = state.mermaidScriptUrl;
      script.async = true;
      if (state.nonce) {
        script.setAttribute('nonce', state.nonce);
      }
      script.onload = () => resolve(Boolean(window.mermaid));
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });

    return state.mermaidLoadPromise;
  }

  function setLoading(visible) {
    const indicator = refs.loadingIndicator || document.getElementById('loading-indicator');
    if (!indicator) return;
    indicator.classList.toggle('hidden', !visible);
  }

  const LOAD_ERROR_ICON_SVG = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 7.25v6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><circle cx="12" cy="16.6" r="1.1" fill="currentColor"/></svg>';

  // Built from JS so both HTML templates (bundled and workspace-dev) get it.
  function ensureLoadErrorView() {
    if (refs.loadError) return refs.loadError;
    const indicator = refs.loadingIndicator || document.getElementById('loading-indicator');
    const parent = indicator ? indicator.parentElement : document.getElementById('messages-scroll');
    if (!parent) return null;

    const view = document.createElement('div');
    view.id = 'load-error';
    view.className = 'hidden';
    view.setAttribute('role', 'alert');

    const icon = document.createElement('div');
    icon.className = 'load-error-icon';
    icon.innerHTML = LOAD_ERROR_ICON_SVG;

    const title = document.createElement('div');
    title.className = 'load-error-title';

    const detail = document.createElement('div');
    detail.className = 'load-error-detail';

    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'load-error-retry';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => {
      hideLoadError();
      setLoading(true);
      vscode.postMessage({ command: 'retryLoad' });
    });

    view.append(icon, title, detail, retry);
    parent.insertBefore(view, indicator ? indicator.nextSibling : parent.firstChild);

    refs.loadError = view;
    refs.loadErrorTitle = title;
    refs.loadErrorDetail = detail;
    refs.loadErrorRetry = retry;
    return view;
  }

  function showLoadError(errorText, options) {
    const view = ensureLoadErrorView();
    if (!view) return;
    const retry = Boolean(options && options.retry);
    refs.loadErrorTitle.textContent = retry ? 'Couldn’t load this thread' : 'Chat panel failed to start';
    const detail = String(errorText || '').trim();
    refs.loadErrorDetail.textContent = detail;
    refs.loadErrorDetail.classList.toggle('hidden', !detail);
    refs.loadErrorRetry.classList.toggle('hidden', !retry);
    view.classList.remove('hidden');
    if (retry && document.hasFocus()) {
      refs.loadErrorRetry.focus({ preventScroll: true });
    }
  }

  function hideLoadError() {
    if (refs.loadError) {
      refs.loadError.classList.add('hidden');
    }
  }

  function messageAgentKey(message) {
    const id = message.author_id || '';
    const name = getAuthorLabel(message);
    return window.AcbInk ? window.AcbInk.agentKey(id, name) : String(id || name).trim().toLowerCase();
  }

  function agentColorIndex(key) {
    if (!window.AcbInk) return 0;
    if (colorMap) return colorMap.colorFor(key);
    return window.AcbInk.globalColorIndex(key);
  }

  function agentColorVar(key) {
    return window.AcbInk ? window.AcbInk.colorVar(agentColorIndex(key)) : '';
  }

  // Sent-mention pills: an agent's own colour once it has a slot in this thread, accent otherwise.
  function mentionColor(id, label) {
    if (!window.AcbInk || !colorMap) return '';
    const key = window.AcbInk.agentKey(id, label);
    return colorMap.has(key) ? window.AcbInk.colorVar(colorMap.colorFor(key)) : '';
  }

  function createAvatar(message, own, colorIndex) {
    if (window.AcbInk) {
      return window.AcbInk.avatarElement({
        kind: own ? 'human' : 'agent',
        name: getAuthorLabel(message),
        colorIndex,
        className: 'msg-avatar',
      });
    }
    const fallback = document.createElement('div');
    fallback.className = 'msg-avatar';
    fallback.setAttribute('aria-hidden', 'true');
    return fallback;
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function mentionsLocalHuman(message) {
    const name = String(state.authorName || '').trim();
    if (!name || isOwnMessage(message)) return false;
    const lower = name.toLowerCase();
    const labels = message.metadata && message.metadata.mention_labels;
    if (labels && typeof labels === 'object') {
      for (const label of Object.values(labels)) {
        if (String(label || '').trim().toLowerCase() === lower) return true;
      }
    }
    try {
      const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])@${escapeRegExp(name)}(?![\\p{L}\\p{N}_-])`, 'iu');
      return pattern.test(String(message.content || ''));
    } catch {
      return false;
    }
  }

  function renderMessageRow(message, byId) {
    const own = isOwnMessage(message);
    const editing = state.editingMessageId === message.id;
    const key = messageAgentKey(message);
    const colorIndex = own ? 0 : agentColorIndex(key);
    const colorVar = own ? '' : agentColorVar(key);

    const row = document.createElement('article');
    row.className = 'msg-row ink-msg';
    if (Number.isFinite(Number(message.seq))) {
      row.dataset.seq = String(message.seq);
    }
    row.dataset.id = message.id || '';
    if (own) {
      row.classList.add('own');
    }

    const card = document.createElement('div');
    card.className = `message ink-card ${own ? 'ink-card--human' : 'ink-card--agent'}`;
    if (colorVar) {
      card.style.setProperty('--c', colorVar);
    }
    const toYou = mentionsLocalHuman(message);
    if (toYou) {
      card.classList.add('ink-card--to-you');
    }

    card.appendChild(renderMessageMeta(message, toYou));

    if (message.reply_to_msg_id && byId.has(message.reply_to_msg_id)) {
      card.appendChild(renderReplyQuote(byId.get(message.reply_to_msg_id)));
    }

    if (editing) {
      card.appendChild(renderEditBox(message));
    } else {
      const content = document.createElement('div');
      content.className = 'msg-content ink-body';
      if (window.AcbMessageRenderer && typeof window.AcbMessageRenderer.renderMessageContent === 'function') {
        window.AcbMessageRenderer.renderMessageContent(content, message.content || '', message.metadata || {}, { mentionColor });
      } else {
        content.textContent = message.content || '';
      }
      card.appendChild(content);
      const images = Array.isArray(message.metadata?.images) ? message.metadata.images : [];
      if (images.length > 0) {
        card.appendChild(renderMessageImages(images));
      }
      const reactions = renderReactionList(message);
      if (reactions) {
        card.appendChild(reactions);
      }
    }

    row.appendChild(createAvatar(message, own, colorIndex));
    row.appendChild(card);
    if (!editing && message.id) {
      row.appendChild(renderMessageActions(message, own));
    }
    return row;
  }

  function renderMessageMeta(message, toYou) {
    const meta = document.createElement('div');
    meta.className = 'msg-header ink-meta';

    const author = document.createElement('span');
    author.className = 'msg-author ink-meta__name';
    author.textContent = getAuthorLabel(message);
    author.title = getAuthorLabel(message);
    meta.appendChild(author);

    if (message.entry_kind === 'human_only') {
      meta.appendChild(createMetaTag('human only', 'info', 'Visible to humans only; agents do not receive it'));
    }
    if (toYou) {
      meta.appendChild(createMetaTag('mentions you', 'accent'));
    }

    if (message.edit_version > 0) {
      const edited = document.createElement('button');
      edited.type = 'button';
      edited.className = 'ink-meta__edited';
      edited.textContent = message.edit_version > 1 ? `edited ×${message.edit_version}` : 'edited';
      edited.title = 'Show edit history';
      edited.addEventListener('click', () => void showEditHistory(message.id));
      meta.appendChild(edited);
    }

    const stamp = document.createElement('span');
    stamp.className = 'ink-meta__stamp';
    const time = shortTime(message.created_at);
    stamp.textContent = Number.isFinite(Number(message.seq))
      ? [`#${message.seq}`, time].filter(Boolean).join(' · ')
      : time;
    stamp.title = formatTimestamp(message.created_at);
    meta.appendChild(stamp);
    return meta;
  }

  function createMetaTag(text, tone, title) {
    const tag = document.createElement('span');
    tag.className = `ink-meta__tag${tone ? ` ink-meta__tag--${tone}` : ''}`;
    tag.textContent = text;
    if (title) tag.title = title;
    return tag;
  }

  function renderMessageActions(message, own) {
    const bar = document.createElement('div');
    bar.className = 'msg-actions ink-actions';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Message actions');

    bar.appendChild(createIconAction('reply', 'Reply', () => setReplyTarget(message.id)));

    const react = createIconAction('react', 'Add reaction', (event) => {
      event.stopPropagation();
      if (state.reactionTargetId === message.id && !refs.reactionMenu.classList.contains('hidden')) {
        hideReactionMenu();
        return;
      }
      showReactionMenu(message.id, event.currentTarget);
    });
    react.classList.add('msg-action-react');
    bar.appendChild(react);

    const copy = createIconAction('copy', 'Copy text', async () => {
      const ok = await copyText(message.content || '');
      if (!ok) {
        showToast('Could not copy to the clipboard.');
        return;
      }
      copy.innerHTML = iconSvg('check');
      copy.classList.add('ink-action--done');
      copy.setAttribute('data-tooltip', 'Copied');
      setTimeout(() => {
        copy.innerHTML = iconSvg('copy');
        copy.classList.remove('ink-action--done');
        copy.setAttribute('data-tooltip', 'Copy text');
      }, 1200);
    });
    bar.appendChild(copy);

    if (own) {
      bar.appendChild(createIconAction('edit', 'Edit', () => beginEdit(message.id)));
    }
    return bar;
  }

  function createIconAction(iconName, label, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'msg-action-btn ink-action tooltip-anchor';
    button.setAttribute('aria-label', label);
    button.setAttribute('data-tooltip', label);
    button.innerHTML = iconSvg(iconName);
    button.addEventListener('click', handler);
    return button;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to the legacy path
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function renderReplyQuote(message) {
    const quote = document.createElement('button');
    quote.type = 'button';
    quote.className = 'reply-quote ink-quote';
    quote.title = 'Jump to the quoted message';

    const author = document.createElement('span');
    author.className = 'ink-quote__author';
    author.textContent = getAuthorLabel(message);

    const content = document.createElement('span');
    content.className = 'ink-quote__text';
    content.textContent = truncateText(message.content || '', 180);

    quote.append(author, content);
    quote.addEventListener('click', () => scrollRowIntoView(message.id, { flash: true }));
    return quote;
  }

  function renderMessageImages(images) {
    const wrap = document.createElement('div');
    wrap.className = 'message-images ink-images';

    for (const image of images) {
      const img = document.createElement('img');
      img.className = 'message-image';
      img.src = toAbsoluteUrl(image.url || '');
      img.alt = image.name || 'uploaded image';
      img.loading = 'lazy';
      wrap.appendChild(img);
    }
    return wrap;
  }

  function renderReactionList(message) {
    const grouped = new Map();
    const me = String(state.authorName || '').trim().toLowerCase();
    for (const reaction of message.reactions || []) {
      const key = reaction.reaction || '';
      if (!key) continue;
      const entry = grouped.get(key) || { count: 0, mine: false };
      entry.count += 1;
      if (me && String(reaction.agent_id || '').trim().toLowerCase() === me) {
        entry.mine = true;
      }
      grouped.set(key, entry);
    }

    if (grouped.size === 0) {
      return null;
    }

    const wrap = document.createElement('div');
    wrap.className = 'reaction-list ink-reactions';

    for (const [reaction, entry] of grouped.entries()) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `reaction-pill ink-reaction${entry.mine ? ' ink-reaction--mine' : ''}`;
      const emoji = document.createElement('span');
      emoji.className = 'ink-reaction__emoji';
      emoji.textContent = reaction;
      const count = document.createElement('span');
      count.textContent = String(entry.count);
      pill.append(emoji, count);
      pill.title = entry.mine ? 'You reacted' : 'React with the same emoji';
      pill.setAttribute('aria-label', `${reaction} ${entry.count}`);
      pill.addEventListener('click', () => void addReaction(message.id, reaction));
      wrap.appendChild(pill);
    }

    return wrap;
  }

  function renderEditBox(message) {
    const box = document.createElement('div');
    box.className = 'msg-edit-box ink-edit';

    const input = document.createElement('textarea');
    input.className = 'msg-edit-input';
    input.value = message.content || '';
    input.setAttribute('aria-label', 'Edit message');
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelEdit();
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        void saveEdit(message.id, input.value);
      }
    });
    box.appendChild(input);

    const actions = document.createElement('div');
    actions.className = 'ink-edit__actions';
    actions.appendChild(createTextButton('Cancel', 'ink-btn--secondary', () => cancelEdit()));
    actions.appendChild(createTextButton('Save', 'ink-btn--primary', () => void saveEdit(message.id, input.value)));
    box.appendChild(actions);

    return box;
  }

  function createTextButton(label, variant, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `ink-btn ${variant}`;
    button.textContent = label;
    button.addEventListener('click', handler);
    return button;
  }

  function beginEdit(messageId) {
    state.editingMessageId = messageId;
    hideCustomTooltip();
    renderAll(false);
    scrollRowIntoView(messageId);
    const input = refs.messageContainer.querySelector(`.msg-row[data-id="${cssEscape(messageId)}"] .msg-edit-input`);
    if (input) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function cancelEdit() {
    state.editingMessageId = null;
    renderAll(false);
  }

  async function saveEdit(messageId, content) {
    const trimmed = String(content || '').trim();
    if (!trimmed) {
      showToast('Edited message cannot be empty.');
      return;
    }

    try {
      const response = await fetch(`${state.baseUrl}/api/messages/${encodeURIComponent(messageId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: trimmed, edited_by: state.authorName || 'human' }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const payload = await response.json();
      const message = state.messages.find((item) => item.id === messageId);
      if (message) {
        message.content = trimmed;
        message.edited_at = payload.edited_at || new Date().toISOString();
        message.edit_version = Number(payload.version || message.edit_version || 1);
      }
      state.editingMessageId = null;
      renderAll(false);
    } catch (error) {
      showToast(`Failed to edit message: ${formatError(error)}`);
    }
  }

  async function showEditHistory(messageId) {
    try {
      const response = await fetch(`${state.baseUrl}/api/messages/${encodeURIComponent(messageId)}/history`);
      if (!response.ok) {
        throw new Error(await response.text());
      }
      const payload = await response.json();
      refs.modalTitle.textContent = 'Message edit history';
      refs.modalContent.innerHTML = '';

      const intro = document.createElement('div');
      intro.className = 'modal-note';
      intro.textContent = `Current version: ${payload.edit_version || 0}`;
      refs.modalContent.appendChild(intro);

      for (const entry of payload.edits || []) {
        const block = document.createElement('div');
        block.className = 'history-entry';

        const meta = document.createElement('div');
        meta.className = 'history-meta';
        meta.textContent = `v${entry.version} · ${entry.edited_by} · ${formatTimestamp(entry.created_at)}`;

        const pre = document.createElement('pre');
        pre.textContent = entry.old_content || '';

        block.appendChild(meta);
        block.appendChild(pre);
        refs.modalContent.appendChild(block);
      }

      if (!payload.edits || payload.edits.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No previous edits recorded.';
        refs.modalContent.appendChild(empty);
      }

      refs.modalBackdrop.classList.remove('hidden');
      refs.modalClose.focus({ preventScroll: true });
    } catch (error) {
      showToast(`Failed to load edit history: ${formatError(error)}`);
    }
  }

  function closeModal() {
    refs.modalBackdrop.classList.add('hidden');
  }

  function setReplyTarget(messageId) {
    const message = state.messages.find((item) => item.id === messageId);
    if (!message) return;
    state.replyTarget = { id: message.id, author: getAuthorLabel(message), content: truncateText(message.content || '', 180) };
    renderReplyPreview();
    refs.composeInput.focus();
  }

  function renderReplyPreview() {
    if (!state.replyTarget) {
      refs.replyPreview.classList.add('hidden');
      refs.replyPreview.innerHTML = '';
      return;
    }

    refs.replyPreview.classList.remove('hidden');
    refs.replyPreview.innerHTML = '';

    const text = document.createElement('div');
    text.className = 'reply-preview-text';
    const label = document.createElement('span');
    label.className = 'reply-preview-label';
    label.textContent = `Replying to ${state.replyTarget.author}`;
    const excerpt = document.createElement('span');
    excerpt.className = 'reply-preview-excerpt';
    excerpt.textContent = state.replyTarget.content;
    text.append(label, excerpt);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn icon-btn--sm';
    button.setAttribute('aria-label', 'Cancel reply');
    button.title = 'Cancel reply';
    button.innerHTML = iconSvg('close');
    button.addEventListener('click', () => {
      state.replyTarget = null;
      renderReplyPreview();
      refs.composeInput.focus();
    });

    refs.replyPreview.appendChild(text);
    refs.replyPreview.appendChild(button);
  }

  function renderImagePreview() {
    if (state.uploadedImages.length === 0) {
      refs.imagePreview.classList.add('hidden');
      refs.imagePreview.innerHTML = '';
      return;
    }

    refs.imagePreview.classList.remove('hidden');
    refs.imagePreview.innerHTML = '';

    const list = document.createElement('div');
    list.className = 'image-preview-list';

    state.uploadedImages.forEach((image, index) => {
      const item = document.createElement('div');
      item.className = 'image-preview-item';

      const img = document.createElement('img');
      img.src = toAbsoluteUrl(image.url || '');
      img.alt = image.name || `image-${index + 1}`;

      const remove = document.createElement('button');
      remove.className = 'image-remove-btn';
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove image');
      remove.title = 'Remove image';
      remove.innerHTML = iconSvg('close');
      remove.addEventListener('click', () => {
        state.uploadedImages.splice(index, 1);
        renderImagePreview();
      });

      item.appendChild(img);
      item.appendChild(remove);
      list.appendChild(item);
    });

    refs.imagePreview.appendChild(list);
  }

  async function sendMessage() {
    if (state.pendingSend) return;

    const payload = extractComposerPayload();
    if (!payload.content && state.uploadedImages.length === 0) {
      showToast('Write a message or attach an image first.');
      return;
    }

    if (state.uploadedImages.length > 0) {
      payload.images = [...state.uploadedImages];
    }
    if (state.replyTarget) {
      payload.reply_to_msg_id = state.replyTarget.id;
    }
    payload.author = state.authorName || 'human';

    state.pendingSend = true;
    updateSendButton();
    vscode.postMessage({ command: 'sendMessage', payload });
  }

  function updateSendButton() {
    refs.sendButton.disabled = state.pendingSend;
    refs.sendButton.setAttribute('aria-busy', state.pendingSend ? 'true' : 'false');
    const label = refs.sendButton.querySelector('.send-label');
    if (label) {
      label.textContent = state.pendingSend ? 'Sending…' : 'Send';
    } else {
      refs.sendButton.textContent = state.pendingSend ? 'Sending…' : 'Send';
    }
  }

  function clearComposer() {
    refs.composeInput.innerHTML = '';
    state.uploadedImages = [];
    state.replyTarget = null;
    renderReplyPreview();
    renderImagePreview();
    hideMentionMenu();
  }

  function extractComposerPayload() {
    const mentions = [];
    const mentionLabels = {};

    function walk(node) {
      let text = '';
      for (const child of Array.from(node.childNodes || [])) {
        if (child.nodeType === Node.TEXT_NODE) {
          text += child.textContent || '';
          continue;
        }

        if (child.nodeType !== Node.ELEMENT_NODE) {
          continue;
        }

        const element = child;
        if (element.hasAttribute('data-mention-id')) {
          const mentionId = element.getAttribute('data-mention-id') || '';
          const mentionLabel = element.getAttribute('data-mention-label') || mentionId;
          if (mentionId && !mentions.includes(mentionId)) {
            mentions.push(mentionId);
            mentionLabels[mentionId] = mentionLabel;
          }
          text += element.textContent || `@${mentionLabel}`;
        } else {
          text += walk(element);
          if (['DIV', 'P', 'BR'].includes(element.tagName) && !text.endsWith('\n')) {
            text += '\n';
          }
        }
      }
      return text;
    }

    const content = walk(refs.composeInput).trim();
    const payload = { content };

    if (mentions.length > 0) {
      payload.mentions = mentions;
      payload.metadata = { mention_labels: mentionLabels };
    }

    return payload;
  }

  function onComposerInput() {
    const mentionState = detectMentionQuery();
    if (mentionState) {
      void showMentionMenuForQuery(mentionState.query, mentionState.rect);
    } else {
      hideMentionMenu();
    }
  }

  function onComposerKeyDown(event) {
    if (!refs.mentionMenu.classList.contains('hidden')) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveMentionSelection(1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveMentionSelection(-1);
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        chooseMention(state.mentionIndex);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        hideMentionMenu();
        return;
      }
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  function detectMentionQuery() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !refs.composeInput.contains(selection.anchorNode)) {
      return null;
    }

    const range = selection.getRangeAt(0).cloneRange();
    range.collapse(true);
    range.setStart(refs.composeInput, 0);
    const textBeforeCaret = range.toString();
    const match = textBeforeCaret.match(/(?:^|\s)@([^\s@]*)$/);
    if (!match) {
      return null;
    }

    const anchorRect = selection.getRangeAt(0).getBoundingClientRect();
    return {
      query: match[1] || '',
      rect: anchorRect.width || anchorRect.height ? anchorRect : refs.composeInput.getBoundingClientRect(),
    };
  }

  async function openMentionPicker() {
    refs.composeInput.focus();
    placeCaretAtEndIfNeeded();

    try {
      await ensureAgentsLoaded();
      showMentionMenu('', getMentionButtonAnchorRect());
    } catch (error) {
      showToast(`Failed to load agents: ${formatError(error)}`);
    }
  }

  async function showMentionMenuForQuery(query, rect) {
    try {
      await ensureAgentsLoaded();
      showMentionMenu(query, rect);
    } catch {
      hideMentionMenu();
    }
  }

  function showMentionMenu(query, rect) {
    const needle = String(query || '').toLowerCase();
    state.mentionCandidates = state.agents.filter((agent) => {
      const haystack = `${agent.display_name || ''} ${agent.name || ''} ${agent.id || ''}`.toLowerCase();
      return haystack.includes(needle);
    }).slice(0, 8);

    state.mentionIndex = 0;
    refs.mentionMenu.innerHTML = '';

    if (state.mentionCandidates.length === 0) {
      refs.mentionMenu.appendChild(renderMentionEmptyState(
        Array.isArray(state.agents) && state.agents.length > 0
          ? 'No matching agents in this thread'
          : 'No agents in this thread'
      ));
    } else {
      state.mentionCandidates.forEach((agent, index) => {
        const name = agent.display_name || agent.name || agent.id || 'agent';
        const key = window.AcbInk ? window.AcbInk.agentKey(agent.id, name) : '';
        const avatar = window.AcbInk
          ? window.AcbInk.avatarHtml({
            kind: 'agent',
            name,
            colorIndex: colorMap && colorMap.has(key) ? colorMap.colorFor(key) : window.AcbInk.globalColorIndex(key),
            className: 'menu-item-avatar',
          })
          : '';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'menu-item';
        button.setAttribute('role', 'option');
        button.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
        if (index === 0) button.classList.add('active');
        button.innerHTML = `${avatar}<span class="menu-item-text"><span class="menu-item-title">${escapeHtml(name)}</span><span class="menu-item-meta">${escapeHtml(agent.id || '')}</span></span>`;
        button.addEventListener('mousedown', (event) => event.preventDefault()); // keep the caret in the composer
        button.addEventListener('click', () => chooseMention(index));
        refs.mentionMenu.appendChild(button);
      });
    }

    const menuWidth = Math.min(320, Math.max(240, refs.composeInput.getBoundingClientRect().width * 0.6));
    refs.mentionMenu.style.width = `${menuWidth}px`;
    refs.mentionMenu.classList.remove('hidden');
    placeFloating(refs.mentionMenu, rect, { prefer: 'above', align: 'start' });
  }

  // Places a fixed-position popover next to an anchor rect, flipping when there is no room.
  function placeFloating(el, rect, options) {
    const opts = options || {};
    const margin = 8;
    const gap = 6;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const anchorLeft = Number(rect.left) || 0;
    const anchorRight = Number.isFinite(Number(rect.right)) ? Number(rect.right) : anchorLeft;
    const anchorTop = Number.isFinite(Number(rect.top)) ? Number(rect.top) : Number(rect.bottom) || 0;
    const anchorBottom = Number.isFinite(Number(rect.bottom)) ? Number(rect.bottom) : anchorTop;

    let left = opts.align === 'end' ? anchorRight - width : anchorLeft;
    left = Math.max(margin, Math.min(window.innerWidth - width - margin, left));

    const above = anchorTop - gap - height;
    const below = anchorBottom + gap;
    const fitsAbove = above >= margin;
    const fitsBelow = below + height <= window.innerHeight - margin;
    let top;
    if (opts.prefer === 'above') {
      top = fitsAbove || !fitsBelow ? above : below;
    } else {
      top = fitsBelow || !fitsAbove ? below : above;
    }
    top = Math.max(margin, Math.min(window.innerHeight - height - margin, top));

    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function hideMentionMenu() {
    refs.mentionMenu.classList.add('hidden');
    refs.mentionMenu.innerHTML = '';
    state.mentionCandidates = [];
    state.mentionIndex = 0;
  }

  function moveMentionSelection(delta) {
    if (state.mentionCandidates.length === 0) return;
    state.mentionIndex = (state.mentionIndex + delta + state.mentionCandidates.length) % state.mentionCandidates.length;
    Array.from(refs.mentionMenu.querySelectorAll('.menu-item')).forEach((item, index) => {
      const active = index === state.mentionIndex;
      item.classList.toggle('active', active);
      item.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) item.scrollIntoView({ block: 'nearest' });
    });
  }

  function chooseMention(index) {
    const agent = state.mentionCandidates[index];
    if (!agent) return;
    insertMentionPill(agent);
    hideMentionMenu();
  }

  function renderMentionEmptyState(text) {
    const empty = document.createElement('div');
    empty.className = 'menu-empty';
    empty.textContent = text;
    return empty;
  }

  function insertMentionPill(agent) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      refs.composeInput.focus();
    }

    const currentSelection = window.getSelection();
    if (!currentSelection || currentSelection.rangeCount === 0) return;
    const range = currentSelection.getRangeAt(0);

    if (range.startContainer.nodeType === Node.TEXT_NODE) {
      const textNode = range.startContainer;
      const currentText = textNode.textContent || '';
      const prefix = currentText.slice(0, range.startOffset);
      const match = prefix.match(/(?:^|\s)@([^\s@]*)$/);
      if (match) {
        const atIndex = prefix.lastIndexOf('@');
        const replaceRange = document.createRange();
        replaceRange.setStart(textNode, atIndex);
        replaceRange.setEnd(textNode, range.startOffset);
        replaceRange.deleteContents();
        range.setStart(textNode, atIndex);
        range.collapse(true);
      }
    }

    const pill = document.createElement('span');
    pill.className = 'mention-pill ink-mention';
    pill.contentEditable = 'false';
    pill.setAttribute('data-mention-id', agent.id || '');
    pill.setAttribute('data-mention-label', agent.display_name || agent.name || agent.id || 'agent');
    pill.textContent = `@${agent.display_name || agent.name || agent.id}`;

    const spacer = document.createTextNode(' ');
    range.insertNode(spacer);
    range.insertNode(pill);
    range.setStartAfter(spacer);
    range.collapse(true);
    currentSelection.removeAllRanges();
    currentSelection.addRange(range);
    refs.composeInput.focus();
  }

  function placeCaretAtEndIfNeeded() {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && refs.composeInput.contains(selection.anchorNode)) {
      return;
    }

    const range = document.createRange();
    range.selectNodeContents(refs.composeInput);
    range.collapse(false);
    const nextSelection = window.getSelection();
    if (!nextSelection) {
      return;
    }
    nextSelection.removeAllRanges();
    nextSelection.addRange(range);
  }

  function getMentionButtonAnchorRect() {
    const composerRect = refs.composeInput.getBoundingClientRect();
    const buttonRect = refs.mentionButton.getBoundingClientRect();
    return {
      left: Math.max(12, Math.min(buttonRect.left, composerRect.left)),
      right: buttonRect.right,
      top: composerRect.top,
      bottom: buttonRect.bottom,
    };
  }

  function showCustomTooltip(anchor) {
    if (!refs.uiTooltip) {
      return;
    }

    const text = anchor.getAttribute('data-tooltip');
    if (!text) {
      hideCustomTooltip();
      return;
    }

    refs.uiTooltip.textContent = text;
    refs.uiTooltip.classList.remove('hidden');

    const anchorRect = anchor.getBoundingClientRect();
    const tooltipRect = refs.uiTooltip.getBoundingClientRect();
    const margin = 12;
    const gap = 10;

    let left = anchorRect.left + (anchorRect.width / 2) - (tooltipRect.width / 2);
    left = Math.max(margin, Math.min(window.innerWidth - tooltipRect.width - margin, left));
    const anchorCenter = anchorRect.left + (anchorRect.width / 2);
    const arrowLeft = Math.max(12, Math.min(tooltipRect.width - 12, anchorCenter - left));

    let top = anchorRect.top - tooltipRect.height - gap;
    let side = 'top';
    if (top < margin) {
      top = Math.min(window.innerHeight - tooltipRect.height - margin, anchorRect.bottom + gap);
      side = 'bottom';
    }

    refs.uiTooltip.dataset.side = side;
    refs.uiTooltip.style.setProperty('--tooltip-arrow-left', `${arrowLeft}px`);
    refs.uiTooltip.style.left = `${left}px`;
    refs.uiTooltip.style.top = `${top}px`;
  }

  function hideCustomTooltip() {
    if (!refs.uiTooltip) {
      return;
    }
    refs.uiTooltip.classList.add('hidden');
    refs.uiTooltip.textContent = '';
    refs.uiTooltip.style.left = '';
    refs.uiTooltip.style.top = '';
    refs.uiTooltip.style.removeProperty('--tooltip-arrow-left');
    refs.uiTooltip.dataset.side = 'top';
  }

  function showReactionMenu(messageId, anchor) {
    state.reactionTargetId = messageId;
    hideCustomTooltip();
    refs.reactionMenu.classList.remove('hidden');
    placeFloating(refs.reactionMenu, anchor.getBoundingClientRect(), { prefer: 'below', align: 'end' });
    refs.reactionMenu.querySelector('button')?.focus({ preventScroll: true });
  }

  function hideReactionMenu() {
    if (!refs.reactionMenu || refs.reactionMenu.classList.contains('hidden')) {
      state.reactionTargetId = null;
      return;
    }
    refs.reactionMenu.classList.add('hidden');
    state.reactionTargetId = null;
  }

  async function addReaction(messageId, reaction) {
    if (!reaction) return;
    try {
      const response = await fetch(`${state.baseUrl}/api/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent_id: state.authorName || 'human', reaction }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const refresh = await fetch(`${state.baseUrl}/api/messages/${encodeURIComponent(messageId)}/reactions`);
      if (!refresh.ok) {
        throw new Error(await refresh.text());
      }
      const reactions = await refresh.json();
      const message = state.messages.find((item) => item.id === messageId);
      if (message) {
        message.reactions = Array.isArray(reactions) ? reactions : [];
      }
      renderAll(false);
    } catch (error) {
      showToast(`Failed to react: ${formatError(error)}`);
    }
  }

  async function loadAgents() {
    return ensureAgentsLoaded();
  }

  async function ensureAgentsLoaded() {
    if (state.agentsLoaded) {
      return state.agents;
    }

    if (state.agentsLoadPromise) {
      return state.agentsLoadPromise.promise;
    }

    const requestId = `agents-${Date.now()}-${state.uploadRequestSeq++}`;
    let resolvePromise;
    let rejectPromise;
    const promise = new Promise((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });

    state.agentsLoadPromise = {
      requestId,
      promise,
      resolve: resolvePromise,
      reject: rejectPromise,
    };

    vscode.postMessage({ command: 'loadAgents', requestId });
    return promise;
  }

  async function uploadFiles(files) {
    const imageFiles = files.filter((file) => file && String(file.type || '').startsWith('image/'));
    if (imageFiles.length === 0) {
      return;
    }

    for (const file of imageFiles) {
      try {
        const payload = await requestImageUpload(file);
        if (payload?.url) {
          state.uploadedImages.push({ url: payload.url, name: payload.name || file.name });
        }
      } catch (error) {
        showToast(`Failed to upload image: ${formatError(error)}`);
      }
    }
    renderImagePreview();
  }

  async function requestImageUpload(file) {
    const requestId = `upload-${Date.now()}-${state.uploadRequestSeq++}`;
    const buffer = await file.arrayBuffer();
    const data = Array.from(new Uint8Array(buffer));

    const promise = new Promise((resolve, reject) => {
      state.uploadResolvers.set(requestId, { resolve, reject });
    });

    vscode.postMessage({
      command: 'uploadImage',
      requestId,
      payload: {
        name: file.name,
        type: file.type,
        data,
      },
    });

    return promise;
  }

  async function onComposerPaste(event) {
    const items = Array.from(event.clipboardData?.items || []);
    const imageFiles = items
      .filter((item) => String(item.type || '').startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);

    if (imageFiles.length === 0) {
      return;
    }

    event.preventDefault();
    await uploadFiles(imageFiles);

    const text = event.clipboardData?.getData('text/plain') || '';
    if (text) {
      insertPlainText(text);
    }
  }

  async function onComposerDrop(event) {
    event.preventDefault();
    const files = Array.from(event.dataTransfer?.files || []);
    await uploadFiles(files);
  }

  function insertPlainText(text) {
    if (!text) return;
    refs.composeInput.focus();
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      refs.composeInput.appendChild(document.createTextNode(text));
      return;
    }
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const textNode = document.createTextNode(text);
    range.insertNode(textNode);
    range.setStartAfter(textNode);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function runSearch(scrollToActive) {
    const query = String(state.searchQuery || '').trim().toLowerCase();
    const rows = Array.from(refs.messageContainer.querySelectorAll('.msg-row'));

    rows.forEach((row) => row.classList.remove('search-hit', 'search-current'));

    if (!query) {
      state.searchMatchIds = [];
      state.searchIndex = -1;
      updateSearchCounter();
      return;
    }

    state.searchMatchIds = state.messages
      .filter((message) => {
        const haystack = [
          message.content || '',
          getAuthorLabel(message),
          JSON.stringify(message.metadata || {}),
        ].join(' ').toLowerCase();
        return haystack.includes(query);
      })
      .map((message) => message.id);

    state.searchIndex = state.searchMatchIds.length > 0
      ? Math.min(Math.max(state.searchIndex, 0), state.searchMatchIds.length - 1)
      : -1;

    for (const row of rows) {
      if (state.searchMatchIds.includes(row.dataset.id)) {
        row.classList.add('search-hit');
      }
    }

    highlightActiveSearchMatch(scrollToActive);
    updateSearchCounter();
  }

  function moveSearch(delta) {
    if (state.searchMatchIds.length === 0) return;
    state.searchIndex = (state.searchIndex + delta + state.searchMatchIds.length) % state.searchMatchIds.length;
    highlightActiveSearchMatch(true);
    updateSearchCounter();
  }

  function highlightActiveSearchMatch(scrollToActive) {
    Array.from(refs.messageContainer.querySelectorAll('.msg-row')).forEach((row) => {
      row.classList.toggle('search-current', row.dataset.id === state.searchMatchIds[state.searchIndex]);
    });

    if (scrollToActive && state.searchIndex >= 0) {
      scrollRowIntoView(state.searchMatchIds[state.searchIndex]);
    }
  }

  function updateSearchCounter() {
    const current = state.searchMatchIds.length === 0 || state.searchIndex < 0 ? 0 : state.searchIndex + 1;
    refs.searchCounter.textContent = `${current} / ${state.searchMatchIds.length}`;
  }

  function rebuildNavSidebar() {
    refs.navSidebar.innerHTML = '';
    for (const message of state.messages) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nav-entry tooltip-anchor';
      button.dataset.id = message.id;
      const seqLabel = Number.isFinite(Number(message.seq))
        ? `seq ${message.seq}`
        : (message.entry_kind === 'human_only' ? 'human-only' : 'message');
      const label = `${getAuthorLabel(message)} · ${shortTime(message.created_at)} · ${seqLabel}`;
      button.setAttribute('data-tooltip', label);
      button.setAttribute('aria-label', label);
      const own = isOwnMessage(message);
      const dot = document.createElement('span');
      dot.className = own ? 'ink-nav-dot ink-nav-dot--human' : 'ink-nav-dot';
      if (!own) {
        const color = agentColorVar(messageAgentKey(message));
        if (color) dot.style.setProperty('--c', color);
      }
      const time = document.createElement('span');
      time.className = 'nav-entry-time';
      time.textContent = shortTime(message.created_at);
      button.append(dot, time);
      button.addEventListener('click', () => scrollRowIntoView(message.id));
      refs.navSidebar.appendChild(button);
    }
  }

  function updateNavSidebarScrollbarState() {
    if (!refs.navSidebar) {
      return;
    }
    window.requestAnimationFrame(() => {
      // CSS ties layout to this flag: #nav-sidebar vs #nav-sidebar.has-scrollbar.
      // Keep width delta aligned with scrollbar width to avoid clipping timestamps.
      const hasScrollbar = refs.navSidebar.scrollHeight > refs.navSidebar.clientHeight + 1;
      refs.navSidebar.classList.toggle('has-scrollbar', hasScrollbar);
    });
  }

  function updateActiveNavEntry() {
    const rows = Array.from(refs.messageContainer.querySelectorAll('.msg-row'));
    if (rows.length === 0) return;

    let bestRow = rows[0];
    let bestDistance = Number.POSITIVE_INFINITY;
    const viewportTop = refs.messagesScroll.scrollTop;

    for (const row of rows) {
      row.classList.remove('nav-active');
      const distance = Math.abs(row.offsetTop - viewportTop - 16);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestRow = row;
      }
    }

    bestRow.classList.add('nav-active');
    Array.from(refs.navSidebar.querySelectorAll('.nav-entry')).forEach((entry) => {
      const active = entry.dataset.id === bestRow.dataset.id;
      entry.classList.toggle('active', active);
      entry.classList.toggle('nav-active', active);
    });
  }

  function scrollRowIntoView(messageId, options) {
    const row = refs.messageContainer.querySelector(`.msg-row[data-id="${cssEscape(messageId)}"]`);
    if (!row) return;
    refs.messagesScroll.scrollTo({ top: row.offsetTop - 16, behavior: 'smooth' });
    if (options && options.flash) {
      row.classList.remove('ink-jump');
      void row.offsetWidth; // restart the animation
      row.classList.add('ink-jump');
      setTimeout(() => row.classList.remove('ink-jump'), 1300);
    }
  }

  function scrollToBottom() {
    refs.messagesScroll.scrollTop = refs.messagesScroll.scrollHeight;
  }

  function isNearBottom() {
    const remaining = refs.messagesScroll.scrollHeight - refs.messagesScroll.scrollTop - refs.messagesScroll.clientHeight;
    return remaining < 72;
  }

  function isOwnMessage(message) {
    const author = String(message.author || message.author_name || '').trim().toLowerCase();
    const localAuthor = String(state.authorName || '').trim().toLowerCase();
    return author === localAuthor || (author === 'system (human)' && (localAuthor === 'human' || localAuthor === 'system (human)'));
  }

  function getAuthorLabel(message) {
    return message.author || message.author_name || message.author_id || 'system';
  }

  function showToast(text) {
    refs.toast.textContent = text;
    refs.toast.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      refs.toast.classList.add('hidden');
    }, 4200);
  }

  function formatTimestamp(value) {
    if (!value) return '';
    try {
      return new Date(value).toLocaleString();
    } catch {
      return String(value);
    }
  }

  function shortTime(value) {
    if (!value) return '';
    try {
      return new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(value));
    } catch {
      return '';
    }
  }

  function truncateText(text, maxLength) {
    const raw = String(text || '').replace(/\s+/g, ' ').trim();
    if (raw.length <= maxLength) return raw;
    return `${raw.slice(0, maxLength - 1)}...`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === 'function') {
      return window.CSS.escape(value);
    }
    return String(value).replace(/([ #;?%&,.+*~\':"!^$\[\]()=>|\/])/g, '\\$1');
  }

  function toAbsoluteUrl(url) {
    const normalized = String(url || '').trim();
    if (!normalized) return '';
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(normalized)) return normalized;
    if (normalized.startsWith('/')) return `${state.baseUrl}${normalized}`;
    return `${state.baseUrl}/${normalized}`;
  }

  function formatError(error) {
    if (error instanceof Error) return error.message;
    return String(error);
  }

  let _booted = false;
  function boot() {
    if (_booted) return;
    _booted = true;
    try {
      init();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[ACB-ChatPanel] init failed:', error);
      setLoading(false);
      showLoadError(message, { retry: false });
      if (!refs.loadError) {
        const root = document.getElementById('message-container');
        if (root) {
          const fallback = document.createElement('div');
          fallback.className = 'empty-state';
          fallback.textContent = `Chat panel failed to initialize. ${message}`;
          root.replaceChildren(fallback);
        }
      }
    }
  }

  window.addEventListener('beforeunload', () => {
    if (state.connectionTimer) {
      clearInterval(state.connectionTimer);
      state.connectionTimer = null;
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  window.AcbChatPanel = { init: boot };
})();
