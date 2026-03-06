const MENLO_PREFIX = "https://safe.menlosecurity.com/";
const FORCE_MENLO_COMMAND = 'force-menlo-redirect';
const FORCE_MENLO_MESSAGE = 'force-menlo-redirect';
const FORCE_REDIRECT_DEBOUNCE_MS = 500;
const FORCE_MENLO_LIST_KEY = 'forceMenloList';

/**
 * 각 탭의 리디렉션 상태를 관리하는 Map 객체입니다.
 * key: tabId (탭의 고유 ID)
 * value: 상태 문자열 ('RETRYING_DIRECT' 또는 'REDIRECTING_TO_MENLO')
 *
 * - RETRYING_DIRECT: Menlo URL을 감지하여 원본 URL로 접속을 시도하는 중
 * - REDIRECTING_TO_MENLO: 원본 URL 접속 실패 후 다시 Menlo URL로 리디렉션하는 중
 */
const tabStates = new Map();
const recentForceRedirects = new Map();
let forceMenloList = [];

const normalizePattern = (value) => {
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  const withoutProtocol = trimmed.replace(/^https?:\/\//i, '');
  const withoutWww = withoutProtocol.replace(/^www\./i, '');
  const withoutTrailingSlash = withoutWww.replace(/\/$/, '');
  const slashIndex = withoutTrailingSlash.indexOf('/');

  if (slashIndex === -1) {
    return withoutTrailingSlash.toLowerCase();
  }

  const host = withoutTrailingSlash.slice(0, slashIndex).toLowerCase();
  const path = withoutTrailingSlash.slice(slashIndex);
  return `${host}${path}`;
};

const splitPattern = (pattern) => {
  const slashIndex = pattern.indexOf('/');

  if (slashIndex === -1) {
    return { host: pattern, path: '' };
  }

  return {
    host: pattern.slice(0, slashIndex),
    path: pattern.slice(slashIndex),
  };
};

const matchesForcedPattern = (url, pattern) => {
  const normalizedPattern = normalizePattern(pattern);
  if (!normalizedPattern) return false;

  let parsedUrl;

  try {
    parsedUrl = new URL(url);
  } catch (error) {
    return false;
  }

  const { host, path } = splitPattern(normalizedPattern);
  const currentHostname = parsedUrl.hostname.toLowerCase();
  const currentHost = parsedUrl.host.toLowerCase();
  const hostMatches = host.includes(':')
    ? currentHost === host
    : currentHostname === host || currentHostname.endsWith(`.${host}`);

  if (!hostMatches) return false;
  if (!path) return true;

  const currentPath = `${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`;
  return (
    currentPath === path ||
    currentPath.startsWith(`${path}/`) ||
    currentPath.startsWith(`${path}?`) ||
    currentPath.startsWith(`${path}#`)
  );
};

const isUrlForced = (url) => {
  if (!url || !url.startsWith('http')) return false;
  return forceMenloList.some((pattern) => matchesForcedPattern(url, pattern));
};

/**
 * 웹 페이지 탐색이 시작되기 전에 호출되는 이벤트 리스너입니다.
 * Menlo URL로의 접속을 감지하여 원본 URL로 먼저 시도하도록 처리합니다.
 */
const handleBeforeNavigate = (details) => {
  // 메인 프레임에서 발생한 이벤트만 처리합니다.
  if (details.frameId !== 0) return;

  const currentState = tabStates.get(details.tabId);

  if (details.url.startsWith(MENLO_PREFIX)) {
    const originalUrl = details.url.substring(MENLO_PREFIX.length);

    // 원본 URL이 유효하지 않으면 아무 작업도 하지 않습니다.
    if (!originalUrl || !originalUrl.startsWith('http')) return;

    if (isUrlForced(originalUrl)) {
      console.log(`[Smart Menlo] 항상 Menlo 목록 일치. Menlo URL을 유지합니다: ${originalUrl}`);
      return;
    }

    if (currentState === 'REDIRECTING_TO_MENLO') {
      return;
    }

    console.log(`[Smart Menlo] Menlo URL 감지. 원본 URL로 먼저 접속을 시도합니다: ${originalUrl}`);

    // 현재 탭의 상태를 '원본 URL로 접속 시도 중'으로 설정합니다.
    tabStates.set(details.tabId, 'RETRYING_DIRECT');

    // 탭의 URL을 원본 URL로 업데이트하여 리디렉션합니다.
    chrome.tabs.update(details.tabId, { url: originalUrl });
    return;
  }

  if (isUrlForced(details.url)) {
    console.log(`[Smart Menlo] 항상 Menlo 목록 일치. ${details.url}을(를) Menlo로 리디렉션합니다.`);
    tabStates.set(details.tabId, 'REDIRECTING_TO_MENLO');
    chrome.tabs.update(details.tabId, { url: MENLO_PREFIX + details.url });
  }
};

/**
 * 웹 페이지 접속 중 오류가 발생했을 때 호출되는 이벤트 리스너입니다.
 * 접속 실패 시 Menlo URL로 리디렉션하는 핵심 기능을 담당합니다.
 */
const handleError = (details) => {
  // 메인 프레임, http(s) 프로토콜에서 발생한 오류만 처리합니다.
  if (details.frameId !== 0 || !details.url.startsWith('http')) return;
  // 사용자가 직접 중단한 경우는 무시합니다. (예: 뒤로가기, 새로고침)
  if (details.error === 'net::ERR_ABORTED') return;

  // Menlo URL 자체에 접속하다가 실패한 경우, 로그를 남기고 상태를 초기화합니다.
  if (details.url.startsWith(MENLO_PREFIX)) {
    console.log(`[Smart Menlo] Menlo URL 접속 실패(${details.error}). 리디렉션을 중단합니다.`);
    tabStates.delete(details.tabId);
    return;
  }

  // 그 외의 접속 실패는 Menlo URL로 리디렉션합니다.
  // (최초 접속 실패 및 '원본 URL 접속 시도' 실패 경우 모두 해당)
  console.log(`[Smart Menlo] 접속 실패 감지(${details.error}). ${details.url}을(를) Menlo로 리디렉션합니다.`);

  // 현재 탭의 상태를 'Menlo로 리디렉션 중'으로 설정하여 무한 루프를 방지합니다.
  tabStates.set(details.tabId, 'REDIRECTING_TO_MENLO');

  // Menlo URL로 리디렉션합니다.
  chrome.tabs.update(details.tabId, { url: MENLO_PREFIX + details.url });
};

const forceMenloRedirect = (tab) => {
  if (!tab || typeof tab.id !== 'number' || !tab.url) return;

  const currentUrl = tab.url;
  const lastForcedAt = recentForceRedirects.get(tab.id) || 0;

  if (Date.now() - lastForcedAt < FORCE_REDIRECT_DEBOUNCE_MS) {
    return;
  }

  if (!currentUrl.startsWith('http://') && !currentUrl.startsWith('https://')) {
    console.log('[Smart Menlo] 특수 URL은 Menlo로 리디렉션할 수 없습니다.');
    return;
  }

  recentForceRedirects.set(tab.id, Date.now());

  tabStates.set(tab.id, 'REDIRECTING_TO_MENLO');

  if (currentUrl.startsWith(MENLO_PREFIX)) {
    console.log('[Smart Menlo] 이미 Menlo URL입니다. 현재 Menlo 페이지를 다시 로드합니다.');
    chrome.tabs.reload(tab.id);
    return;
  }

  console.log(`[Smart Menlo] 강제 Menlo 리디렉션: ${currentUrl} -> ${MENLO_PREFIX}${currentUrl}`);
  chrome.tabs.update(tab.id, { url: MENLO_PREFIX + currentUrl });
};

const forceMenloRedirectByTabId = (tabId) => {
  if (typeof tabId !== 'number') return;

  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError) {
      console.log('[Smart Menlo] 탭 정보를 가져오지 못했습니다.', chrome.runtime.lastError.message);
      return;
    }

    forceMenloRedirect(tab);
  });
};

/**
 * 익스텐션의 활성화/비활성화 상태에 따라 이벤트 리스너를 등록하거나 해제합니다.
 */
const updateListeners = (isEnabled) => {
  // 기존 리스너를 모두 제거하여 중복 등록을 방지합니다.
  chrome.webNavigation.onBeforeNavigate.removeListener(handleBeforeNavigate);
  chrome.webNavigation.onErrorOccurred.removeListener(handleError);

  if (isEnabled) {
    // 기능 활성화 시 필요한 이벤트 리스너를 다시 등록합니다.
    chrome.webNavigation.onBeforeNavigate.addListener(handleBeforeNavigate);
    chrome.webNavigation.onErrorOccurred.addListener(handleError);
    console.log('[Smart Menlo] 자동 리디렉션 기능이 활성화되었습니다.');
  } else {
    console.log('[Smart Menlo] 자동 리디렉션 기능이 비활성화되었습니다.');
  }
};

// --- 이하 로직은 기존과 거의 동일하며, 일부 정리되었습니다. ---

// 익스텐션이 처음 설치되거나 업데이트될 때 기본값을 '활성화' 상태로 설정합니다.
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['isEnabled', FORCE_MENLO_LIST_KEY], (data) => {
    const isEnabled = typeof data.isEnabled === 'undefined' ? true : data.isEnabled;
    const nextForceMenloList = Array.isArray(data[FORCE_MENLO_LIST_KEY])
      ? data[FORCE_MENLO_LIST_KEY]
      : [];

    chrome.storage.local.set({
      isEnabled: isEnabled,
      [FORCE_MENLO_LIST_KEY]: nextForceMenloList,
    }, () => {
      forceMenloList = nextForceMenloList.map(normalizePattern).filter(Boolean);
      updateListeners(isEnabled);
    });
  });
});

// 팝업 창의 스위치 조작으로 인해 storage의 isEnabled 값이 변경될 때마다 리스너 상태를 업데이트합니다.
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== 'local') return;

  if (changes.isEnabled) {
    updateListeners(changes.isEnabled.newValue);
  }

  if (changes[FORCE_MENLO_LIST_KEY]) {
    forceMenloList = (changes[FORCE_MENLO_LIST_KEY].newValue || [])
      .map(normalizePattern)
      .filter(Boolean);
  }
});

// 브라우저가 시작될 때 저장된 값에 따라 리스너를 초기화합니다.
chrome.storage.local.get(['isEnabled', FORCE_MENLO_LIST_KEY], (data) => {
  forceMenloList = (data[FORCE_MENLO_LIST_KEY] || [])
    .map(normalizePattern)
    .filter(Boolean);
  updateListeners(data.isEnabled !== false);
});

// 페이지 로딩이 성공적으로 완료되면, 해당 탭의 상태 기록을 삭제합니다.
chrome.webNavigation.onCompleted.addListener((details) => {
  if (details.frameId === 0) {
    tabStates.delete(details.tabId);
  }
});

// 탭이 닫히면 해당 탭의 상태 기록을 메모리에서 삭제합니다.
chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
  recentForceRedirects.delete(tabId);
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== FORCE_MENLO_COMMAND) return;

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs.length === 0) return;
    forceMenloRedirect(tabs[0]);
  });
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== FORCE_MENLO_MESSAGE) return;
  forceMenloRedirectByTabId(sender.tab?.id);
});
