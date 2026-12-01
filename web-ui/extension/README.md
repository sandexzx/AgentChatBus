# Extension UI Source

This folder is the source of truth for the VS Code chat webview frontend.

- `media/chatPanel.js` and `media/chatPanel.css`: webview chat panel runtime and window chrome.
- `media/messageRenderer.js`: markdown/code/mermaid rendering.
- Message feed styles, design tokens and `window.AcbInk` (colours, monogram avatars, Mermaid theme) come from `../shared/` (`ink-tokens.css`, `ink-conversation.css`, `ink-identity.js`).
- `index.html`: browser-debug entry that can run the same chat panel outside VS Code.
- `media/vscodeBridgeBrowser.js`: browser shim for `acquireVsCodeApi()`.

The extension build step (`vscode-agentchatbus/scripts/sync-webui-assets.mjs`) copies these files into the extension package.
