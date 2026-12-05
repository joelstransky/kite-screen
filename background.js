const ICON_DEFAULT = {
  16: "images/icon16.png",
  48: "images/icon48.png",
  128: "images/icon128.png"
};

const ICON_ACTIVE = {
  16: "images/exit16.png",
  48: "images/exit48.png",
  128: "images/exit128.png"
};

const TITLE_DEFAULT = "Activate Kite Screen";
const TITLE_ACTIVE = "Deactivate Kite Screen";

const hasVideoTags = new chrome.declarativeContent.PageStateMatcher({
  css: ["video"]
});

// Setup rules on installation
chrome.runtime.onInstalled.addListener(() => {
  chrome.declarativeContent.onPageChanged.removeRules(undefined, () => {
    chrome.declarativeContent.onPageChanged.addRules([{
      conditions: [hasVideoTags],
      actions: [new chrome.declarativeContent.ShowAction()]
    }]);
  });
});

// State management helpers
const getTabKey = (tabId) => `tab_${tabId}`;

const setTabActive = async (tabId, active) => {
  const key = getTabKey(tabId);
  if (active) {
    await chrome.storage.session.set({ [key]: { active: true } });
  } else {
    await chrome.storage.session.remove(key);
  }
};

const updateActionUI = async (tabId, active) => {
  try {
    await Promise.all([
      chrome.action.setIcon({
        tabId,
        path: active ? ICON_ACTIVE : ICON_DEFAULT
      }),
      chrome.action.setTitle({
        tabId,
        title: active ? TITLE_ACTIVE : TITLE_DEFAULT
      })
    ]);
  } catch (error) {}
};

const hasActiveOverlays = async (tabId) => {
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => document.querySelector(".jpsks__kite-screen") !== null
  });
  return results.some((frame) => frame.result === true);
};

const removeOverlayCSS = async (tabId) => {
  try {
    await chrome.scripting.removeCSS({
      target: { tabId, allFrames: true },
      files: ["kitescreen.css"]
    });
  } catch (error) {}
};

// Track in-flight toggles to avoid double-click race conditions
const inFlightTabs = new Set();

// Main interaction handler
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || inFlightTabs.has(tab.id)) {
    return;
  }

  inFlightTabs.add(tab.id);
  try {
    const isActive = await hasActiveOverlays(tab.id);

    if (!isActive) {
      // Re-inject CSS cleanly so reloads and SPA navigations never lose styles
      await removeOverlayCSS(tab.id);
      await chrome.scripting.insertCSS({
        target: { tabId: tab.id, allFrames: true },
        files: ["kitescreen.css"]
      });

      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: ["create.js"]
      });

      const createdAny = results.some((frame) => frame.result > 0);
      if (createdAny) {
        await updateActionUI(tab.id, true);
        await setTabActive(tab.id, true);
      } else {
        await removeOverlayCSS(tab.id);
        await updateActionUI(tab.id, false);
        await setTabActive(tab.id, false);
      }
    } else {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: ["destroy.js"]
      });
      await removeOverlayCSS(tab.id);
      await updateActionUI(tab.id, false);
      await setTabActive(tab.id, false);
    }
  } catch (error) {
    // Ignore restricted pages (e.g., chrome://, Chrome Web Store)
  } finally {
    inFlightTabs.delete(tab.id);
  }
});

// Sync icon and state when a site's SPA unmounts all overlays
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "KITE_SCREEN_DEACTIVATED" || !sender.tab?.id) {
    return;
  }

  const tabId = sender.tab.id;
  (async () => {
    let stillActive = false;
    try {
      stillActive = await hasActiveOverlays(tabId);
    } catch (error) {}

    if (!stillActive) {
      await removeOverlayCSS(tabId);
      await updateActionUI(tabId, false);
      await setTabActive(tabId, false);
    }
  })();
});

// Reset state and icon when tab reloads or navigates to a new document
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    await setTabActive(tabId, false);
    await updateActionUI(tabId, false);
  }
});

// Clean up state when tab is closed
chrome.tabs.onRemoved.addListener(async (tabId) => {
  inFlightTabs.delete(tabId);
  await setTabActive(tabId, false);
});
