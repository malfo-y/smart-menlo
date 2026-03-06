const FORCE_MENLO_MESSAGE = 'force-menlo-redirect';

document.addEventListener(
  'keydown',
  (event) => {
    const isZKey =
      event.code === 'KeyZ' ||
      (typeof event.key === 'string' && event.key.toLowerCase() === 'z');
    const isForceShortcut =
      event.metaKey &&
      event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      isZKey;

    if (!isForceShortcut || event.repeat) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    chrome.runtime.sendMessage({ type: FORCE_MENLO_MESSAGE }, () => {
      if (chrome.runtime.lastError) {
        console.debug('[Smart Menlo] 강제 리디렉션 메시지 전송 실패:', chrome.runtime.lastError.message);
      }
    });
  },
  true
);
