export const OFFLINE_EXTENSION_ZIP_FILENAME =
  'Document-Photo-Studio-Offline-Extension-v3.zip';

export const OFFLINE_EXTENSION_ZIP_URL = `./downloads/${OFFLINE_EXTENSION_ZIP_FILENAME}`;

export function buildChromeExtensionManifest(): string {
  const manifest = {
    manifest_version: 3,
    name: 'Document & Photo Studio',
    short_name: 'Doc & Photo Studio',
    version: '3.0.0',
    description:
      '100% Offline Document Print & Photo Studio — 300 DPI lossless A4 layout, 4-corner perspective crop, offline Neural AI Remove BG, passport/visa sheets, and PDF export.',
    permissions: ['tabs', 'contextMenus'],
    icons: {
      '16': 'icons/icon16.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
    action: {
      default_title: 'Open Document & Photo Studio (Full Tab)',
      default_icon: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    background: {
      service_worker: 'background.js',
    },
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
  };
  return JSON.stringify(manifest, null, 2);
}

export function buildChromeExtensionBackgroundJs(): string {
  return `const STUDIO_PATH = 'studio.html';

async function openOrFocusStudioTab() {
  const studioUrl = chrome.runtime.getURL(STUDIO_PATH);
  const existingTabs = await chrome.tabs.query({ url: studioUrl + '*' });
  if (existingTabs.length > 0 && existingTabs[0].id !== undefined) {
    const tab = existingTabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== undefined) {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url: studioUrl });
}

chrome.action.onClicked.addListener(() => {
  void openOrFocusStudioTab();
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'open-doc-photo-studio',
      title: 'Open Document & Photo Studio (Offline)',
      contexts: ['page', 'image'],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === 'open-doc-photo-studio') {
    void openOrFocusStudioTab();
  }
});
`;
}

export async function downloadOfflineExtensionZip(): Promise<void> {
  const response = await fetch(OFFLINE_EXTENSION_ZIP_URL, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Extension archive unavailable (${response.status})`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = OFFLINE_EXTENSION_ZIP_FILENAME;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
