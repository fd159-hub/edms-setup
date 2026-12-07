'use strict';

const config = globalThis.EDMS_SETUP;
const element = id => document.getElementById(id);
const checkButton = element('check');
const statusIds = ['extension-status', 'office-status', 'profile-status', 'mail-status'];
const openSettings = element('open-extension-settings');
const mailAccount = element('mail-account');
const updateNotice = element('extension-update');
const extensionLocation = element('extension-location');
const locationUrl = element('extension-location-url');
const locationStatus = element('extension-location-status');
let canOpenSettings = false;
locationUrl.value = 'chrome://extensions/?id=' + config.extensionId;

function isOlderVersion(installed, available) {
  const versionPattern = /^\d{1,5}(?:\.\d{1,5}){0,3}$/u;
  if (!versionPattern.test(installed) || !versionPattern.test(available)) return false;
  const current = installed.split('.').map(Number);
  const latest = available.split('.').map(Number);
  for (let i = 0; i < 4; i++) {
    const difference = (current[i] ?? 0) - (latest[i] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
}

function requestExtension(type) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(config.extensionId, { type }, response => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(response);
    });
  });
}

function setStatus(id, text, state = 'unknown') {
  const label = element(id);
  const value = label.querySelector('.status-text') ?? label;
  value.textContent = text;
  label.dataset.state = state;
}

function showUnavailable() {
  setStatus('extension-status', '未偵測到相容的擴充功能，或目前的瀏覽器無法連線。', 'missing');
  setStatus('office-status', '請先安裝或更新擴充功能。');
  setStatus('profile-status', '請先安裝或更新擴充功能。');
  setStatus('mail-status', '請先安裝或更新擴充功能。');
  element('office-fallback').hidden = true;
  element('summary').textContent = '請在電腦版 Chrome 安裝或更新助手後，再按「重新檢查」。';
}

function showStatus(data) {
  const { office } = data;
  setStatus('extension-status', '已連線 · ' + data.extensionVersion, 'ready');
  const available = element('current-package')?.dataset.version;
  if (updateNotice && isOlderVersion(data.extensionVersion, available)) {
    element('extension-update-message').textContent =
      '有新版可更新 · 目前 ' + data.extensionVersion + '，校內最新版 ' + available;
    updateNotice.hidden = false;
  }
  canOpenSettings = data.setupDetails === true;
  const apps = [office.word && 'Word', office.excel && 'Excel'].filter(Boolean);
  const officeDetails = apps.length ? '已偵測 ' + apps.join('、') : '未偵測桌面版 Word 或 Excel';
  setStatus('office-status', office.connected
    ? '已連線' + (office.version ? ' · ' + office.version : '') + ' · ' + officeDetails
    : '目前無法連線。需要轉檔時請安裝或檢查本機助手。', office.connected ? 'ready' : 'missing');
  element('office-fallback').hidden = office.connected;
  setStatus('profile-status', data.configured === true ? '已儲存處室設定'
    : data.configured === false ? '尚未儲存處室設定' : '目前無法讀取設定',
    data.configured === true ? 'ready' : data.configured === false ? 'missing' : 'unknown');
  const mailText = {
    linked: ['已儲存 Gmail 帳號連結', 'ready'],
    unlinked: ['尚未連結 Gmail', 'missing'],
    'id-mismatch': ['目前的擴充功能 ID 與 Gmail 授權設定不符', 'missing'],
    unknown: ['目前無法確認 Gmail 設定', 'unknown'],
  };
  const [message, state] = Object.hasOwn(mailText, data.gmail) ? mailText[data.gmail] : mailText.unknown;
  setStatus('mail-status', message, state);
  if (state === 'ready' && data.setupDetails === true) {
    mailAccount.src = 'chrome-extension://' + config.extensionId + '/setup-account.html';
    mailAccount.hidden = false;
  }
  element('mail-account-update').hidden = state !== 'ready' || data.setupDetails === true;
  element('summary').textContent = '檢查完成。請依各項結果完成需要的設定。';
}

async function checkStatus() {
  if (checkButton.disabled) return;
  checkButton.disabled = true;
  element('summary').textContent = '正在檢查本機助手…';
  for (const id of statusIds) setStatus(id, '檢查中…', 'pending');
  if (updateNotice) updateNotice.hidden = true;
  canOpenSettings = false;
  mailAccount.hidden = true;
  mailAccount.removeAttribute('src');
  element('mail-account-update').hidden = true;
  let timer;
  try {
    if (typeof globalThis.chrome?.runtime?.sendMessage !== 'function') throw new Error();
    const data = await Promise.race([
      requestExtension('GET_SETUP_STATUS'),
      new Promise((_, reject) => { timer = setTimeout(reject, 8000); }),
    ]);
    if (data?.schema !== 1 || typeof data.extensionVersion !== 'string' ||
        typeof data.office?.connected !== 'boolean') throw new Error();
    showStatus(data);
  } catch {
    showUnavailable();
  } finally {
    clearTimeout(timer);
    checkButton.disabled = false;
  }
}

openSettings.addEventListener('click', async () => {
  extensionLocation.hidden = false;
  openSettings.setAttribute('aria-expanded', 'true');
  locationStatus.textContent = '';
  if (!canOpenSettings) {
    locationUrl.focus();
    locationUrl.select();
    return;
  }
  openSettings.disabled = true;
  let opened = false;
  try { opened = (await requestExtension('OPEN_EXTENSION_SETTINGS'))?.opened === true; } catch {}
  openSettings.disabled = false;
  if (!opened) {
    locationUrl.focus();
    locationUrl.select();
  }
});

element('copy-extension-location').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(locationUrl.value);
    locationStatus.textContent = '已複製 Chrome 詳細資料網址。';
  } catch {
    locationUrl.focus();
    locationUrl.select();
    locationStatus.textContent = '網址已選取。請按 Ctrl+C 複製。';
  }
});

const installPathKey = 'fdes.edms-setup.install-path';
const pathInput = element('install-path-input');
const pathStatus = element('install-path-status');
let savedPath = '';

function normalizeInstallPath(input) {
  let path = input.trim().replace(/^"(.*)"$/u, '$1');
  if (/^file:\/\//iu.test(path)) {
    try {
      const url = new URL(path);
      if (url.search || url.hash) return '';
      const pathname = decodeURIComponent(url.pathname);
      path = url.hostname ? '//' + url.hostname + pathname : pathname.replace(/^\/([a-z]:)/iu, '$1');
    } catch {
      return '';
    }
  }
  path = path.replaceAll('/', '\\');
  const windowsDirectory = /^(?:[a-z]:\\|\\\\[^\\<>:"|?*\p{Cc}]+\\[^\\<>:"|?*\p{Cc}]+)(?:[^<>:"|?*\p{Cc}])*$/iu;
  return windowsDirectory.test(path) ? path : '';
}

function showInstallPath() {
  element('saved-install-location').hidden = !savedPath;
  element('saved-install-path').textContent = savedPath;
  element('remove-install-path').hidden = !savedPath;
  pathInput.value = savedPath;
}

try { savedPath = normalizeInstallPath(localStorage.getItem(installPathKey) ?? ''); } catch {}
showInstallPath();

element('install-location-form').addEventListener('submit', event => {
  event.preventDefault();
  const path = normalizeInstallPath(pathInput.value);
  if (!path) {
    pathStatus.textContent = '請貼上完整的 Windows 資料夾路徑，例如 D:\\公文助手\\extension。';
    pathInput.focus();
    return;
  }
  savedPath = path;
  showInstallPath();
  try {
    localStorage.setItem(installPathKey, savedPath);
    pathStatus.textContent = '已儲存安裝資料夾。';
  } catch {
    pathStatus.textContent = '瀏覽器無法儲存。這筆路徑目前只顯示在這個分頁。';
  }
});

element('remove-install-path').addEventListener('click', () => {
  try {
    localStorage.removeItem(installPathKey);
    pathStatus.textContent = '已移除安裝資料夾紀錄。';
  } catch {
    pathStatus.textContent = '已清除畫面上的路徑，但無法存取瀏覽器紀錄。';
  }
  savedPath = '';
  showInstallPath();
  pathInput.focus();
});

element('copy-install-path').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(savedPath);
    pathStatus.textContent = '已複製安裝資料夾路徑。';
  } catch {
    element('edit-install-location').open = true;
    pathInput.focus();
    pathInput.select();
    pathStatus.textContent = '路徑已選取。請按 Ctrl+C 複製。';
  }
});

function focusSection(section) {
  section.scrollIntoView();
  section.focus({ preventScroll: true });
}

// 讓舊版助手從實際載入的固定網址驗證來源，並保留頁內導覽。
const sectionKey = 'edms-setup-section';
if (location.search || location.hash) {
  try { sessionStorage.setItem(sectionKey, location.hash.slice(1)); } catch {}
  history.replaceState(history.state, '', location.pathname);
  location.reload();
} else {
  try {
    const sectionId = sessionStorage.getItem(sectionKey);
    sessionStorage.removeItem(sectionKey);
    const section = sectionId && element(sectionId);
    if (section) focusSection(section);
  } catch {}
  document.addEventListener('click', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href^="#"]');
    const section = link && element(link.getAttribute('href').slice(1));
    if (!section) return;
    event.preventDefault();
    focusSection(section);
  });
  checkButton.addEventListener('click', checkStatus);
  checkStatus();
}
