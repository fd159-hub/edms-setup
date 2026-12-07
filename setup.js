'use strict';

const config = globalThis.EDMS_SETUP;
const element = id => document.getElementById(id);
const checkButton = element('check');
const statusIds = ['extension-status', 'office-status', 'profile-status', 'mail-status'];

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
  element('extension-fallback').hidden = false;
  element('office-fallback').hidden = true;
  element('summary').textContent = '請在電腦版 Chrome 安裝或更新助手後，再按「重新檢查」。';
}

function showStatus(data) {
  const { office } = data;
  setStatus('extension-status', '已連線 · ' + data.extensionVersion, 'ready');
  element('extension-fallback').hidden = true;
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
  element('summary').textContent = '檢查完成。請依各項結果完成需要的設定。';
}

async function checkStatus() {
  if (checkButton.disabled) return;
  checkButton.disabled = true;
  element('summary').textContent = '正在檢查本機助手…';
  for (const id of statusIds) setStatus(id, '檢查中…', 'pending');
  let timer;
  try {
    if (typeof globalThis.chrome?.runtime?.sendMessage !== 'function') throw new Error();
    const data = await Promise.race([
      new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(config.extensionId, { type: 'GET_SETUP_STATUS' }, response => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(response);
        });
      }),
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

checkButton.addEventListener('click', checkStatus);
checkStatus();
