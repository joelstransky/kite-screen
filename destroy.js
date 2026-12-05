(async () => {
  if (typeof window.__jpsksCleanup === "function") {
    window.__jpsksCleanup(false);
  } else {
    // Fallback cleanup if content script state is unavailable
    const screens = document.querySelectorAll(".jpsks__kite-screen");
    for (const screen of screens) {
      const parent = screen.parentElement;
      if (parent && "jpsksPrevPosition" in parent.dataset) {
        parent.style.position = parent.dataset.jpsksPrevPosition;
        delete parent.dataset.jpsksPrevPosition;
      }
      screen.remove();
    }

    const iconStyle = document.getElementById("jpsks-icon-styles");
    if (iconStyle) {
      iconStyle.remove();
    }
  }

  if (document.pictureInPictureElement) {
    try {
      await document.exitPictureInPicture();
    } catch (error) {}
  }
})();
