/**
 * CHI TIÊU CỦA HAI ĐỨA 🫰 — FRONTEND APP
 * - Bảo mật PIN 2 lớp: mở khóa màn hình bằng mã băm SHA-256 + xác thực PIN trên Google Apps Script
 * - Không lưu mã PIN dạng văn bản rõ trong mã nguồn trang web
 * - Hỗ trợ lưu hàng đợi ngoại tuyến (Offline Queue) nếu điện thoại rớt mạng tạm thời
 */

(() => {
  'use strict';

  // Nếu bạn muốn gắn cứng URL Web App của Google Apps Script để mọi máy mở lên dùng ngay,
  // chỉ cần dán link https://script.google.com/macros/s/.../exec vào giữa cặp nháy bên dưới:
  const DEFAULT_SCRIPT_URL = '';

  // Link Google Sheet mặc định được mã hóa bằng mã PIN (chỉ giải mã sau khi mở khóa thành công)
  const ENCRYPTED_DEFAULT_SHEET_HEX =
    '0d3c1f6201be20d5841e20a493efa5ee3b59235209e4ab3f528a2ec6b397580ddcdc2404f197fa9b7e85d932e8fa43a67ffff73a1226b23f316fdaa98550d5d55bdc9bdcb20697f2512c3663db936faf46e491f7ab2fc13f62b13537155cd5d138bf6223';
  let unlockedDefaultSheetUrl = '';

  // Salted SHA-256 hash của mã PIN (không chứa mã PIN dạng rõ trong mã nguồn)
  const PIN_SALT = 'chi-tieu-hai-dua-v1:';
  const EXPECTED_PIN_HASH = '2cb05052fd6b7f0c23ce440986fc0449df2e5087f41ecfe18a2d8fbf9821e184';

  const STORAGE_KEYS = {
    CONFIG: 'cthd_config_v1',
    SESSION: 'cthd_pin_session_v1',
    SELECTED_AUTHOR: 'cthd_selected_author_v1',
    LOCAL_HISTORY: 'cthd_local_history_v1',
    PENDING_QUEUE: 'cthd_pending_queue_v1'
  };

  const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 ngày

  // State
  let enteredPinBuffer = '';
  let activePin = '';
  let isSubmitting = false;
  let config = loadConfig();
  let selectedAuthor = localStorage.getItem(STORAGE_KEYS.SELECTED_AUTHOR) || config.authors[0];

  // DOM Elements
  const pinScreen = document.getElementById('pinScreen');
  const appScreen = document.getElementById('appScreen');
  const pinDots = document.getElementById('pinDots');
  const pinDotEls = Array.from(pinDots.querySelectorAll('.pin-dot'));
  const pinError = document.getElementById('pinError');
  const rememberPinCheckbox = document.getElementById('rememberPinCheckbox');

  const connectionBadge = document.getElementById('connectionBadge');
  const connectionText = document.getElementById('connectionText');
  const openSheetLink = document.getElementById('openSheetLink');
  const viewAllSheetLink = document.getElementById('viewAllSheetLink');
  const guideSheetLink = document.getElementById('guideSheetLink');
  const openSettingsBtn = document.getElementById('openSettingsBtn');
  const lockAppBtn = document.getElementById('lockAppBtn');

  const setupBanner = document.getElementById('setupBanner');
  const setupNowBtn = document.getElementById('setupNowBtn');
  const queueBanner = document.getElementById('queueBanner');
  const queueText = document.getElementById('queueText');
  const retryQueueBtn = document.getElementById('retryQueueBtn');

  const summaryMonthLabel = document.getElementById('summaryMonthLabel');
  const monthTotalValue = document.getElementById('monthTotalValue');
  const authorBreakdown = document.getElementById('authorBreakdown');
  const refreshBtn = document.getElementById('refreshBtn');

  const expenseForm = document.getElementById('expenseForm');
  const authorSelector = document.getElementById('authorSelector');
  const editAuthorsBtn = document.getElementById('editAuthorsBtn');
  const amountInput = document.getElementById('amountInput');
  const clearAmountBtn = document.getElementById('clearAmountBtn');
  const amountSuggestions = document.getElementById('amountSuggestions');
  const noteInput = document.getElementById('noteInput');
  const submitBtn = document.getElementById('submitBtn');
  const submitBtnIcon = document.getElementById('submitBtnIcon');
  const submitBtnText = document.getElementById('submitBtnText');
  const historyList = document.getElementById('historyList');

  const settingsModal = document.getElementById('settingsModal');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const person1Input = document.getElementById('person1Input');
  const person2Input = document.getElementById('person2Input');
  const person3Input = document.getElementById('person3Input');
  const scriptUrlInput = document.getElementById('scriptUrlInput');
  const sheetUrlInput = document.getElementById('sheetUrlInput');
  const saveSettingsBtn = document.getElementById('saveSettingsBtn');
  const shareConfigBtn = document.getElementById('shareConfigBtn');

  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  // ==================== KHỞI TẠO ====================
  init();

  function init() {
    importSharedConfigFromUrl();
    updateMonthHeader();
    bindPinEvents();
    bindAppEvents();

    const savedPin = restoreSessionPin();
    if (savedPin && sha256(PIN_SALT + savedPin) === EXPECTED_PIN_HASH) {
      activePin = savedPin;
      unlockApp();
    }
  }

  // ==================== XỬ LÝ MÃ PIN ====================
  function bindPinEvents() {
    document.querySelector('.pin-keypad').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      haptic(10);

      const digit = btn.dataset.key;
      const action = btn.dataset.action;

      if (digit !== undefined) {
        appendPinDigit(digit);
      } else if (action === 'backspace') {
        enteredPinBuffer = enteredPinBuffer.slice(0, -1);
        pinError.textContent = '';
        renderPinDots();
      } else if (action === 'clear') {
        enteredPinBuffer = '';
        pinError.textContent = '';
        renderPinDots();
      }
    });

    // Hỗ trợ gõ bàn phím cứng trên máy tính
    document.addEventListener('keydown', (e) => {
      if (pinScreen.classList.contains('hidden')) return;
      if (/^\d$/.test(e.key)) {
        appendPinDigit(e.key);
      } else if (e.key === 'Backspace') {
        enteredPinBuffer = enteredPinBuffer.slice(0, -1);
        pinError.textContent = '';
        renderPinDots();
      } else if (e.key === 'Escape') {
        enteredPinBuffer = '';
        renderPinDots();
      }
    });
  }

  function appendPinDigit(digit) {
    if (enteredPinBuffer.length >= 4) return;
    enteredPinBuffer += digit;
    pinError.textContent = '';
    renderPinDots();

    if (enteredPinBuffer.length === 4) {
      setTimeout(verifyPinBuffer, 90);
    }
  }

  function renderPinDots() {
    pinDotEls.forEach((dot, idx) => {
      dot.classList.toggle('filled', idx < enteredPinBuffer.length);
    });
  }

  function verifyPinBuffer() {
    const candidate = enteredPinBuffer;
    const candidateHash = sha256(PIN_SALT + candidate);

    if (candidateHash === EXPECTED_PIN_HASH) {
      activePin = candidate;
      enteredPinBuffer = '';
      renderPinDots();

      if (rememberPinCheckbox.checked) {
        saveSessionPin(candidate);
      } else {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
      }

      haptic(20);
      unlockApp();
    } else {
      haptic([35, 50, 35]);
      pinError.textContent = 'Mã PIN chưa đúng, thử lại nhé!';
      pinDots.classList.remove('shake');
      void pinDots.offsetWidth;
      pinDots.classList.add('shake');
      enteredPinBuffer = '';
      setTimeout(renderPinDots, 220);
    }
  }

  function unlockApp() {
    unlockedDefaultSheetUrl = decryptDefaultSheetUrl(activePin);
    if (!config.sheetUrl) {
      config.sheetUrl = unlockedDefaultSheetUrl;
    }

    pinScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');

    syncLinksAndConnectionStatus();
    renderAuthors();
    renderDefaultAmountChips();
    renderHistoryFromCache();
    updatePendingQueueBanner();

    if (config.scriptUrl) {
      flushPendingQueue().then(() => fetchRecentFromSheet(false));
    }
  }

  function lockApp() {
    activePin = '';
    enteredPinBuffer = '';
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    renderPinDots();
    appScreen.classList.add('hidden');
    settingsModal.classList.add('hidden');
    pinScreen.classList.remove('hidden');
  }

  function saveSessionPin(pin) {
    const payload = {
      token: btoa(pin),
      expiresAt: Date.now() + SESSION_TTL_MS
    };
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(payload));
  }

  function restoreSessionPin() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SESSION);
      if (!raw) return '';
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.expiresAt || Date.now() > parsed.expiresAt) {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
        return '';
      }
      return atob(parsed.token || '');
    } catch {
      return '';
    }
  }

  // ==================== SỰ KIỆN GIAO DIỆN CHÍNH ====================
  function bindAppEvents() {
    lockAppBtn.addEventListener('click', lockApp);
    openSettingsBtn.addEventListener('click', () => openSettings(false));
    connectionBadge.addEventListener('click', () => openSettings(false));
    setupNowBtn.addEventListener('click', () => openSettings(true));
    editAuthorsBtn.addEventListener('click', () => openSettings(false, true));
    closeSettingsBtn.addEventListener('click', closeSettings);

    settingsModal.addEventListener('click', (e) => {
      if (e.target === settingsModal) closeSettings();
    });

    // Nhập số tiền & tự format dấu chấm phân cách hàng nghìn
    amountInput.addEventListener('input', () => {
      const digits = parseDigits(amountInput.value);
      if (!digits) {
        amountInput.value = '';
        clearAmountBtn.classList.add('hidden');
        renderDefaultAmountChips();
        return;
      }
      const num = Number(digits);
      amountInput.value = formatNumberVN(num);
      clearAmountBtn.classList.remove('hidden');
      renderSmartAmountSuggestions(num);
    });

    clearAmountBtn.addEventListener('click', () => {
      amountInput.value = '';
      clearAmountBtn.classList.add('hidden');
      renderDefaultAmountChips();
      amountInput.focus();
    });

    amountSuggestions.addEventListener('click', (e) => {
      const chip = e.target.closest('.amount-chip');
      if (!chip) return;
      haptic(10);
      const val = Number(chip.dataset.amount);
      if (val > 0) {
        amountInput.value = formatNumberVN(val);
        clearAmountBtn.classList.remove('hidden');
        renderSmartAmountSuggestions(val);
        noteInput.focus();
      }
    });

    // Chip gợi ý ghi chú nhanh
    document.querySelector('.quick-note-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('.note-chip');
      if (!chip) return;
      haptic(10);
      const text = chip.dataset.note || '';
      if (!noteInput.value.trim()) {
        noteInput.value = text;
      } else if (!noteInput.value.includes(text.trim())) {
        noteInput.value = noteInput.value.trim() + ' - ' + text;
      }
      noteInput.focus();
    });

    // Nút làm mới dữ liệu từ Sheet
    refreshBtn.addEventListener('click', () => {
      if (!config.scriptUrl) {
        openSettings(true);
        return;
      }
      flushPendingQueue().then(() => fetchRecentFromSheet(true));
    });

    // Đồng bộ lại hàng đợi
    retryQueueBtn.addEventListener('click', () => {
      flushPendingQueue(true);
    });

    // Submit form lưu chi tiêu
    expenseForm.addEventListener('submit', handleExpenseSubmit);

    // Lưu cài đặt
    saveSettingsBtn.addEventListener('click', handleSaveSettings);
    shareConfigBtn.addEventListener('click', handleShareConfig);

    // Tự động đẩy hàng đợi khi có mạng trở lại
    window.addEventListener('online', () => {
      if (activePin && config.scriptUrl) {
        flushPendingQueue(true);
      }
    });
  }

  // ==================== CHỌN NGƯỜI LẬP GHI CHÚ ====================
  function renderAuthors() {
    if (!config.authors.includes(selectedAuthor)) {
      selectedAuthor = config.authors[0];
    }

    authorSelector.innerHTML = '';
    config.authors.forEach((name, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'author-option' + (name === selectedAuthor ? ' active' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', name === selectedAuthor ? 'true' : 'false');

      const icon = idx === 0 ? '👦' : idx === 1 ? '👧' : '💑';
      btn.innerHTML = `<span>${icon}</span><span>${escapeHtml(name)}</span>`;

      btn.addEventListener('click', () => {
        haptic(10);
        selectedAuthor = name;
        localStorage.setItem(STORAGE_KEYS.SELECTED_AUTHOR, selectedAuthor);
        renderAuthors();
      });

      authorSelector.appendChild(btn);
    });
  }

  // ==================== GỢI Ý GIÁ TIỀN THÔNG MINH ====================
  function renderDefaultAmountChips() {
    const presets = [25000, 35000, 50000, 100000, 200000, 500000];
    amountSuggestions.innerHTML = presets
      .map((amt) => `<button type="button" class="amount-chip" data-amount="${amt}">${formatNumberVN(amt)} ₫</button>`)
      .join('');
  }

  function renderSmartAmountSuggestions(num) {
    if (!num || num <= 0) {
      renderDefaultAmountChips();
      return;
    }

    const candidates = [];
    if (num < 1000) {
      candidates.push(num * 1000, num * 10000, num * 100000);
    } else if (num < 100000) {
      candidates.push(num * 10, num * 100, num * 1000);
    } else {
      candidates.push(num * 10);
    }

    const filtered = candidates.filter((v) => v >= 1000 && v <= 500000000);
    amountSuggestions.innerHTML = filtered
      .map((amt) => `<button type="button" class="amount-chip" data-amount="${amt}">${formatNumberVN(amt)} ₫</button>`)
      .join('');
  }

  // ==================== GỬI CHI TIÊU LÊN GOOGLE SHEET ====================
  async function handleExpenseSubmit(e) {
    e.preventDefault();
    if (isSubmitting) return;

    const amount = Number(parseDigits(amountInput.value));
    const note = noteInput.value.trim();

    if (!amount || amount <= 0) {
      showToast('Vui lòng nhập giá tiền hợp lệ!', 'error');
      amountInput.focus();
      return;
    }

    if (!note) {
      showToast('Vui lòng nhập ghi chú cho khoản chi!', 'error');
      noteInput.focus();
      return;
    }

    if (!config.scriptUrl) {
      showToast('Hãy dán link Web App Apps Script trước khi lưu nhé!', 'error');
      openSettings(true);
      return;
    }

    setSubmittingState(true);

    const payload = {
      action: 'add',
      pin: activePin,
      sheetUrl: config.sheetUrl || unlockedDefaultSheetUrl,
      author: selectedAuthor,
      amount: amount,
      note: note
    };

    try {
      const res = await postToAppsScript(config.scriptUrl, payload);

      if (!res.ok) {
        if (res.code === 'INVALID_PIN') {
          showToast('Mã PIN không khớp với Google Apps Script!', 'error');
          lockApp();
          return;
        }
        throw new Error(res.error || 'Không thể lưu vào Google Sheet.');
      }

      haptic(25);
      showToast(`✅ Đã lưu ${formatNumberVN(amount)} ₫ vào Google Sheet!`, 'success');

      // Reset form để nhập khoản tiếp theo ngay
      amountInput.value = '';
      noteInput.value = '';
      clearAmountBtn.classList.add('hidden');
      renderDefaultAmountChips();

      if (Array.isArray(res.entries)) {
        saveLocalHistory(res.entries, res.monthTotal, res.byAuthor);
        renderSummary(res.monthTotal, res.byAuthor);
        renderHistoryList(res.entries);
      }
    } catch (err) {
      // Nếu lỗi mạng / rớt 4G -> đưa vào hàng đợi chờ đồng bộ để không mất dữ liệu
      enqueuePendingItem({
        author: selectedAuthor,
        amount: amount,
        note: note,
        createdAt: formatLocalTime(new Date())
      });

      amountInput.value = '';
      noteInput.value = '';
      clearAmountBtn.classList.add('hidden');
      renderDefaultAmountChips();
      renderHistoryFromCache();
      updatePendingQueueBanner();

      showToast('⚠️ Đang chập chờn mạng — đã lưu tạm, bấm "Đồng bộ ngay" khi có mạng!', 'error');
      console.error(err);
    } finally {
      setSubmittingState(false);
    }
  }

  function setSubmittingState(loading) {
    isSubmitting = loading;
    submitBtn.disabled = loading;
    submitBtnIcon.textContent = loading ? '⏳' : '✨';
    submitBtnText.textContent = loading ? 'Đang đồng bộ lên Google Sheet...' : 'Lưu vào Google Sheet';
  }

  // ==================== ĐỒNG BỘ LỊCH SỬ & HÀNG ĐỢI ====================
  async function fetchRecentFromSheet(showFeedback = false) {
    if (!config.scriptUrl || !activePin) return;

    refreshBtn.classList.add('spinning');
    try {
      const res = await postToAppsScript(config.scriptUrl, {
        action: 'recent',
        pin: activePin,
        sheetUrl: config.sheetUrl || unlockedDefaultSheetUrl
      });

      if (!res.ok) {
        if (res.code === 'INVALID_PIN') {
          showToast('Mã PIN không khớp với Apps Script!', 'error');
          lockApp();
          return;
        }
        if (showFeedback) {
          showToast(res.error || 'Không tải được dữ liệu từ Sheet', 'error');
        }
        return;
      }

      saveLocalHistory(res.entries || [], res.monthTotal || 0, res.byAuthor || {});
      renderSummary(res.monthTotal || 0, res.byAuthor || {});
      renderHistoryList(res.entries || []);

      if (showFeedback) {
        showToast('Đã đồng bộ dữ liệu mới nhất từ Google Sheet!', 'success');
      }
    } catch (err) {
      if (showFeedback) {
        showToast('Không thể kết nối tới Google Apps Script.', 'error');
      }
      console.error(err);
    } finally {
      refreshBtn.classList.remove('spinning');
    }
  }

  function enqueuePendingItem(item) {
    const queue = getPendingQueue();
    queue.push(item);
    localStorage.setItem(STORAGE_KEYS.PENDING_QUEUE, JSON.stringify(queue));
  }

  function getPendingQueue() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.PENDING_QUEUE) || '[]');
    } catch {
      return [];
    }
  }

  function updatePendingQueueBanner() {
    const queue = getPendingQueue();
    if (queue.length === 0) {
      queueBanner.classList.add('hidden');
      return;
    }
    queueBanner.classList.remove('hidden');
    queueText.textContent = `Có ${queue.length} khoản đang chờ đồng bộ lên Sheet`;
  }

  async function flushPendingQueue(showFeedback = false) {
    const queue = getPendingQueue();
    if (queue.length === 0 || !config.scriptUrl || !activePin) return;

    retryQueueBtn.disabled = true;
    retryQueueBtn.textContent = 'Đang gửi...';

    const remaining = [];
    let lastResult = null;

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      try {
        const res = await postToAppsScript(config.scriptUrl, {
          action: 'add',
          pin: activePin,
          sheetUrl: config.sheetUrl || unlockedDefaultSheetUrl,
          author: item.author,
          amount: item.amount,
          note: item.note
        });
        if (res && res.ok) {
          lastResult = res;
        } else {
          remaining.push(item);
        }
      } catch {
        remaining.push(...queue.slice(i));
        break;
      }
    }

    localStorage.setItem(STORAGE_KEYS.PENDING_QUEUE, JSON.stringify(remaining));
    retryQueueBtn.disabled = false;
    retryQueueBtn.textContent = 'Đồng bộ ngay';
    updatePendingQueueBanner();

    if (lastResult && Array.isArray(lastResult.entries)) {
      saveLocalHistory(lastResult.entries, lastResult.monthTotal, lastResult.byAuthor);
      renderSummary(lastResult.monthTotal, lastResult.byAuthor);
      renderHistoryList(lastResult.entries);
    } else {
      renderHistoryFromCache();
    }

    if (showFeedback && remaining.length === 0) {
      showToast('✅ Đã đồng bộ toàn bộ khoản chờ lên Google Sheet!', 'success');
    }
  }

  // ==================== HIỂN THỊ TỔNG QUAN & LỊCH SỬ ====================
  function updateMonthHeader() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const year = now.getFullYear();
    summaryMonthLabel.textContent = `Tổng chi tháng ${month}/${year}`;
  }

  function renderSummary(monthTotal = 0, byAuthor = {}) {
    monthTotalValue.textContent = `${formatNumberVN(monthTotal)} ₫`;

    const keys = Object.keys(byAuthor || {});
    if (keys.length === 0) {
      authorBreakdown.innerHTML = `<span class="breakdown-chip">Chưa phát sinh khoản chi trong tháng</span>`;
      return;
    }

    authorBreakdown.innerHTML = keys
      .map((name) => `<span class="breakdown-chip">${escapeHtml(name)}: ${formatNumberVN(byAuthor[name])} ₫</span>`)
      .join('');
  }

  function renderHistoryList(entries = []) {
    const pending = getPendingQueue().map((item) => ({
      timestamp: item.createdAt,
      author: item.author,
      amount: item.amount,
      note: item.note,
      pending: true
    }));

    const combined = [...pending.reverse(), ...entries];

    if (combined.length === 0) {
      historyList.innerHTML = `<p class="empty-state">Chưa có khoản chi nào. Hãy nhập khoản đầu tiên nhé! 🫰</p>`;
      return;
    }

    historyList.innerHTML = combined
      .map(
        (item) => `
        <div class="history-item">
          <div class="history-left">
            <div class="history-note">${escapeHtml(item.note || '')}</div>
            <div class="history-meta">
              <span class="author-tag">${escapeHtml(item.author || 'Không rõ')}</span>
              ${item.pending ? '<span class="pending-tag">Chờ mạng</span>' : ''}
              <span>${escapeHtml(item.timestamp || '')}</span>
            </div>
          </div>
          <div class="history-amount">-${formatNumberVN(item.amount || 0)} ₫</div>
        </div>
      `
      )
      .join('');
  }

  function saveLocalHistory(entries, monthTotal, byAuthor) {
    localStorage.setItem(
      STORAGE_KEYS.LOCAL_HISTORY,
      JSON.stringify({ entries, monthTotal, byAuthor })
    );
  }

  function renderHistoryFromCache() {
    try {
      const cached = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_HISTORY) || 'null');
      if (cached) {
        renderSummary(cached.monthTotal || 0, cached.byAuthor || {});
        renderHistoryList(cached.entries || []);
      } else {
        renderHistoryList([]);
      }
    } catch {
      renderHistoryList([]);
    }
  }

  // ==================== CÀI ĐẶT & CHIA SẺ CẤU HÌNH ====================
  function loadConfig() {
    const defaults = {
      scriptUrl: DEFAULT_SCRIPT_URL,
      sheetUrl: '',
      authors: ['Anh', 'Em']
    };

    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.CONFIG) || 'null');
      if (!saved) return defaults;
      return {
        scriptUrl: (saved.scriptUrl || DEFAULT_SCRIPT_URL).trim(),
        sheetUrl: (saved.sheetUrl || '').trim(),
        authors: Array.isArray(saved.authors) && saved.authors.length >= 2 ? saved.authors : defaults.authors
      };
    } catch {
      return defaults;
    }
  }

  function openSettings(focusScript = false, focusAuthors = false) {
    person1Input.value = config.authors[0] || 'Anh';
    person2Input.value = config.authors[1] || 'Em';
    person3Input.value = config.authors[2] || '';
    scriptUrlInput.value = config.scriptUrl || '';
    sheetUrlInput.value = config.sheetUrl || unlockedDefaultSheetUrl;

    settingsModal.classList.remove('hidden');

    if (focusScript) {
      setTimeout(() => scriptUrlInput.focus(), 80);
    } else if (focusAuthors) {
      setTimeout(() => person1Input.focus(), 80);
    }
  }

  function closeSettings() {
    settingsModal.classList.add('hidden');
  }

  async function handleSaveSettings() {
    const p1 = person1Input.value.trim() || 'Anh';
    const p2 = person2Input.value.trim() || 'Em';
    const p3 = person3Input.value.trim();
    const authors = p3 ? [p1, p2, p3] : [p1, p2];

    const scriptUrl = scriptUrlInput.value.trim();
    const sheetUrl = sheetUrlInput.value.trim() || unlockedDefaultSheetUrl;

    if (scriptUrl && !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(scriptUrl)) {
      showToast('URL Web App cần bắt đầu bằng https://script.google.com/macros/s/... và kết thúc bằng /exec', 'error');
      scriptUrlInput.focus();
      return;
    }

    config = { scriptUrl, sheetUrl, authors };
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(config));

    renderAuthors();
    syncLinksAndConnectionStatus();

    if (!scriptUrl) {
      closeSettings();
      showToast('Đã lưu tên người lập ghi chú!', 'success');
      return;
    }

    saveSettingsBtn.disabled = true;
    saveSettingsBtn.textContent = '⏳ Đang kiểm tra kết nối Google Sheet...';

    try {
      const res = await postToAppsScript(scriptUrl, {
        action: 'verify',
        pin: activePin,
        sheetUrl: sheetUrl
      });

      if (!res.ok) {
        showToast(res.error || 'Kết nối chưa thành công, kiểm tra lại URL Web App nhé!', 'error');
        return;
      }

      saveLocalHistory(res.entries || [], res.monthTotal || 0, res.byAuthor || {});
      renderSummary(res.monthTotal || 0, res.byAuthor || {});
      renderHistoryList(res.entries || []);

      closeSettings();
      showToast(`✅ Đã kết nối bảng tính: ${res.spreadsheetTitle}!`, 'success');
      flushPendingQueue();
    } catch (err) {
      showToast('Không gọi được Apps Script. Hãy kiểm tra quyền truy cập "Bất kỳ ai (Anyone)" khi Deploy!', 'error');
      console.error(err);
    } finally {
      saveSettingsBtn.disabled = false;
      saveSettingsBtn.textContent = '💾 Lưu & Kiểm tra kết nối';
    }
  }

  async function handleShareConfig() {
    const p1 = person1Input.value.trim() || config.authors[0] || 'Anh';
    const p2 = person2Input.value.trim() || config.authors[1] || 'Em';
    const p3 = person3Input.value.trim() || config.authors[2] || '';
    const scriptUrl = scriptUrlInput.value.trim() || config.scriptUrl;
    const sheetUrl = sheetUrlInput.value.trim() || config.sheetUrl || unlockedDefaultSheetUrl;

    // Tuyệt đối KHÔNG đóng gói mã PIN vào link chia sẻ
    const sharePayload = {
      s: scriptUrl,
      g: sheetUrl,
      a: p3 ? [p1, p2, p3] : [p1, p2]
    };

    const encoded = encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(sharePayload)))));
    const baseUrl = window.location.origin + window.location.pathname;
    const shareUrl = `${baseUrl}?cfg=${encoded}`;

    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('📲 Đã copy link cài sẵn! Gửi cho nửa kia mở lên và nhập PIN là dùng ngay.', 'success');
    } catch {
      window.prompt('Copy đường link này gửi cho nửa kia:', shareUrl);
    }
  }

  function importSharedConfigFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawCfg = params.get('cfg');
      if (!rawCfg) return;

      const decoded = JSON.parse(decodeURIComponent(escape(atob(rawCfg))));
      if (decoded && typeof decoded === 'object') {
        config = {
          scriptUrl: String(decoded.s || config.scriptUrl || '').trim(),
          sheetUrl: String(decoded.g || config.sheetUrl || unlockedDefaultSheetUrl || '').trim(),
          authors: Array.isArray(decoded.a) && decoded.a.length >= 2 ? decoded.a : config.authors
        };
        localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(config));
      }

      // Xóa tham số cfg khỏi thanh địa chỉ cho gọn đẹp
      const cleanUrl = window.location.origin + window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
    } catch (err) {
      console.warn('Không đọc được cấu hình từ link chia sẻ:', err);
    }
  }

  function syncLinksAndConnectionStatus() {
    const targetSheet = config.sheetUrl || unlockedDefaultSheetUrl || 'https://docs.google.com/spreadsheets/';
    openSheetLink.href = targetSheet;
    viewAllSheetLink.href = targetSheet;
    if (guideSheetLink) {
      guideSheetLink.href = targetSheet;
    }

    if (config.scriptUrl) {
      connectionBadge.className = 'status-pill status-ok';
      connectionText.textContent = 'Đã kết nối Sheet';
      setupBanner.classList.add('hidden');
    } else {
      connectionBadge.className = 'status-pill status-warn';
      connectionText.textContent = 'Cần gắn link Script';
      setupBanner.classList.remove('hidden');
    }
  }

  // ==================== GIAO TIẾP APPS SCRIPT (CHỐNG LỖI CORS) ====================
  async function postToAppsScript(url, payload) {
    // Dùng Content-Type: text/plain;charset=utf-8 để trình duyệt không gửi preflight OPTIONS
    // (Google Apps Script không hỗ trợ OPTIONS nhưng hỗ trợ đầy đủ CORS trên POST đơn giản)
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload),
      redirect: 'follow'
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    return response.json();
  }

  // ==================== TIỆN ÍCH ====================
  function parseDigits(str) {
    return String(str || '').replace(/\D+/g, '');
  }

  function formatNumberVN(num) {
    const n = Math.round(Number(num) || 0);
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function formatLocalTime(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function showToast(msg, type = 'info') {
    toastEl.textContent = msg;
    toastEl.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    toastEl.classList.remove('hidden');

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 3200);
  }

  function haptic(pattern) {
    if (navigator.vibrate) {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Bỏ qua trên thiết bị không hỗ trợ
      }
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function decryptDefaultSheetUrl(pin) {
    try {
      if (!pin) return '';
      const cipherBytes = [];
      for (let i = 0; i < ENCRYPTED_DEFAULT_SHEET_HEX.length; i += 2) {
        cipherBytes.push(parseInt(ENCRYPTED_DEFAULT_SHEET_HEX.slice(i, i + 2), 16));
      }

      const streamBytes = [];
      let counter = 0;
      while (streamBytes.length < cipherBytes.length) {
        const blockHex = sha256(`chi-tieu-hai-dua-sheet-key:${pin}:${counter}`);
        for (let i = 0; i < blockHex.length; i += 2) {
          streamBytes.push(parseInt(blockHex.slice(i, i + 2), 16));
        }
        counter++;
      }

      const plainBytes = new Uint8Array(
        cipherBytes.map((b, idx) => b ^ streamBytes[idx])
      );
      return new TextDecoder().decode(plainBytes);
    } catch {
      return '';
    }
  }

  /**
   * Thuật toán SHA-256 thuần JS (chạy ổn định cả trên HTTPS, localhost, IP LAN và file://)
   */
  function sha256(ascii) {
    const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';

    const words = [];
    const utf8 = unescape(encodeURIComponent(ascii));
    const asciiBitLength = utf8.length * 8;

    let hash = (sha256.h = sha256.h || []);
    const k = (sha256.k = sha256.k || []);
    let primeCounter = k.length;

    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) {
          isComposite[i] = candidate;
        }
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }

    let str = utf8 + '\x80';
    while ((str.length % 64) - 56) str += '\x00';
    for (let i = 0; i < str.length; i++) {
      const j = str.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    let h = hash.slice(0, 8);
    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = h.slice(0);

      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];

        const a = h[0];
        const e = h[4];
        const temp1 =
          h[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & h[5]) ^ (~e & h[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);

        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));

        h = [(temp1 + temp2) | 0].concat(h);
        h[4] = (h[4] + temp1) | 0;
        h.pop();
      }

      for (let i = 0; i < 8; i++) {
        h[i] = (h[i] + oldHash[i]) | 0;
      }
    }

    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (h[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }
})();
