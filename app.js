/**
 * CHI TIÊU CỦA HAI ĐỨA 🫰 — FRONTEND APP (V3 — COOL THEME, DARK/LIGHT/AUTO & VNĐ)
 * - Chế độ giao diện: Sáng (Light) / Tối (Dark) / Tự động theo thiết bị (Auto)
 * - Đơn vị trên Sheet là nghìn đồng (1 = 1.000 VNĐ, 89021 = 89.021.000 VNĐ)
 *   -> Hiển thị đầy đủ dấu chấm hàng nghìn chuẩn VNĐ và tự động chấm hàng nghìn ngay khi nhập
 * - Bảng Long : Cột A & B [authorSlot = 0] | Bảng Trân : Cột D & E [authorSlot = 1]
 */

(() => {
  'use strict';

  const DEFAULT_SCRIPT_URL = '';

  const ENCRYPTED_DEFAULT_SHEET_HEX =
    '0d3c1f6201be20d5841e20a493efa5ee3b59235209e4ab3f528a2ec6b397580ddcdc2404f197fa9b7e85d932e8fa43a67ffff73a1226b23f316fdaa98550d5d55bdc9bdcb20697f2512c3663db936faf46e491f7ab2fc13f62b13537155cd5d138bf6223';
  let unlockedDefaultSheetUrl = '';

  const PIN_SALT = 'chi-tieu-hai-dua-v1:';
  const EXPECTED_PIN_HASH = '2cb05052fd6b7f0c23ce440986fc0449df2e5087f41ecfe18a2d8fbf9821e184';

  const STORAGE_KEYS = {
    CONFIG: 'cthd_config_v1',
    SESSION: 'cthd_pin_session_v1',
    SELECTED_SLOT: 'cthd_selected_slot_v2',
    LOCAL_HISTORY: 'cthd_local_history_v2',
    PENDING_QUEUE: 'cthd_pending_queue_v2',
    THEME_MODE: 'cthd_theme_mode_v1'
  };

  const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const DEFAULT_AMOUNT_HINT =
    'Nhập theo đơn vị nghìn đồng giống trên Sheet (VD: 35 → 35.000 VNĐ, 1.000 → 1.000.000 VNĐ)';

  // State
  let enteredPinBuffer = '';
  let activePin = '';
  let isSubmitting = false;
  let themeMode = localStorage.getItem(STORAGE_KEYS.THEME_MODE) || 'auto';
  let config = loadConfig();
  let selectedSlot = Number(localStorage.getItem(STORAGE_KEYS.SELECTED_SLOT));
  if (selectedSlot !== 0 && selectedSlot !== 1) {
    selectedSlot = 0;
  }

  // DOM Elements
  const metaThemeColor = document.getElementById('metaThemeColor');
  const themeSwitcher = document.getElementById('themeSwitcher');
  const themeBtns = Array.from(themeSwitcher.querySelectorAll('.theme-btn'));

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
  const upgradeScriptBanner = document.getElementById('upgradeScriptBanner');
  const queueBanner = document.getElementById('queueBanner');
  const queueText = document.getElementById('queueText');
  const retryQueueBtn = document.getElementById('retryQueueBtn');

  const monthTotalValue = document.getElementById('monthTotalValue');
  const authorBreakdown = document.getElementById('authorBreakdown');
  const refreshBtn = document.getElementById('refreshBtn');

  const expenseForm = document.getElementById('expenseForm');
  const authorSelector = document.getElementById('authorSelector');
  const editAuthorsBtn = document.getElementById('editAuthorsBtn');
  const amountInput = document.getElementById('amountInput');
  const clearAmountBtn = document.getElementById('clearAmountBtn');
  const amountUnitSuffix = document.getElementById('amountUnitSuffix');
  const amountPreview = document.getElementById('amountPreview');
  const noteInput = document.getElementById('noteInput');
  const submitBtn = document.getElementById('submitBtn');
  const submitBtnIcon = document.getElementById('submitBtnIcon');
  const submitBtnText = document.getElementById('submitBtnText');
  const historyList = document.getElementById('historyList');

  const settingsModal = document.getElementById('settingsModal');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const person1Input = document.getElementById('person1Input');
  const person2Input = document.getElementById('person2Input');
  const scriptUrlInput = document.getElementById('scriptUrlInput');
  const sheetUrlInput = document.getElementById('sheetUrlInput');
  const saveSettingsBtn = document.getElementById('saveSettingsBtn');
  const shareConfigBtn = document.getElementById('shareConfigBtn');

  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  const darkMediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  // ==================== KHỞI TẠO ====================
  init();

  function init() {
    initTheme();
    importSharedConfigFromUrl();
    bindPinEvents();
    bindAppEvents();

    const savedPin = restoreSessionPin();
    if (savedPin && sha256(PIN_SALT + savedPin) === EXPECTED_PIN_HASH) {
      activePin = savedPin;
      unlockApp();
    }
  }

  // ==================== CHẾ ĐỘ SÁNG / TỐI / TỰ ĐỘNG ====================
  function initTheme() {
    if (!['light', 'dark', 'auto'].includes(themeMode)) {
      themeMode = 'auto';
    }
    applyTheme(themeMode);

    themeSwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('.theme-btn');
      if (!btn) return;
      const nextMode = btn.dataset.themeMode;
      if (!nextMode) return;
      haptic(10);
      themeMode = nextMode;
      localStorage.setItem(STORAGE_KEYS.THEME_MODE, themeMode);
      applyTheme(themeMode);
    });

    if (darkMediaQuery) {
      const onSystemChange = () => {
        if (themeMode === 'auto') {
          applyTheme('auto');
        }
      };
      if (darkMediaQuery.addEventListener) {
        darkMediaQuery.addEventListener('change', onSystemChange);
      } else if (darkMediaQuery.addListener) {
        darkMediaQuery.addListener(onSystemChange);
      }
    }
  }

  function applyTheme(mode) {
    const isDark =
      mode === 'dark' ||
      (mode === 'auto' && darkMediaQuery && darkMediaQuery.matches);

    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');

    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', isDark ? '#0B1324' : '#0284C7');
    }

    themeBtns.forEach((btn) => {
      const active = btn.dataset.themeMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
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

    // Tự động chèn dấu chấm phân cách hàng nghìn ngay khi nhập số tiền
    amountInput.addEventListener('input', handleAmountTyping);

    clearAmountBtn.addEventListener('click', () => {
      amountInput.value = '';
      updateAmountUI('');
      amountInput.focus();
    });

    refreshBtn.addEventListener('click', () => {
      if (!config.scriptUrl) {
        openSettings(true);
        return;
      }
      flushPendingQueue().then(() => fetchRecentFromSheet(true));
    });

    retryQueueBtn.addEventListener('click', () => {
      flushPendingQueue(true);
    });

    expenseForm.addEventListener('submit', handleExpenseSubmit);
    saveSettingsBtn.addEventListener('click', handleSaveSettings);
    shareConfigBtn.addEventListener('click', handleShareConfig);

    window.addEventListener('online', () => {
      if (activePin && config.scriptUrl) {
        flushPendingQueue(true);
      }
    });
  }

  // ==================== NHẬP & HIỂN THỊ SỐ TIỀN VNĐ ====================
  function handleAmountTyping() {
    const formatted = formatThousandInput(amountInput.value);
    if (amountInput.value !== formatted) {
      amountInput.value = formatted;
    }
    updateAmountUI(formatted);
  }

  function updateAmountUI(formattedValue) {
    clearAmountBtn.classList.toggle('hidden', formattedValue.length === 0);

    const parsed = parseInputAmount(formattedValue);
    if (parsed === null) {
      amountUnitSuffix.textContent = '.000 VNĐ';
      amountPreview.textContent = DEFAULT_AMOUNT_HINT;
      return;
    }

    if (parsed === 0) {
      amountUnitSuffix.textContent = 'VNĐ';
      amountPreview.innerHTML = 'Thành tiền: <strong>0 VNĐ</strong>';
      return;
    }

    amountUnitSuffix.textContent = '.000 VNĐ';
    amountPreview.innerHTML = `Thành tiền: <strong>${escapeHtml(formatSheetUnitToVND(parsed))}</strong>`;
  }

  /**
   * Định dạng dấu chấm hàng nghìn khi người dùng gõ (VD: "1000" -> "1.000", "89021" -> "89.021")
   * Hỗ trợ cả dấu phẩy lẻ dưới nghìn nếu cần (VD: "42,5" -> 42.500 VNĐ)
   */
  function formatThousandInput(raw) {
    const withoutDots = String(raw || '').replace(/\./g, '');
    const cleaned = withoutDots.replace(/[^0-9,]/g, '');
    if (!cleaned) return '';

    const commaIdx = cleaned.indexOf(',');
    let intPart = commaIdx >= 0 ? cleaned.slice(0, commaIdx) : cleaned;
    const decPart =
      commaIdx >= 0 ? cleaned.slice(commaIdx + 1).replace(/,/g, '').slice(0, 3) : null;

    if (intPart.length > 1) {
      intPart = intPart.replace(/^0+/, '') || '0';
    } else if (intPart === '' && decPart !== null) {
      intPart = '0';
    }

    const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return decPart !== null ? `${formattedInt},${decPart}` : formattedInt;
  }

  function parseInputAmount(formattedStr) {
    const normalized = String(formattedStr || '').trim().replace(/\./g, '').replace(',', '.');
    if (normalized === '' || normalized === '.') return null;
    const n = Number(normalized);
    if (!Number.isFinite(n) || n < 0) return null;
    return n;
  }

  /**
   * Quy đổi giá trị lưu trên Sheet (đơn vị nghìn đồng) sang chuỗi hiển thị VNĐ đầy đủ dấu chấm
   * VD: 89021 -> "89.021.000 VNĐ" | 1075 -> "1.075.000 VNĐ" | 35 -> "35.000 VNĐ"
   */
  function formatSheetUnitToVND(sheetVal) {
    const n = Number(sheetVal);
    if (!Number.isFinite(n) || n === 0) return '0 VNĐ';
    const vnd = Math.round(n * 1000);
    return `${formatIntegerWithDots(vnd)} VNĐ`;
  }

  function formatIntegerWithDots(num) {
    const rounded = Math.round(Number(num) || 0);
    const sign = rounded < 0 ? '-' : '';
    const absStr = String(Math.abs(rounded));
    return sign + absStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  // ==================== CHỌN NGƯỜI NHẬP (CHỈ ICON + LONG / TRÂN) ====================
  function renderAuthors() {
    const slots = [
      { slot: 0, name: config.authors[0] || 'Long', icon: '👦' },
      { slot: 1, name: config.authors[1] || 'Trân', icon: '👧' }
    ];

    authorSelector.innerHTML = '';
    slots.forEach((item) => {
      const isActive = item.slot === selectedSlot;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'author-option' + (isActive ? ' active' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', isActive ? 'true' : 'false');

      btn.innerHTML = `<span>${item.icon}</span><span>${escapeHtml(item.name)}</span>`;

      btn.addEventListener('click', () => {
        haptic(10);
        selectedSlot = item.slot;
        localStorage.setItem(STORAGE_KEYS.SELECTED_SLOT, String(selectedSlot));
        renderAuthors();
      });

      authorSelector.appendChild(btn);
    });
  }

  // ==================== GỬI CHI TIÊU LÊN GOOGLE SHEET ====================
  async function handleExpenseSubmit(e) {
    e.preventDefault();
    if (isSubmitting) return;

    const amount = parseInputAmount(amountInput.value);
    const note = noteInput.value.trim();

    if (amount === null) {
      showToast('Vui lòng nhập số tiền hợp lệ!', 'error');
      amountInput.focus();
      return;
    }

    if (!note) {
      showToast('Vui lòng nhập ghi chú!', 'error');
      noteInput.focus();
      return;
    }

    if (!config.scriptUrl) {
      showToast('Hãy dán link Web App Apps Script trước khi lưu nhé!', 'error');
      openSettings(true);
      return;
    }

    setSubmittingState(true);

    const authorName = config.authors[selectedSlot] || (selectedSlot === 0 ? 'Long' : 'Trân');
    const payload = {
      action: 'add_v2',
      pin: activePin,
      sheetUrl: config.sheetUrl || unlockedDefaultSheetUrl,
      authorSlot: selectedSlot,
      author: authorName,
      amount: amount,
      note: note
    };

    let res = null;
    try {
      res = await postToAppsScript(config.scriptUrl, payload);
    } catch (networkErr) {
      enqueuePendingItem({
        authorSlot: selectedSlot,
        author: authorName,
        amount: amount,
        note: note
      });

      amountInput.value = '';
      noteInput.value = '';
      updateAmountUI('');
      renderHistoryFromCache();
      updatePendingQueueBanner();

      showToast('⚠️ Đang mất kết nối mạng — đã lưu tạm, bấm "Đồng bộ ngay" khi có mạng!', 'error');
      console.error(networkErr);
      setSubmittingState(false);
      return;
    }

    setSubmittingState(false);

    if (!res || !res.ok) {
      if (res && res.code === 'INVALID_PIN') {
        showToast('Mã PIN không khớp với Google Apps Script!', 'error');
        lockApp();
        return;
      }

      if (!res || !res.apiVersion || /add_v2/i.test(String(res.error || ''))) {
        upgradeScriptBanner.classList.remove('hidden');
        showToast('⚠️ Bạn chưa cập nhật Code.gs bản V2 trên Google Apps Script!', 'error');
        return;
      }

      showToast(res.error || 'Không thể ghi vào Google Sheet.', 'error');
      return;
    }

    upgradeScriptBanner.classList.add('hidden');
    haptic(25);

    const rowInfo = res.entry && res.entry.row ? ` (Hàng ${res.entry.row})` : '';
    showToast(`✅ Đã lưu ${formatSheetUnitToVND(amount)} cho ${authorName}${rowInfo}!`, 'success');

    amountInput.value = '';
    noteInput.value = '';
    updateAmountUI('');

    if (Array.isArray(res.entries)) {
      const grandTotal = res.grandTotal !== undefined ? res.grandTotal : 0;
      saveLocalHistory(res.entries, grandTotal, res.byAuthor || {});
      renderSummary(grandTotal, res.byAuthor || {});
      renderHistoryList(res.entries);
    }
  }

  function setSubmittingState(loading) {
    isSubmitting = loading;
    submitBtn.disabled = loading;
    submitBtnIcon.textContent = loading ? '⏳' : '✨';
    submitBtnText.textContent = loading ? 'Đang lưu vào Google Sheet...' : 'Lưu vào Google Sheet';
  }

  // ==================== ĐỒNG BỘ TỔNG QUAN & HÀNG ĐỢI ====================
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

      if (!res.apiVersion || res.apiVersion < 2) {
        upgradeScriptBanner.classList.remove('hidden');
        if (showFeedback) {
          showToast('⚠️ Hãy cập nhật mã Code.gs mới (V2) trên Apps Script!', 'error');
        }
        return;
      }

      upgradeScriptBanner.classList.add('hidden');

      const grandTotal = res.grandTotal !== undefined ? res.grandTotal : 0;
      saveLocalHistory(res.entries || [], grandTotal, res.byAuthor || {});
      renderSummary(grandTotal, res.byAuthor || {});
      renderHistoryList(res.entries || []);

      if (showFeedback) {
        showToast('✅ Đã đồng bộ dữ liệu mới nhất từ Google Sheet!', 'success');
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
          action: 'add_v2',
          pin: activePin,
          sheetUrl: config.sheetUrl || unlockedDefaultSheetUrl,
          authorSlot: item.authorSlot,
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
      const grandTotal = lastResult.grandTotal !== undefined ? lastResult.grandTotal : 0;
      saveLocalHistory(lastResult.entries, grandTotal, lastResult.byAuthor || {});
      renderSummary(grandTotal, lastResult.byAuthor || {});
      renderHistoryList(lastResult.entries);
    } else {
      renderHistoryFromCache();
    }

    if (showFeedback && remaining.length === 0) {
      showToast('✅ Đã đồng bộ toàn bộ khoản chờ lên Google Sheet!', 'success');
    }
  }

  // ==================== HIỂN THỊ TỔNG QUAN & CÁC DÒNG GẦN NHẤT ====================
  function renderSummary(grandTotal = 0, byAuthor = {}) {
    monthTotalValue.textContent = formatSheetUnitToVND(grandTotal);

    const p1Name = config.authors[0] || 'Long';
    const p2Name = config.authors[1] || 'Trân';
    const total1 = byAuthor.Long !== undefined ? byAuthor.Long : byAuthor[p1Name] || 0;
    const total2 = byAuthor['Trân'] !== undefined ? byAuthor['Trân'] : byAuthor[p2Name] || 0;

    if (!grandTotal && !total1 && !total2) {
      authorBreakdown.innerHTML = `<span class="breakdown-chip">Chưa có dữ liệu đồng bộ</span>`;
      return;
    }

    authorBreakdown.innerHTML = [
      `<span class="breakdown-chip">👦 ${escapeHtml(p1Name)}: ${formatSheetUnitToVND(total1)}</span>`,
      `<span class="breakdown-chip">👧 ${escapeHtml(p2Name)}: ${formatSheetUnitToVND(total2)}</span>`
    ].join('');
  }

  function renderHistoryList(entries = []) {
    const pending = getPendingQueue().map((item) => ({
      author: item.author,
      authorSlot: item.authorSlot,
      amount: item.amount,
      note: item.note,
      pending: true
    }));

    const combined = [...pending.reverse(), ...entries];

    if (combined.length === 0) {
      historyList.innerHTML = `<p class="empty-state">Chưa có dữ liệu đồng bộ. Hãy nhập khoản đầu tiên nhé! 🫰</p>`;
      return;
    }

    const p1Name = config.authors[0] || 'Long';
    const p2Name = config.authors[1] || 'Trân';

    historyList.innerHTML = combined
      .map((item) => {
        const isTran = item.authorSlot === 1 || /trân|tran/i.test(String(item.author || ''));
        const displayName = isTran ? p2Name : p1Name;
        const tagClass = isTran ? 'author-tag author-tag-tran' : 'author-tag';
        const rowLabel = item.row ? `Hàng ${item.row}` : '';

        return `
        <div class="history-item">
          <div class="history-left">
            <div class="history-note">${escapeHtml(item.note || '')}</div>
            <div class="history-meta">
              <span class="${tagClass}">${escapeHtml(displayName)}</span>
              ${item.pending ? '<span class="pending-tag">Chờ mạng</span>' : ''}
              ${rowLabel ? `<span>${escapeHtml(rowLabel)}</span>` : ''}
            </div>
          </div>
          <div class="history-amount">${formatSheetUnitToVND(item.amount)}</div>
        </div>
      `;
      })
      .join('');
  }

  function saveLocalHistory(entries, grandTotal, byAuthor) {
    localStorage.setItem(
      STORAGE_KEYS.LOCAL_HISTORY,
      JSON.stringify({ entries, grandTotal, byAuthor })
    );
  }

  function renderHistoryFromCache() {
    try {
      const cached = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_HISTORY) || 'null');
      if (cached) {
        renderSummary(cached.grandTotal || 0, cached.byAuthor || {});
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
      authors: ['Long', 'Trân']
    };

    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.CONFIG) || 'null');
      if (!saved) return defaults;

      let savedAuthors =
        Array.isArray(saved.authors) && saved.authors.length >= 2
          ? [saved.authors[0], saved.authors[1]]
          : defaults.authors;

      if (savedAuthors[0] === 'Anh' && savedAuthors[1] === 'Em') {
        savedAuthors = ['Long', 'Trân'];
      }

      return {
        scriptUrl: (saved.scriptUrl || DEFAULT_SCRIPT_URL).trim(),
        sheetUrl: (saved.sheetUrl || '').trim(),
        authors: savedAuthors
      };
    } catch {
      return defaults;
    }
  }

  function openSettings(focusScript = false, focusAuthors = false) {
    person1Input.value = config.authors[0] || 'Long';
    person2Input.value = config.authors[1] || 'Trân';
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
    const p1 = person1Input.value.trim() || 'Long';
    const p2 = person2Input.value.trim() || 'Trân';
    const authors = [p1, p2];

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
    renderHistoryFromCache();
    syncLinksAndConnectionStatus();

    if (!scriptUrl) {
      closeSettings();
      showToast('Đã lưu tên người nhập!', 'success');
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

      if (!res.apiVersion || res.apiVersion < 2) {
        upgradeScriptBanner.classList.remove('hidden');
        closeSettings();
        showToast('⚠️ Đã kết nối URL nhưng Apps Script vẫn là bản cũ! Hãy dán Code.gs V2.', 'error');
        return;
      }

      upgradeScriptBanner.classList.add('hidden');

      const grandTotal = res.grandTotal !== undefined ? res.grandTotal : 0;
      saveLocalHistory(res.entries || [], grandTotal, res.byAuthor || {});
      renderSummary(grandTotal, res.byAuthor || {});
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
    const p1 = person1Input.value.trim() || config.authors[0] || 'Long';
    const p2 = person2Input.value.trim() || config.authors[1] || 'Trân';
    const scriptUrl = scriptUrlInput.value.trim() || config.scriptUrl;
    const sheetUrl = sheetUrlInput.value.trim() || config.sheetUrl || unlockedDefaultSheetUrl;

    const sharePayload = {
      s: scriptUrl,
      g: sheetUrl,
      a: [p1, p2]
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
          authors:
            Array.isArray(decoded.a) && decoded.a.length >= 2
              ? [decoded.a[0], decoded.a[1]]
              : config.authors
        };
        localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(config));
      }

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

  // ==================== GIAO TIẾP APPS SCRIPT ====================
  async function postToAppsScript(url, payload) {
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
  function showToast(msg, type = 'info') {
    toastEl.textContent = msg;
    toastEl.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    toastEl.classList.remove('hidden');

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 3500);
  }

  function haptic(pattern) {
    if (navigator.vibrate) {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Bỏ qua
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
