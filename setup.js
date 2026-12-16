'use strict';

const config = globalThis.EDMS_SETUP;
const element = id => document.getElementById(id);
const checkButton = element('check');
const statusIds = ['extension-status', 'office-status', 'profile-status', 'mail-status'];
const openSettings = element('open-extension-settings');
const mailAccount = element('mail-account');
const updateNotice = element('extension-update');
const settingsFallback = element('extension-settings-fallback');
const settingsResult = element('extension-settings-result');
element('extension-settings-url').textContent = 'chrome://extensions/?id=' + config.extensionId;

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
  openSettings.hidden = data.setupDetails !== true;
  const available = element('current-package')?.dataset.version;
  if (updateNotice && isOlderVersion(data.extensionVersion, available)) {
    element('extension-update-message').textContent =
      '有新版可更新 · 目前 ' + data.extensionVersion + '，校內最新版 ' + available;
    updateNotice.hidden = false;
    settingsFallback.hidden = data.setupDetails === true;
  }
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
  openSettings.hidden = true;
  settingsFallback.hidden = true;
  settingsResult.textContent = '';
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
  openSettings.disabled = true;
  let opened = false;
  try { opened = (await requestExtension('OPEN_EXTENSION_SETTINGS'))?.opened === true; } catch {}
  openSettings.disabled = false;
  settingsFallback.hidden = opened;
  settingsResult.textContent = opened ? '已開啟 Chrome 詳細資料。請查看「來源」欄位。' : '未能開啟 Chrome 詳細資料。';
});

function focusSection(section) {
  const panel = section.closest('details');
  if (panel) panel.open = true;
  section.scrollIntoView();
  section.focus({ preventScroll: true });
}

// 各工具只回報自身版本，未收到回應時無法區分舊版、停用或未安裝。
function watchVersion(id) {
  const card=element(id)
  const block=card?.querySelector('.version-check')
  if(!block)return
  const latest=block.dataset.latest
  const minimum=block.dataset.minimum
  const link=card.querySelector('.download a')
  const details=block.querySelector('.show-settings')
  const versions=new Set()
  let timer
  function show(state, info, action, hint=''){
    block.dataset.state=state
    block.querySelector('strong').textContent=info
    block.querySelector('.installed').textContent=[...versions].join('、')||'—'
    block.querySelector('.version-hint').textContent=hint
    details.hidden=versions.size!==1
    link.textContent=action+'　↓　v'+latest
  }
  card.addEventListener('fdes-version',event=>{
    const v=event.detail
    if(typeof v!=='string'||!/^\d{1,5}(?:\.\d{1,5}){0,3}$/.test(v))return
    clearTimeout(timer)
    versions.add(v)
    if(versions.size>1)show('error','偵測到多個版本','下載安裝包','請至 chrome://extensions/ 確認重複安裝。')
    else if(isOlderVersion(v,latest))show('update','有新版本','下載更新')
    else if(isOlderVersion(latest,v))show('ahead','本機版本較新','下載網站版本','建議保留目前版本，無須降版。')
    else show('ready','已是最新版','重新下載')
  })
  function check(){
    clearTimeout(timer)
    versions.clear()
    block.querySelector('.settings-tip').hidden=true
    show('pending','正在檢查…','下載安裝包')
    timer=setTimeout(()=>show('missing','未偵測到','下載安裝包',
      '可能未安裝、停用或版本較舊。從 v'+minimum+' 起支援偵測，更新後請重新整理本頁。'),1400)
    card.dispatchEvent(new Event('fdes-check'))
  }
  block.querySelector('.retry').addEventListener('click',check)
  check()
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
  for(const id of ['library','calendar'])watchVersion(id)
  element('check-all')?.addEventListener('click',()=>location.reload())
  checkStatus();
}
