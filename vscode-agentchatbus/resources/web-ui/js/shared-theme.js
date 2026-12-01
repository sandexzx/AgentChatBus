(function () {
  function setTheme() {
    const effectiveTheme = "dark";
    document.body.setAttribute("data-theme", effectiveTheme);
    try {
      localStorage.setItem("agentchatbus-theme", effectiveTheme);
    } catch {
      /* ignore storage errors */
    }
    if (window.AcbMessageRenderer && window.AcbMessageRenderer.reRenderAllMermaidBlocks) {
      window.AcbMessageRenderer.reRenderAllMermaidBlocks();
    }
  }

  function applySavedTheme() {
    setTheme();
  }

  function toggleTheme() {
    setTheme();
  }

  window.AcbTheme = {
    applySavedTheme,
    setTheme,
    toggleTheme,
  };
})();
