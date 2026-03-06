document.addEventListener('DOMContentLoaded', () => {
    const toggleSwitch = document.getElementById('toggleSwitch');
    const switchStatus = document.getElementById('switchStatus');
    const newUrlInput = document.getElementById('newUrlInput');
    const addUrlBtn = document.getElementById('addUrlBtn');
    const forceMenloListDiv = document.getElementById('forceMenloList');
    const messageArea = document.getElementById('messageArea');
    const FORCE_MENLO_LIST_KEY = 'forceMenloList';
    let forceMenloList = [];
    let messageTimer = null;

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

    const isValidPattern = (pattern) => {
      if (!pattern || /\s/.test(pattern)) return false;

      const slashIndex = pattern.indexOf('/');
      const host = slashIndex === -1 ? pattern : pattern.slice(0, slashIndex);
      const hostWithoutPort = host.split(':')[0];

      if (!hostWithoutPort || hostWithoutPort.startsWith('.') || hostWithoutPort.endsWith('.')) {
        return false;
      }

      return /^[a-z0-9.-]+$/i.test(hostWithoutPort) && hostWithoutPort.includes('.');
    };

    const clearMessage = () => {
      if (messageTimer) {
        clearTimeout(messageTimer);
        messageTimer = null;
      }
      messageArea.textContent = '';
    };

    const showMessage = (text, isError = true) => {
      clearMessage();
      messageArea.textContent = text;
      messageArea.style.color = isError ? '#d63328' : '#1d6f42';
      messageTimer = setTimeout(() => {
        messageArea.textContent = '';
        messageTimer = null;
      }, 2000);
    };

    const renderForceMenloList = () => {
      forceMenloListDiv.innerHTML = '';

      if (forceMenloList.length === 0) {
        const emptyState = document.createElement('p');
        emptyState.className = 'force-list-empty';
        emptyState.textContent = '등록된 URL이 없습니다.';
        forceMenloListDiv.appendChild(emptyState);
        return;
      }

      forceMenloList.forEach((pattern, index) => {
        const item = document.createElement('div');
        item.className = 'force-list-item';

        const label = document.createElement('span');
        label.className = 'force-list-label';
        label.textContent = pattern;
        label.title = pattern;

        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'delete-btn';
        deleteButton.textContent = '삭제';
        deleteButton.addEventListener('click', async () => {
          forceMenloList.splice(index, 1);
          await chrome.storage.local.set({ [FORCE_MENLO_LIST_KEY]: forceMenloList });
          renderForceMenloList();
        });

        item.appendChild(label);
        item.appendChild(deleteButton);
        forceMenloListDiv.appendChild(item);
      });
    };

    const loadForceMenloList = async () => {
      const data = await chrome.storage.local.get(FORCE_MENLO_LIST_KEY);
      forceMenloList = Array.isArray(data[FORCE_MENLO_LIST_KEY])
        ? data[FORCE_MENLO_LIST_KEY]
        : [];
      renderForceMenloList();
    };

    const addPattern = async () => {
      const normalizedPattern = normalizePattern(newUrlInput.value);

      if (!normalizedPattern) {
        clearMessage();
        return;
      }

      if (!isValidPattern(normalizedPattern)) {
        showMessage('도메인 또는 URL 형식이 올바르지 않습니다.');
        return;
      }

      if (forceMenloList.includes(normalizedPattern)) {
        showMessage('이미 등록된 URL입니다.');
        return;
      }

      forceMenloList.push(normalizedPattern);
      await chrome.storage.local.set({ [FORCE_MENLO_LIST_KEY]: forceMenloList });
      newUrlInput.value = '';
      renderForceMenloList();
      showMessage('항상 Menlo 목록에 추가했습니다.', false);
    };

    // 저장된 상태를 불러와 스위치와 텍스트를 업데이트
    chrome.storage.local.get('isEnabled', (data) => {
      toggleSwitch.checked = data.isEnabled !== false;
      updateStatusText(toggleSwitch.checked);
    });
  
    // 스위치를 클릭할 때마다 상태를 저장하고 텍스트를 업데이트
    toggleSwitch.addEventListener('change', () => {
      const isEnabled = toggleSwitch.checked;
      chrome.storage.local.set({ isEnabled: isEnabled });
      updateStatusText(isEnabled);
    });

    addUrlBtn.addEventListener('click', () => {
      addPattern().catch((error) => {
        console.error('[Smart Menlo] 항상 Menlo 목록 추가 실패:', error);
        showMessage('URL 저장 중 오류가 발생했습니다.');
      });
    });

    newUrlInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;

      addPattern().catch((error) => {
        console.error('[Smart Menlo] 항상 Menlo 목록 추가 실패:', error);
        showMessage('URL 저장 중 오류가 발생했습니다.');
      });
    });

    newUrlInput.addEventListener('input', () => {
      clearMessage();
    });

    loadForceMenloList().catch((error) => {
      console.error('[Smart Menlo] 항상 Menlo 목록 로드 실패:', error);
      showMessage('저장된 URL 목록을 불러오지 못했습니다.');
    });
  
    function updateStatusText(isEnabled) {
      if (isEnabled) {
        switchStatus.textContent = '활성화';
        switchStatus.style.color = '#d63328';
      } else {
        switchStatus.textContent = '비활성화';
        switchStatus.style.color = '#888';
      }
    }
  });
