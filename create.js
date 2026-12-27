(async () => {
  const ICON_STYLE_ID = "jpsks-icon-styles";

  // Clean up any stale state from a previous injection in this frame
  if (typeof window.__jpsksCleanup === "function") {
    window.__jpsksCleanup(false);
  }

  const entries = new Map();

  const updateOverlayState = (entry) => {
    const isInPiP = Boolean(entry.video) && entry.video === document.pictureInPictureElement;
    entry.overlay.classList.toggle('jpsks__reel-in', isInPiP);
  };

  const unbindVideo = (entry) => {
    if (!entry.video) {
      return;
    }
    entry.video.removeEventListener("enterpictureinpicture", entry.onPiPChange);
    entry.video.removeEventListener("leavepictureinpicture", entry.onPiPChange);
    entry.video = null;
  };

  const bindVideo = (entry, video) => {
    unbindVideo(entry);
    entry.video = video;
    entry.video.addEventListener("enterpictureinpicture", entry.onPiPChange);
    entry.video.addEventListener("leavepictureinpicture", entry.onPiPChange);
    updateOverlayState(entry);
  };

  const removeEntry = (entry) => {
    entries.delete(entry.parent);
    unbindVideo(entry);
    if (entry.parent && "jpsksPrevPosition" in entry.parent.dataset) {
      entry.parent.style.position = entry.parent.dataset.jpsksPrevPosition;
      delete entry.parent.dataset.jpsksPrevPosition;
    }
    // Detached cards can be reused by a virtualized feed.
    entry.overlay.remove();
  };

  const handleTogglePiP = async (event, entry) => {
    event.preventDefault();
    event.stopPropagation();

    // If an SPA replaced the <video> inside the same container, re-bind to the new one
    if (entry.video?.parentElement !== entry.parent) {
      const replacement = entry.parent.querySelector(":scope > video");
      if (!replacement) {
        return;
      }
      bindVideo(entry, replacement);
    }

    const video = entry.video;
    try {
      if (video !== document.pictureInPictureElement) {
        if (video.disablePictureInPicture) {
          video.disablePictureInPicture = false;
        }
        await video.requestPictureInPicture();
      } else {
        await document.exitPictureInPicture();
      }
    } catch (error) {
      // Expected if video metadata is not loaded yet or PiP is disallowed
    } finally {
      entries.forEach(updateOverlayState);
    }
  };

  const addVideo = (video) => {
    const parent = video.parentElement;
    if (!parent || entries.has(parent)) {
      return;
    }

    // Skip hidden/zero-sized videos unless actively in PiP
    const rect = video.getBoundingClientRect();
    if ((rect.width === 0 || rect.height === 0) && video !== document.pictureInPictureElement) {
      return;
    }

    // Ensure parent is positioned for absolute overlay
    const parentStyle = window.getComputedStyle(parent);
    if (parentStyle.position === "static") {
      parent.dataset.jpsksPrevPosition = parent.style.position;
      parent.style.position = "relative";
    }

    const overlay = document.createElement("div");
    overlay.className = 'jpsks__kite-screen';

    const entry = {
      video: null,
      parent,
      overlay,
      onPiPChange: () => {
        entries.forEach(updateOverlayState);
      }
    };

    const stopBubble = (event) => {
      event.stopPropagation();
    };
    overlay.addEventListener("pointerdown", stopBubble);
    overlay.addEventListener("mousedown", stopBubble);
    overlay.addEventListener("dblclick", stopBubble);
    overlay.addEventListener("click", (event) => handleTogglePiP(event, entry));

    parent.appendChild(overlay);
    bindVideo(entry, video);
    entries.set(parent, entry);
  };

  document.querySelectorAll("video").forEach(addVideo);
  if (entries.size === 0) {
    return 0;
  }

  // Inject icon URLs (only once)
  if (!document.getElementById(ICON_STYLE_ID)) {
    const iconUrl = chrome.runtime.getURL("images/icon48.png");
    const exitIconUrl = chrome.runtime.getURL("images/exit48.png");
    const style = document.createElement("style");
    style.id = ICON_STYLE_ID;
    style.textContent = `
      .jpsks__kite-screen::before {
        background-image: url("${iconUrl}");
      }
      .jpsks__kite-screen.jpsks__reel-in::before {
        background-image: url("${exitIconUrl}");
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // Watch for SPA DOM changes (e.g., switching streams on Twitch)
  const observer = new MutationObserver((mutations) => {
    for (const entry of entries.values()) {
      if (!entry.overlay.isConnected) {
        removeEntry(entry);
        continue;
      }

      if (entry.video.parentElement !== entry.parent) {
        const replacement = entry.parent.querySelector(":scope > video");
        if (replacement) {
          bindVideo(entry, replacement);
        } else {
          removeEntry(entry);
        }
      }
    }

    // Infinite scroll may replace the entire feed in one mutation batch.
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE || !node.isConnected) {
          continue;
        }
        if (node.matches("video")) {
          addVideo(node);
        } else {
          node.querySelectorAll("video").forEach(addVideo);
        }
      }
    }

    if (entries.size === 0) {
      cleanup(true);
    }
  });

  const cleanup = (notify = false) => {
    observer.disconnect();
    entries.forEach(removeEntry);

    const iconStyle = document.getElementById(ICON_STYLE_ID);
    if (iconStyle) {
      iconStyle.remove();
    }

    delete window.__jpsksCleanup;

    if (notify) {
      try {
        chrome.runtime.sendMessage({ type: "KITE_SCREEN_DEACTIVATED" }).catch(() => {});
      } catch (error) {}
    }
  };

  window.__jpsksCleanup = cleanup;

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  return entries.size;
})();
