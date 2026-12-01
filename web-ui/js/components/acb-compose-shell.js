(function registerAcbComposeShell() {
  class AcbComposeShell extends HTMLElement {
    constructor() {
      super();
      this.uploadedImages = [];
    }

    connectedCallback() {
      if (this.childElementCount > 0) return;

      this.innerHTML = `
        <div id="compose" class="ink-compose">
          <div id="mentions-bar" class="ink-compose__mentions" style="display:none;">
            <span id="mentioned-agents"></span>
            <button type="button" class="ink-compose__clear-mentions" onclick="clearMentions()" aria-label="Clear mentions" title="Clear mentions">
              <svg class="ink-icon" width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </button>
          </div>
          <div id="image-preview" class="ink-compose__images" style="display:none;"></div>
          <div id="compose-input" contenteditable="true" placeholder="Message the thread — type @ or click an agent below to mention"></div>
          <div class="ink-compose__bar">
            <label id="compose-author-wrap" class="ink-compose__as" title="Human display name">
              <svg class="ink-icon" width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>
              <span class="ink-compose__as-prefix">as</span>
              <input id="compose-author" type="text" value="human" placeholder="name" aria-label="Display name" />
            </label>
            <span class="ink-compose__spacer"></span>
            <span class="ink-compose__kbd">Enter ↵ · Shift+Enter newline</span>
            <button id="btn-send" type="button" title="Send message" aria-label="Send">
              <svg class="ink-icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
              <span>Send</span>
            </button>
          </div>
        </div>`;

      // Persistance du nom via localStorage
      const authorInput = this.querySelector('#compose-author');
      if (authorInput) {
        const savedName = localStorage.getItem('acb-human-name');
        if (savedName) authorInput.value = savedName;
        authorInput.addEventListener('input', () => {
          const val = authorInput.value.trim();
          if (val) localStorage.setItem('acb-human-name', val);
        });
      }

      const input = this.querySelector('#compose-input');
      if (input) {
        input.addEventListener('keydown', (e) => {
          if (typeof window.handleKey === 'function') window.handleKey(e);
        });
        input.addEventListener('input', () => this.updateMentions());
        input.addEventListener('paste', (e) => this.handlePaste(e));
        input.addEventListener('drop', (e) => this.handleDrop(e));
        input.addEventListener('dragover', (e) => e.preventDefault());
      }

      const sendButton = this.querySelector('#btn-send');
      if (sendButton) {
        sendButton.addEventListener('click', async () => {
          if (typeof window.sendMessage === 'function') {
            await window.sendMessage();
          }
        });
      }
    }

    extractMentions() {
      const input = document.getElementById("compose-input");
      if (!input) return [];
      
      const mentions = [];
      for (const child of input.childNodes) {
        if (child.nodeType === 1 && child.getAttribute && child.getAttribute('data-mention-id')) {
          const label = child.getAttribute('data-mention-label') || child.getAttribute('data-mention-id').slice(0, 8);
          mentions.push(label);
        }
      }
      return mentions;
    }

    updateMentions() {
      const mentions = this.extractMentions();

      const bar = document.getElementById("mentions-bar");
      const agentsEl = document.getElementById("mentioned-agents");
      if (!bar || !agentsEl) return;

      if (mentions.length > 0) {
        bar.style.display = 'block';
        agentsEl.textContent = `Mentioning: ${mentions.join(', ')}`;
      } else {
        bar.style.display = 'none';
      }
    }

    async handlePaste(e) {
      const clipboard = e.clipboardData;
      const items = clipboard?.items;
      if (!items || items.length === 0) return;

      const imageFiles = [];
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }

      // Only intercept when images exist; otherwise keep native text paste behavior.
      if (imageFiles.length === 0) {
        return;
      }

      e.preventDefault();

      for (const file of imageFiles) {
        await this.uploadImage(file);
      }

      // For mixed clipboard content, keep text by inserting plain text manually.
      const text = clipboard.getData('text/plain');
      if (text) {
        this.insertTextAtCursor(text);
      }
    }

    insertTextAtCursor(text) {
      const input = this.querySelector('#compose-input');
      if (!input || !text) return;

      input.focus();
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) {
        input.appendChild(document.createTextNode(text));
        return;
      }

      const range = selection.getRangeAt(0);
      range.deleteContents();
      const textNode = document.createTextNode(text);
      range.insertNode(textNode);

      // Move caret to after inserted text.
      range.setStartAfter(textNode);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    handleDrop(e) {
      e.preventDefault();
      const files = e.dataTransfer?.files;
      if (!files) return;

      for (const file of files) {
        if (file.type.startsWith('image/')) {
          this.uploadImage(file);
        }
      }
    }

    async uploadImage(file) {
      const formData = new FormData();
      formData.append('file', file);

      try {
        console.log(`[Upload] Starting upload of ${file.name} (${file.size} bytes, type: ${file.type})`);
        const response = await fetch('/api/upload/image', { method: 'POST', body: formData });
        
        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Upload failed with ${response.status}: ${errorText}`);
        }
        
        const data = await response.json();
        console.log(`[Upload] Success: ${JSON.stringify(data)}`);
        const imageUrl = data.url;

        this.uploadedImages.push({ url: imageUrl, name: file.name });
        console.log(`[Upload] Image added to preview. Total images: ${this.uploadedImages.length}`);
        this.renderImagePreview();
      } catch (err) {
        console.error('[Upload] Image upload error:', err);
        alert(`Failed to upload image: ${err.message}`);
      }
    }

    renderImagePreview() {
      const preview = document.getElementById("image-preview");
      if (!preview) return;

      if (this.uploadedImages.length === 0) {
        preview.style.display = 'none';
        return;
      }

      preview.style.display = 'flex';
      preview.innerHTML = this.uploadedImages.map((img, i) => `
        <div style="position: relative; display: inline-block;">
          <img src="${img.url}" style="max-width: 80px; max-height: 80px; border-radius: 4px; object-fit: cover;" />
          <button type="button" onclick="removeImage(${i})" style="position: absolute; top: -8px; right: -8px; width: 20px; height: 20px; border-radius: 50%; background: #ff4444; color: white; border: none; cursor: pointer; font-size: 12px;">×</button>
        </div>
      `).join('');
  }

  }

  window.clearMentions = function () {
    const acb = document.querySelector('acb-compose-shell');
    if (acb) {
      const input = acb.querySelector('#compose-input');
      if (input) {
        for (const child of input.childNodes) {
          if (child.nodeType === 1 && child.getAttribute && child.getAttribute('data-mention-id')) {
            child.remove();
          }
        }
        if (acb.updateMentions) acb.updateMentions();
      }
    }
  };

  window.removeImage = function(index) {
    const acb = document.querySelector('acb-compose-shell');
    if (acb && acb.uploadedImages) {
      acb.uploadedImages.splice(index, 1);
      acb.renderImagePreview();
    }
  };

  document.addEventListener('click', (e) => {
    const row = e.target.closest('acb-agent-status-item');
    if (row && row.dataset.agentId) {
      const acb = document.querySelector('acb-compose-shell');
      if (acb) {
        const input = acb.querySelector('#compose-input');
        if (input) {
          const agentId = row.dataset.agentId;
          const agentLabel = row.dataset.agentLabel || agentId.slice(0, 8);

          const mentionSpan = document.createElement('span');
          mentionSpan.setAttribute('data-mention-id', agentId);
          mentionSpan.setAttribute('data-mention-label', agentLabel);
          mentionSpan.className = 'ink-mention ink-compose__mention-pill';
          mentionSpan.contentEditable = 'false';
          mentionSpan.textContent = `@${agentLabel}`;

          input.appendChild(mentionSpan);
          input.appendChild(document.createTextNode(' '));
          input.focus();

          if (acb.updateMentions) acb.updateMentions();
        }
      }
    }
  }, true);

  if (!customElements.get('acb-compose-shell')) {
    customElements.define('acb-compose-shell', AcbComposeShell);
  }
})();
