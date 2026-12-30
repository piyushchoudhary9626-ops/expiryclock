(() => {
  'use strict';

  const STORAGE_KEY = 'shelfguard_app_v3';
  const CATALOG_KEY = 'shelfguard_barcode_catalog_v1';

  const DEFAULT_CATALOG = {
    '8901058851595': { name: 'Instant Noodles Pack', category: 'Groceries', days: 180, price: 14 },
    '8901725121112': { name: 'Iodized Salt 1kg', category: 'Groceries', days: 365, price: 28 },
    '8901262010023': { name: 'Salted Butter 100g', category: 'Dairy', days: 90, price: 58 },
    '8901491101837': { name: 'Classic Biscuit Pack', category: 'Bakery', days: 120, price: 10 },
    '8901396317203': { name: 'Antiseptic Liquid 250ml', category: 'Medicines', days: 540, price: 145 },
  };

  const CATEGORY_TIPS = {
    Dairy: 'Tip: Store refrigerated below 4°C; check seal before use.',
    Medicines: 'Tip: Keep in a cool, dry place away from direct sunlight.',
    Bakery: 'Tip: Keep airtight; prioritize consumption before staleness.',
    'Fruits & Veg': 'Tip: Separate ripe items to avoid faster spoilage.',
    Groceries: 'Tip: Store in dry airtight containers (FIFO rotation).',
    Cosmetics: 'Tip: Check Period-After-Opening (PAO) symbol on pack.',
    Beverages: 'Tip: Refrigerate once opened and consume within 48 hours.',
    Other: 'Tip: Label container with an ExpiryClock QR sticker.',
  };

  const CATEGORY_ICONS = {
    Dairy: '🥛',
    Medicines: '💊',
    Bakery: '🍞',
    'Fruits & Veg': '🥬',
    Groceries: '🛒',
    Cosmetics: '🧴',
    Beverages: '🥤',
    Other: '📦',
  };

  let store = loadLocalStore();
  let barcodeCatalog = loadCatalog();
  let serverHealth = { whatsappCloudConfigured: false, webhookConfigured: false, razorpayConfigured: false, online: false };
  let activeFilter = 'all';
  let activeCategoryFilter = 'all';
  let viewMode = localStorage.getItem('sg_view_mode') === 'compact' ? 'compact' : 'cards';
  let pageSize = 12;
  let currentPage = 1;
  let searchQuery = '';
  let sortBy = 'expiry';
  let signupType = 'home';
  let loginType = 'home';
  let selectedLoginUserId = null;
  let pendingDeleteUserId = null;
  let lastUndoAction = null;
  let toastTimer = null;
  let cameraStream = null;
  let scanFrameId = null;
  let html5Scanner = null;
  let pendingImportedItems = [];
  let selectedAppRating = 5;
  let returnUserIdBeforeSwitch = null;
  const LANG_META = {
    en: { short: 'EN', label: 'English', native: 'English', locale: 'en-IN' },
    hi: { short: 'हिं', label: 'Hindi', native: 'हिंदी', locale: 'hi-IN' },
    te: { short: 'తె', label: 'Telugu', native: 'తెలుగు', locale: 'te-IN' },
    ta: { short: 'த', label: 'Tamil', native: 'தமிழ்', locale: 'ta-IN' },
    mr: { short: 'म', label: 'Marathi', native: 'मराठी', locale: 'mr-IN' },
    gu: { short: 'ગુ', label: 'Gujarati', native: 'ગુજરાતી', locale: 'gu-IN' },
    bn: { short: 'বা', label: 'Bengali', native: 'বাংলা', locale: 'bn-IN' },
    kn: { short: 'ಕ', label: 'Kannada', native: 'ಕನ್ನಡ', locale: 'kn-IN' },
    ml: { short: 'മ', label: 'Malayalam', native: 'മലയാളം', locale: 'ml-IN' },
    pa: { short: 'ਪੰ', label: 'Punjabi', native: 'ਪੰਜਾਬੀ', locale: 'pa-IN' },
  };
  let currentTheme = localStorage.getItem('shelfguard_theme_v1') === 'dark' ? 'dark' : 'light';
  const savedLangPref = localStorage.getItem('shelfguard_lang_v1') || 'en';
  let currentLang = LANG_META[savedLangPref] ? savedLangPref : 'en';
  let selectedCalendarDate = '';
  let clearanceDiscountPct = 20;
  let clearanceSelectedIds = new Set();

  const $ = (id) => document.getElementById(id);

  function createDefaultStore() {
    return { activeUserId: null, users: [], metrics: { installs: 0 } };
  }

  async function sha256HexLocal(text) {
    if (window.ShelfGuardCloud?.sha256Hex) {
      return window.ShelfGuardCloud.sha256Hex(text);
    }
    const data = new TextEncoder().encode(String(text || ''));
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function normalizeUser(u) {
    const type = u?.type === 'shop' ? 'shop' : 'home';
    const rawWa = String(u?.whatsappNumber || '');
    const cleanWa = normalizeWhatsappLookup(rawWa) || rawWa.replace(/\D/g, '');
    const normalized = {
      id: String(u?.id || `usr_${Date.now()}`),
      type,
      accountName: String(u?.accountName || (type === 'shop' ? 'My Shop' : 'My Home')),
      whatsappNumber: cleanWa,
      pinHash: String(u?.pinHash || '').toLowerCase(),
      defaultReminderDays: Number(u?.defaultReminderDays || (type === 'shop' ? 15 : 3)),
      alertTime: /^\d{2}:\d{2}$/.test(String(u?.alertTime || '')) ? u.alertTime : '09:00',
      notificationsEnabled: u?.notificationsEnabled !== false,
      lastAlertDate: String(u?.lastAlertDate || ''),
      lastAlertSignature: String(u?.lastAlertSignature || ''),
      alertLogs: Array.isArray(u?.alertLogs) ? u.alertLogs.slice(0, 30) : [],
      isPro: Boolean(u?.isPro),
      proPlan: String(u?.proPlan || ''),
      discountRules: u?.discountRules ? normalizeDiscountRules(u.discountRules) : null,
      createdAt: String(u?.createdAt || new Date().toISOString()),
      items: Array.isArray(u?.items) ? u.items : [],
      history: Array.isArray(u?.history) ? u.history : [],
    };
    if (!normalized.pinHash && u?.pin) {
      normalized.pin = String(u.pin);
    }
    return normalized;
  }

  function sanitizeStoreForStorage(rawStore) {
    return {
      ...rawStore,
      users: (rawStore?.users || []).map((u) => {
        const { pin, ...safeUser } = u;
        return safeUser;
      }),
    };
  }

  async function ensureUserPinHashes() {
    let migrated = false;
    for (const u of store.users || []) {
      if (u.pin) {
        if (!u.pinHash) {
          u.pinHash = await sha256HexLocal(u.pin);
        }
        delete u.pin;
        migrated = true;
      }
    }
    if (migrated) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeStoreForStorage(store)));
    }
  }

  function deduplicateUsers(rawUsers) {
    const map = new Map();
    for (const raw of rawUsers) {
      const u = normalizeUser(raw);
      const key = `${u.whatsappNumber}|${u.type}`;
      const existing = map.get(key);
      if (!existing || u.items.length > existing.items.length) {
        map.set(key, u);
      }
    }
    return Array.from(map.values());
  }

  function normalizeStore(raw) {
    if (!raw || typeof raw !== 'object') return createDefaultStore();
    const users = Array.isArray(raw.users) ? deduplicateUsers(raw.users) : [];
    const activeExists = users.some((u) => u.id === raw.activeUserId);
    return {
      activeUserId: activeExists ? raw.activeUserId : null,
      users,
      metrics: { installs: Number(raw.metrics?.installs || 0) },
    };
  }

  function getActiveAccount() {
    if (!store.activeUserId) return null;
    return store.users.find((u) => u.id === store.activeUserId) || null;
  }

  function isShopAccount() {
    const acct = getActiveAccount();
    return Boolean(acct && acct.type === 'shop');
  }

  // ---------- Phone Normalization & Validation ----------
  function isObviousFakePhone(digitsStr) {
    const s = String(digitsStr || '').replace(/\D/g, '');
    if (!s || s.length < 7) return true;
    // Block all-identical digits (2222222222, 9999999999) and 7+ consecutive repeated digits
    if (/^(\d)\1+$/.test(s) || /(.)\1{6,}/.test(s)) return true;
    // Block very low-entropy alternating/repeated patterns (e.g. 9898989898, 9999988888)
    if (s.length >= 9 && new Set(s).size <= 2) return true;
    // Block long ascending/descending sequences (>= 7 consecutive +1 or -1 steps, e.g. 9876543210)
    let asc = 1;
    let desc = 1;
    for (let i = 1; i < s.length; i++) {
      const prev = s.charCodeAt(i - 1) - 48;
      const curr = s.charCodeAt(i) - 48;
      asc = curr === (prev + 1) % 10 ? asc + 1 : 1;
      desc = prev === (curr + 1) % 10 ? desc + 1 : 1;
      if (asc >= 8 || desc >= 8) return true;
    }
    return false;
  }

  function validateWhatsappInput(raw, isHi = false) {
    const trimmed = String(raw || '').trim();
    const hasPlus = trimmed.startsWith('+');
    const rawDigits = trimmed.replace(/\D/g, '');
    if (!rawDigits) {
      return {
        ok: false,
        digits: '',
        reason: isHi
          ? 'कृपया सही 10 अंकों का मोबाइल नंबर डालें।'
          : 'Please enter a valid 10-digit WhatsApp mobile number.',
      };
    }

    if (hasPlus) {
      if (rawDigits.startsWith('0') || rawDigits.length < 8 || rawDigits.length > 15) {
        return {
          ok: false,
          digits: '',
          reason: isHi
            ? 'अंतरराष्ट्रीय नंबर +CountryCode के साथ 8 से 15 अंकों का होना चाहिए।'
            : 'International number must include +CountryCode and be 8–15 digits total.',
        };
      }
      if (rawDigits.startsWith('91')) {
        const local = rawDigits.slice(2);
        if (!/^[6-9]\d{9}$/.test(local)) {
          return {
            ok: false,
            digits: '',
            reason: isHi
              ? 'भारतीय नंबर (+91) 10 अंकों का और 6, 7, 8 या 9 से शुरू होना चाहिए।'
              : 'Indian WhatsApp number (+91) must be 10 digits starting with 6, 7, 8, or 9.',
          };
        }
        if (isObviousFakePhone(local)) {
          return {
            ok: false,
            digits: '',
            reason: isHi
              ? 'कृपया असली WhatsApp नंबर डालें (नकली या एक जैसे अंक जैसे 9999999999 मान्य नहीं हैं)।'
              : 'Please enter a real WhatsApp mobile number (dummy or repeated patterns like 9999999999 are not allowed).',
          };
        }
        return { ok: true, digits: `91${local}`, reason: '' };
      }
      const sub = rawDigits.length > 10 ? rawDigits.slice(rawDigits.length - 10) : rawDigits;
      if (isObviousFakePhone(sub)) {
        return {
          ok: false,
          digits: '',
          reason: isHi
            ? 'कृपया असली WhatsApp नंबर डालें (नकली/रिपीटेड नंबर मान्य नहीं हैं)।'
            : 'Please enter a real WhatsApp mobile number (dummy or repeated patterns are not allowed).',
        };
      }
      return { ok: true, digits: rawDigits, reason: '' };
    }

    const noZero = rawDigits.replace(/^0+/, '');
    const local = noZero.length === 12 && noZero.startsWith('91') ? noZero.slice(2) : noZero;
    if (!/^[6-9]\d{9}$/.test(local)) {
      return {
        ok: false,
        digits: '',
        reason: isHi
          ? 'सही 10 अंकों का मोबाइल नंबर डालें जो 6–9 से शुरू हो (अन्य देश के लिए +CountryCode लगाएं)।'
          : 'Mobile number must be exactly 10 digits starting with 6–9 (use +CountryCode for outside India).',
      };
    }
    if (isObviousFakePhone(local)) {
      return {
        ok: false,
        digits: '',
        reason: isHi
          ? 'कृपया असली WhatsApp नंबर डालें (2222222222, 9999999999 या 9876543210 जैसे नंबर मान्य नहीं हैं)।'
          : 'Please enter a real WhatsApp number (dummy patterns like 9999999999 or 9876543210 are not allowed).',
      };
    }
    return { ok: true, digits: `91${local}`, reason: '' };
  }

  function normalizeWhatsapp(raw) {
    return validateWhatsappInput(raw).digits;
  }

  // Legacy lookup helper for logging into or deleting previously stored accounts
  function normalizeWhatsappLookup(raw) {
    const strict = normalizeWhatsapp(raw);
    if (strict) return strict;
    const digits = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
    if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
    if (digits.length >= 10 && digits.length <= 15) return digits;
    return '';
  }

  function formatDisplayWhatsapp(digits) {
    return digits ? `+${digits}` : 'Not linked';
  }

  // ---------- Date Helpers (Local Midnight) ----------
  function todayLocal() {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }

  function parseLocalDate(str) {
    if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return todayLocal();
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function formatDateInput(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function addDays(baseDate, days) {
    const d = new Date(baseDate.getTime());
    d.setDate(d.getDate() + Number(days || 0));
    return d;
  }

  function daysUntil(expiryStr) {
    const diffMs = parseLocalDate(expiryStr).getTime() - todayLocal().getTime();
    return Math.round(diffMs / 86400000);
  }

  function formatReadableDate(str) {
    return parseLocalDate(str).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  // ---------- Persistence ----------
  function loadLocalStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? normalizeStore(JSON.parse(raw)) : createDefaultStore();
    } catch {
      return createDefaultStore();
    }
  }

  function loadCatalog() {
    try {
      const raw = localStorage.getItem(CATALOG_KEY);
      return raw ? { ...DEFAULT_CATALOG, ...JSON.parse(raw) } : { ...DEFAULT_CATALOG };
    } catch {
      return { ...DEFAULT_CATALOG };
    }
  }

  function cloudEnabled() {
    return Boolean(window.ShelfGuardCloud && window.ShelfGuardCloud.isConfigured());
  }

  function apiBase() {
    return window.ShelfGuardCloud ? window.ShelfGuardCloud.getConfig().backendUrl : '';
  }

  let syncChain = Promise.resolve();
  async function saveStore(syncRemote = true) {
    const acct = getActiveAccount();
    if (acct && acct.pin) {
      if (!acct.pinHash) acct.pinHash = await sha256HexLocal(acct.pin);
      delete acct.pin;
    }
    const safeStore = sanitizeStoreForStorage(store);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safeStore));
    if (!syncRemote) return;

    const pushRemote = async () => {
      const latestAcct = getActiveAccount();
      const latestSafe = sanitizeStoreForStorage(store);
      if (cloudEnabled() && latestAcct && latestAcct.pinHash && !String(latestAcct.id).startsWith('demo_')) {
        try {
          await window.ShelfGuardCloud.syncAccount(latestAcct, { pinHash: latestAcct.pinHash });
        } catch {
          // Offline fallback continues via localStorage
        }
        return;
      }
      if (!cloudEnabled()) {
        try {
          await fetch(`${apiBase()}/api/store`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(latestSafe),
          });
        } catch {
          // Static hosting or offline mode uses localStorage seamlessly
        }
      }
    };

    syncChain = syncChain.then(pushRemote, pushRemote);
    await syncChain;
  }

  async function fetchServerStatusAndHydrate() {
    try {
      const healthRes = await fetch(`${apiBase()}/api/health`);
      if (healthRes.ok) {
        const h = await healthRes.json();
        serverHealth = {
          online: true,
          whatsappCloudConfigured: Boolean(h.whatsappCloudConfigured),
          webhookConfigured: Boolean(h.webhookConfigured),
          razorpayConfigured: Boolean(h.razorpayConfigured),
        };
      }
    } catch {
      serverHealth = { online: false, whatsappCloudConfigured: false, webhookConfigured: false, razorpayConfigured: false };
    }

    if (!cloudEnabled()) {
      try {
        const res = await fetch(`${apiBase()}/api/store`);
        if (res.ok) {
          const remote = normalizeStore(await res.json());
          if (remote.users.length > 0 && store.users.length === 0) {
            store = remote;
            await ensureUserPinHashes();
            localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeStoreForStorage(store)));
            render();
          }
        }
      } catch {
        // Ignore when served without Node backend
      }
    }

    const active = getActiveAccount();
    if (active && cloudEnabled() && window.ShelfGuardCloud?.checkProStatus) {
      try {
        const proRes = await window.ShelfGuardCloud.checkProStatus(active.id);
        if (proRes && proRes.ok && Boolean(proRes.isPro) !== Boolean(active.isPro)) {
          active.isPro = Boolean(proRes.isPro);
          active.proPlan = proRes.proPlan || active.proPlan || '';
          saveStore(false);
          render();
        }
      } catch {
        // Ignore if sg_check_pro SQL is not created yet
      }
    }
  }

  // ---------- Auth View (Sign Up & Log In) ----------
  let signupOtpState = null;
  let forgotPinOtpState = null;
  let deleteOtpState = null;

  function resetSignupOtpUi() {
    signupOtpState = null;
    if ($('signupOtpBox')) $('signupOtpBox').classList.add('hidden');
    if ($('signupOtpInput')) $('signupOtpInput').value = '';
    if ($('signupWhatsapp')) $('signupWhatsapp').readOnly = false;
    if ($('btnSignupSubmit')) $('btnSignupSubmit').textContent = '🚀 Create Account & Continue';
  }

  function resetForgotOtpUi() {
    forgotPinOtpState = null;
    if ($('loginForgotOtpWrap')) $('loginForgotOtpWrap').classList.add('hidden');
    if ($('btnResendForgotOtp')) $('btnResendForgotOtp').classList.add('hidden');
    if ($('resetOtpInput')) $('resetOtpInput').value = '';
    if ($('btnApplyLoginReset')) $('btnApplyLoginReset').textContent = '📲 Send WhatsApp OTP';
  }

  function resetDeleteOtpUi() {
    deleteOtpState = null;
    if ($('deleteOtpPanel')) $('deleteOtpPanel').classList.add('hidden');
    if ($('deleteOtpInput')) $('deleteOtpInput').value = '';
    if ($('deleteOtpError')) $('deleteOtpError').classList.add('hidden');
  }

  async function postOtpEndpoint(endpoint, payload, { buttonEl, loadingText, timeoutMs = 45000 } = {}) {
    const base = apiBase();
    if (!base) return { ok: false, error: 'NO_BACKEND', message: 'Backend server URL is not configured.' };
    const origText = buttonEl ? buttonEl.textContent : '';
    if (buttonEl) {
      buttonEl.disabled = true;
      if (loadingText) buttonEl.textContent = loadingText;
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`${base}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl ? ctrl.signal : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        let friendlyMsg = data.message || data.error || 'OTP request failed.';
        if (data.detail) {
          try {
            const parsed = JSON.parse(data.detail);
            const code = parsed?.error?.code;
            if (code === 131030) {
              friendlyMsg = 'Meta Test Mode (#131030): This number is not in Meta API Allowed List yet (or add your live Business Phone Number in Meta).';
            } else if (code === 131047) {
              friendlyMsg = 'Meta requires an approved OTP Template (set WHATSAPP_OTP_TEMPLATE_NAME on Render, or message the business number once first).';
            } else if (code === 132001 || code === 132000) {
              friendlyMsg = `Meta Template error (#${code}): Check WHATSAPP_OTP_TEMPLATE_NAME & language in Render.`;
            } else if (parsed?.error?.message) {
              friendlyMsg = `${friendlyMsg} (${parsed.error.message})`;
            }
          } catch {
            // keep base message
          }
        }
        return {
          ok: false,
          error: data.error || `HTTP_${res.status}`,
          message: friendlyMsg,
          detail: data.detail || '',
        };
      }
      return data;
    } catch (err) {
      const timedOut = err?.name === 'AbortError';
      return {
        ok: false,
        error: timedOut ? 'TIMEOUT' : 'NETWORK_ERROR',
        message: timedOut
          ? 'Server took too long to wake up — please tap again in a few seconds.'
          : 'Could not reach WhatsApp OTP server. Please check internet and try again.',
      };
    } finally {
      if (timer) clearTimeout(timer);
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = origText;
      }
    }
  }

  function showAuthTab(tab) {
    const isSignup = tab === 'signup';
    $('tabSignup').classList.toggle('active', isSignup);
    $('tabLogin').classList.toggle('active', !isSignup);
    $('signupForm').classList.toggle('hidden', !isSignup);
    $('loginForm').classList.toggle('hidden', isSignup);
    $('signupError').classList.add('hidden');
    $('loginError').classList.add('hidden');
    resetSignupOtpUi();
    resetForgotOtpUi();
    if (!isSignup) renderSavedLoginChips();
  }

  function setSignupType(type) {
    signupType = type === 'shop' ? 'shop' : 'home';
    $('signupTypeHome').classList.toggle('active', signupType === 'home');
    $('signupTypeShop').classList.toggle('active', signupType === 'shop');
    $('signupNameLabel').textContent =
      signupType === 'shop' ? 'Shop / Business Name *' : 'Full Name / Home Name *';
    $('signupName').placeholder =
      signupType === 'shop' ? 'e.g. Green Mart Kirana' : 'e.g. Rahul Home Kitchen';
    $('signupRemindDays').value = signupType === 'shop' ? '15' : '3';
    resetSignupOtpUi();
  }

  function setLoginType(type) {
    loginType = type === 'shop' ? 'shop' : 'home';
    $('loginTypeHome').classList.toggle('active', loginType === 'home');
    $('loginTypeShop').classList.toggle('active', loginType === 'shop');
    resetForgotOtpUi();
  }

  function showDeleteForgotMode(showForgot) {
    resetDeleteOtpUi();
    $('deletePinGroup').classList.toggle('hidden', showForgot);
    $('deletePinActions').classList.toggle('hidden', showForgot);
    $('deleteForgotPanel').classList.toggle('hidden', !showForgot);
    $('deleteAccountPin').required = !showForgot;
    $('deleteAccountError').classList.add('hidden');
    $('deleteRecoveryError').classList.add('hidden');
  }

  let isDeletingAccount = false;
  async function executeDeleteAccount(target, auth = {}) {
    if (isDeletingAccount) return;
    isDeletingAccount = true;
    try {
      if (cloudEnabled() && !String(target.id).startsWith('demo_')) {
        const res = await window.ShelfGuardCloud.deleteAccount(target.id, auth);
        if (!res.ok && res.error !== 'NOT_FOUND') {
          showToast('Cloud delete verification failed.');
          return;
        }
      }
      store.users = store.users.filter((u) => u.id !== target.id);
      if (store.activeUserId === target.id) {
        store.activeUserId = null;
      }
      if (selectedLoginUserId === target.id) {
        selectedLoginUserId = null;
      }
      pendingDeleteUserId = null;
      saveStore();
      closeModal('deleteAccountModal');
      closeModal('settingsModal');
      closeModal('accountModal');
      render();
      showToast(`Deleted account "${target.accountName}".`);
    } finally {
      isDeletingAccount = false;
    }
  }

  function deleteAccountById(userId) {
    const target = store.users.find((u) => u.id === userId);
    if (!target) return false;
    pendingDeleteUserId = userId;
    const typeLabel = target.type === 'shop' ? 'Shop Account' : 'Home Account';
    const last4 = String(target.whatsappNumber || '').slice(-4);
    $('deleteAccountSummary').textContent =
      `You are about to permanently delete "${target.accountName}" (${typeLabel}, +${target.whatsappNumber}) and all ${target.items.length} item(s).`;
    $('deleteMaskedHint').textContent =
      `Enter your full registered WhatsApp number ending in ••••${last4}, then verify the 6-digit WhatsApp OTP.`;
    $('deleteAccountPin').value = '';
    $('deleteRecoveryWhatsapp').value = '';
    showDeleteForgotMode(false);
    openModal('deleteAccountModal');
    setTimeout(() => $('deleteAccountPin').focus(), 50);
    return true;
  }

  function renderSavedLoginChips() {
    const box = $('savedAccountsBox');
    const list = $('savedAccountsList');
    list.innerHTML = '';
    if (store.users.length === 0) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    for (const user of store.users) {
      const wrap = document.createElement('div');
      wrap.className = 'saved-account-pill';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'saved-account-chip';
      const icon = user.type === 'shop' ? '🏪' : '🏠';
      btn.textContent = `${icon} ${user.accountName} (+${user.whatsappNumber})`;
      btn.addEventListener('click', () => {
        selectedLoginUserId = user.id;
        setLoginType(user.type);
        $('loginWhatsapp').value = user.whatsappNumber;
        $('loginPin').value = '';
        $('loginPin').focus();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'chip-delete-btn';
      delBtn.title = `Delete ${user.accountName}`;
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => deleteAccountById(user.id));

      wrap.appendChild(btn);
      wrap.appendChild(delBtn);
      list.appendChild(wrap);
    }
  }

  function openAccountSwitcherModal() {
    const list = $('modalAccountsList');
    list.innerHTML = '';
    for (const user of store.users) {
      const row = document.createElement('div');
      row.className = 'account-row-wrap';

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `account-option-card${user.id === store.activeUserId ? ' selected' : ''}`;
      const icon = user.type === 'shop' ? '🏪' : '🏠';
      const label = user.type === 'shop' ? 'Shop Account' : 'Home Account';
      card.innerHTML = `
        <div class="account-option-head">
          <span class="account-emoji">${icon}</span>
          <div>
            <strong>${escapeHtml(user.accountName)} (${label})</strong>
            <span class="account-meta">${user.items.length} active items • +${escapeHtml(user.whatsappNumber)}</span>
          </div>
        </div>
        <p>${user.id === store.activeUserId ? 'Currently active account' : 'Click to switch to this account'}</p>
      `;
      card.addEventListener('click', () => {
        store.activeUserId = user.id;
        activeFilter = 'all';
        searchQuery = '';
        $('searchInput').value = '';
        saveStore();
        closeModal('accountModal');
        render();
        runAutoExpiryEngine();
        showToast(`Switched to ${user.accountName}`);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'account-delete-btn';
      delBtn.title = `Delete ${user.accountName}`;
      delBtn.textContent = '🗑️';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteAccountById(user.id);
      });

      row.appendChild(card);
      row.appendChild(delBtn);
      list.appendChild(row);
    }
    openModal('accountModal');
  }

  // ---------- Item Classification ----------
  function getItemStatus(item) {
    const acct = getActiveAccount();
    const left = daysUntil(item.expiryDate);
    const threshold = Number(item.remindDays ?? acct?.defaultReminderDays ?? 3);
    if (left < 0) return { key: 'expired', left, label: `Expired ${Math.abs(left)}d ago` };
    if (left === 0) return { key: 'soon', left, label: 'Expires Today!' };
    if (left <= threshold) return { key: 'soon', left, label: `${left}d left` };
    return { key: 'safe', left, label: `${left}d left` };
  }

  // ---------- Rendering ----------
  function render() {
    const acct = getActiveAccount();
    const isLoggedIn = Boolean(acct);

    $('authView').classList.toggle('hidden', isLoggedIn);
    $('appShell').classList.toggle('hidden', !isLoggedIn);

    if (!isLoggedIn) {
      const backBtn = $('btnBackToAppFromAuth');
      const prevUser = returnUserIdBeforeSwitch
        ? store.users.find((u) => u.id === returnUserIdBeforeSwitch)
        : null;
      if (backBtn) {
        if (prevUser) {
          backBtn.textContent = `← Back to ${prevUser.accountName}`;
          backBtn.classList.remove('hidden');
        } else {
          backBtn.classList.add('hidden');
        }
      }
      renderSavedLoginChips();
      return;
    }

    const shop = acct.type === 'shop';
    const defaultDays = Number(acct.defaultReminderDays || (shop ? 15 : 3));

    $('appShell').classList.toggle('theme-shop', shop);
    $('accountSubtitle').textContent = shop
      ? `${acct.accountName} • Shop Account`
      : `${acct.accountName} • Home Account`;

    const strip = $('accountStrip');
    strip.classList.toggle('is-shop', shop);
    $('activeAccountBadge').textContent = shop ? 'SHOP ACCOUNT' : 'HOME ACCOUNT';
    $('activeAccountDesc').textContent = shop
      ? `${acct.accountName}: Batches, racks & clearance tracking.`
      : `${acct.accountName}: Household groceries, dairy & medicines.`;
    $('activeWaPill').textContent = `💬 WhatsApp Alerts: ${formatDisplayWhatsapp(acct.whatsappNumber)}`;

    if ($('searchInput')) {
      const ui = I18N_UI[currentLang] || I18N_UI.en;
      $('searchInput').placeholder = shop ? (ui.search_ph || I18N_UI.en.search_ph) : (ui.search_ph_home || ui.search_ph || I18N_UI.en.search_ph_home);
    }
    if ($('stickerModalSubtitle')) {
      $('stickerModalSubtitle').textContent = currentLang === 'hi'
        ? (shop
            ? 'पैकेट, डिब्बे या दुकान की शेल्फ पर चिपकाने के लिए QR स्टिकर बनाएं — स्कैन करते ही पूरी डिटेल भर जाएगी।'
            : 'रसोई के डिब्बों, दवाइयों या घर के सामान के लिए QR स्टिकर बनाएं — स्कैन करते ही पूरी डिटेल भर जाएगी।')
        : (shop
            ? 'Print and attach a scannable label to packs, boxes, or shop shelves. Scanning it auto-fills item details in ExpiryClock.'
            : 'Print and attach a scannable label to kitchen jars, containers, or medicine boxes. Scanning it auto-fills details in ExpiryClock.');
    }

    $('statSoonHint').textContent = `Within ${defaultDays} days`;
    $('statSafeHint').textContent = `> ${defaultDays} days left`;
    document.querySelectorAll('.shop-only').forEach((el) => el.classList.toggle('hidden', !shop));

    let soonCount = 0;
    let expiredCount = 0;
    let safeCount = 0;
    let soonValue = 0;
    let expiredValue = 0;
    const urgentItems = [];

    for (const item of acct.items) {
      const st = getItemStatus(item);
      const val = Number(item.price || 0) * Number(item.qty || 1);
      if (st.key === 'expired') {
        expiredCount++;
        expiredValue += val;
        urgentItems.push({ item, st });
      } else if (st.key === 'soon') {
        soonCount++;
        soonValue += val;
        urgentItems.push({ item, st });
      } else {
        safeCount++;
      }
    }

    const savedList = acct.history.filter((h) => h.outcome === 'used');
    const savedValue = Math.round(
      savedList.reduce((acc, h) => acc + Number(h.price || 0) * Number(h.qty || 1), 0) * 100
    ) / 100;
    const removedExpiredList = acct.history.filter((h) => h.outcome === 'removed');
    const pastLossValue = removedExpiredList.reduce((acc, h) => acc + Number(h.price || 0) * Number(h.qty || 1), 0);
    const totalLossValue = Math.round((expiredValue + pastLossValue) * 100) / 100;
    const totalLossCount = expiredCount + removedExpiredList.length;

    $('statSoon').textContent = String(soonCount);
    $('statExpired').textContent = String(expiredCount);
    $('statSafe').textContent = String(safeCount);
    $('statSaved').textContent = `₹${savedValue}`;
    if ($('statLoss')) $('statLoss').textContent = `₹${totalLossValue}`;
    if ($('statLossCount')) {
      $('statLossCount').textContent = currentLang === 'hi'
        ? `${totalLossCount} एक्सपायर से नुकसान`
        : `${totalLossCount} expired so far`;
    }
    if ($('statLossCard')) {
      $('statLossCard').dataset.filter = expiredCount > 0 ? 'expired' : 'history';
    }
    $('statSoonHint').textContent = soonValue > 0
      ? (shop ? `Within ${defaultDays}d • ₹${soonValue} risk` : `Within ${defaultDays}d • ₹${soonValue} value`)
      : `Within ${defaultDays} days`;
    $('statExpiredHint').textContent = expiredValue > 0
      ? (shop ? `₹${expiredValue} loss risk` : `₹${expiredValue} expired`)
      : 'Needs attention';
    $('statSavedCount').textContent = currentLang === 'hi'
      ? `${savedList.length} ${shop ? 'बिके' : 'इस्तेमाल हुए'}`
      : `${savedList.length} item${savedList.length === 1 ? '' : 's'} ${shop ? 'sold' : 'used'}`;
    $('alertCountBadge').textContent = String(soonCount + expiredCount);

    $('btnBulkClearExpired').classList.toggle('hidden', expiredCount === 0 || activeFilter === 'history');

    const banner = $('reminderBanner');
    const permGranted = 'Notification' in window && Notification.permission === 'granted';
    $('btnEnableBrowserPush').classList.toggle('hidden', permGranted || !('Notification' in window));

    if (urgentItems.length > 0) {
      banner.classList.remove('hidden');
      $('reminderHeadline').textContent = shop
        ? expiredCount > 0
          ? `🏪 Shop Stock Alert: ${expiredCount} expired, ${soonCount} near expiry`
          : `🏪 Shop Stock Alert: ${soonCount} batch(es) near expiry`
        : expiredCount > 0
          ? `🏠 Home Reminder: ${expiredCount} expired, ${soonCount} expiring soon`
          : `🏠 Home Reminder: ${soonCount} item(s) expiring soon`;
      $('autoAlertStatusLine').textContent = permGranted
        ? `🟢 Auto-notifications active • Daily check at ${acct.alertTime || '09:00'}`
        : `🟡 Allow browser notifications once so alerts pop up automatically at ${acct.alertTime || '09:00'}`;
    } else {
      banner.classList.add('hidden');
    }

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === activeFilter);
    });

    document.querySelectorAll('.stat-card').forEach((card) => {
      card.classList.toggle('active-filter', card.dataset.filter === activeFilter);
    });

    const urgentTotal = soonCount + expiredCount;
    const mnavBadge = $('mnavExpiringBadge');
    mnavBadge.textContent = String(urgentTotal);
    mnavBadge.classList.toggle('hidden', urgentTotal === 0);

    syncMobileNavActive();
    syncProUi(acct);
    if ($('btnBannerClearance')) {
      $('btnBannerClearance').classList.toggle('hidden', !shop);
    }
    renderWeeklyCalendarAndSummary(acct);
    renderList();
  }

  function syncMobileNavActive(forcedId = null) {
    const stickerOpen = !$('stickerModal').classList.contains('hidden');
    const settingsOpen = !$('settingsModal').classList.contains('hidden');
    const activeId =
      forcedId ||
      (stickerOpen
        ? 'mnavSticker'
        : settingsOpen
          ? 'mnavSettings'
          : activeFilter === 'soon'
            ? 'mnavSoon'
            : activeFilter === 'all'
              ? 'mnavAll'
              : null);

    document.querySelectorAll('#mobileNav .mnav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.id === activeId);
    });
  }

  function sortActiveEntries(entries) {
    const copy = [...entries];
    if (sortBy === 'newest') {
      copy.sort((a, b) => Number(b.item.createdAt || 0) - Number(a.item.createdAt || 0));
    } else if (sortBy === 'value') {
      copy.sort(
        (a, b) =>
          Number(b.item.price || 0) * Number(b.item.qty || 1) -
          Number(a.item.price || 0) * Number(a.item.qty || 1)
      );
    } else if (sortBy === 'name') {
      copy.sort((a, b) => a.item.name.localeCompare(b.item.name));
    } else {
      copy.sort((a, b) => a.st.left - b.st.left);
    }
    return copy;
  }

  function renderList() {
    const acct = getActiveAccount();
    if (!acct) return;
    const shop = acct.type === 'shop';
    const container = $('itemsList');
    const empty = $('emptyState');
    const q = searchQuery.trim();

    let rows = [];
    if (activeFilter === 'history') {
      rows = [...acct.history].sort((a, b) => new Date(b.closedAt) - new Date(a.closedAt));
    } else {
      const filtered = acct.items
        .map((item) => ({ item, st: getItemStatus(item) }))
        .filter(({ st }) => activeFilter === 'all' || st.key === activeFilter);
      rows = sortActiveEntries(filtered);
    }

    if (q) {
      rows = rows
        .map((entry, idx) => {
          const obj = activeFilter === 'history' ? entry : entry.item;
          return { entry, idx, score: smartSearchScore(obj, q) };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => (b.score - a.score) || (a.idx - b.idx))
        .map((x) => x.entry);
    }

    // Build dynamic category filter counts for the current list
    const catSelect = $('categoryFilterSelect');
    if (catSelect) {
      const catCounts = new Map();
      for (const entry of rows) {
        const obj = activeFilter === 'history' ? entry : entry.item;
        const cat = String(obj.category || 'Other').trim() || 'Other';
        catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
      }
      catSelect.innerHTML = '';
      const allOpt = document.createElement('option');
      allOpt.value = 'all';
      allOpt.textContent = `All Categories (${rows.length})`;
      catSelect.appendChild(allOpt);

      for (const [cat, cnt] of Array.from(catCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = `${cat} (${cnt})`;
        catSelect.appendChild(opt);
      }
      if (activeCategoryFilter !== 'all' && !catCounts.has(activeCategoryFilter)) {
        activeCategoryFilter = 'all';
      }
      catSelect.value = activeCategoryFilter;
    }

    if (activeCategoryFilter !== 'all') {
      rows = rows.filter((entry) => {
        const obj = activeFilter === 'history' ? entry : entry.item;
        return (String(obj.category || 'Other').trim() || 'Other') === activeCategoryFilter;
      });
    }

    if (selectedCalendarDate) {
      rows = rows.filter((entry) => {
        const obj = activeFilter === 'history' ? entry : entry.item;
        return obj.expiryDate === selectedCalendarDate;
      });
    }

    const ui = I18N_UI[currentLang] || I18N_UI.en;
    const SECTION_TITLES = {
      all: ui.sec_all || 'All Active Items',
      soon: ui.sec_soon || 'Expiring Soon',
      expired: ui.sec_expired || 'Expired Items',
      safe: ui.sec_safe || 'Fresh / Safe Items',
      history: ui.sec_history || 'Completed History',
    };
    const baseTitle = SECTION_TITLES[activeFilter] || 'Items';
    $('listSectionTitle').textContent = selectedCalendarDate
      ? `${baseTitle} (${formatReadableDate(selectedCalendarDate)})`
      : baseTitle;
    $('listCountPill').textContent = `${rows.length} ${ui.items_word || (rows.length === 1 ? 'item' : 'items')}`;

    const isCompact = viewMode === 'compact';
    container.classList.toggle('is-compact', isCompact);
    $('btnViewCards').classList.toggle('active', !isCompact);
    $('btnViewCompact').classList.toggle('active', isCompact);

    const pagBar = $('paginationBar');
    container.innerHTML = '';
    if (rows.length === 0) {
      if (pagBar) pagBar.classList.add('hidden');
      empty.classList.remove('hidden');
      $('emptyTitle').textContent =
        activeFilter === 'history'
          ? `No completed items in ${acct.accountName}`
          : `No items in ${acct.accountName}`;
      $('emptyDesc').textContent =
        activeFilter === 'history'
          ? (shop ? 'Items you mark as Sold will appear here.' : 'Items you mark as Finished will appear here.')
          : 'Scan a QR/barcode or click "Add Item" to create your first entry.';
      return;
    }

    empty.classList.add('hidden');

    const limit = pageSize === 'all' ? rows.length : Math.max(1, Number(pageSize || 12));
    const totalPages = Math.max(1, Math.ceil(rows.length / limit));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIdx = (currentPage - 1) * limit;
    const endIdx = Math.min(rows.length, startIdx + limit);
    const pageRows = rows.slice(startIdx, endIdx);

    const frag = document.createDocumentFragment();
    for (const entry of pageRows) {
      if (activeFilter === 'history') {
        frag.appendChild(buildHistoryCard(entry));
      } else {
        frag.appendChild(buildActiveCard(entry.item, entry.st, shop));
      }
    }
    container.appendChild(frag);

    if (pagBar) {
      pagBar.classList.remove('hidden');
      $('paginationInfo').textContent = `Showing ${startIdx + 1}–${endIdx} of ${rows.length}`;
      $('pageIndicator').textContent = `${currentPage} / ${totalPages}`;
      $('btnPagePrev').disabled = currentPage <= 1;
      $('btnPageNext').disabled = currentPage >= totalPages;
      $('pageSizeSelect').value = String(pageSize);
    }
  }

  function buildActiveCard(item, st, shop) {
    const card = document.createElement('article');
    card.className = `item-card status-${st.key}`;

    const pillClass =
      st.key === 'expired' ? 'pill-expired' : st.key === 'soon' ? 'pill-soon' : 'pill-safe';
    const acct = getActiveAccount();
    const canOfferDiscount = shop && isItemDiscountEligible(item, st, acct);
    const ui = I18N_UI[currentLang] || I18N_UI.en;
    const finishLabel = shop ? (ui.act_sold || 'Mark Sold') : (ui.act_finished || 'Mark Finished');
    const waLabel = canOfferDiscount ? (ui.act_offer || '🏷️ Offer') : (ui.act_share || 'Share');
    const editLabel = ui.act_edit || 'Edit';
    const stickerLabel = ui.act_sticker || 'Sticker';
    const deleteLabel = ui.act_delete || 'Delete';
    const catIcon = CATEGORY_ICONS[item.category] || '📦';
    const barColor = st.key === 'expired' ? 'var(--danger)' : st.key === 'soon' ? 'var(--warn)' : 'var(--ok)';
    const barPct = st.left <= 0 ? 100 : Math.max(10, Math.min(100, Math.round((st.left / 30) * 100)));

    card.innerHTML = `
      <div class="item-top">
        <div class="item-identity">
          <span class="cat-avatar" aria-hidden="true">${catIcon}</span>
          <div>
            <h3 class="item-title">${escapeHtml(item.name)}</h3>
            <span class="item-cat">${escapeHtml(item.category)}${item.code ? ` • #${escapeHtml(item.code.slice(0, 18))}` : ''}</span>
          </div>
        </div>
        <span class="status-pill ${pillClass}">${escapeHtml(st.label)}</span>
      </div>
      <div class="freshness-bar" aria-hidden="true">
        <div class="freshness-fill" style="width:${barPct}%;background:${barColor}"></div>
      </div>
      <div class="item-meta">
        <span class="meta-chip">Exp: ${formatReadableDate(item.expiryDate)}</span>
        ${item.price ? `<span class="meta-chip">₹${Math.round(Number(item.price) * Number(item.qty || 1) * 100) / 100}</span>` : ''}
        ${shop && item.batch ? `<span class="meta-chip">Batch: ${escapeHtml(item.batch)}</span>` : ''}
        ${shop && item.rack ? `<span class="meta-chip">Rack: ${escapeHtml(item.rack)}</span>` : ''}
        <span class="qty-stepper" title="Adjust quantity">
          <button type="button" class="qty-btn" data-action="dec">−</button>
          <strong>${item.qty || 1}${item.unit && item.unit !== 'pcs' ? ` ${escapeHtml(item.unit)}` : ''}</strong>
          <button type="button" class="qty-btn" data-action="inc">+</button>
        </span>
      </div>
      ${item.notes ? `<div class="muted-note" style="margin:0;font-size:0.75rem">${escapeHtml(item.notes)}</div>` : ''}
      <div class="item-actions">
        <button type="button" class="btn btn-sm btn-finish" data-action="finish">${finishLabel}</button>
        <button type="button" class="btn btn-sm btn-outline" data-action="edit">${editLabel}</button>
        ${shop ? `<button type="button" class="btn btn-sm btn-outline" data-action="sticker">${stickerLabel}</button>` : ''}
        <button type="button" class="btn btn-sm btn-outline" data-action="whatsapp">${waLabel}</button>
        <button type="button" class="btn btn-sm btn-danger-outline" data-action="delete">${deleteLabel}</button>
      </div>
    `;

    card.querySelector('[data-action="dec"]')?.addEventListener('click', () => adjustQty(item.id, -1));
    card.querySelector('[data-action="inc"]')?.addEventListener('click', () => adjustQty(item.id, 1));
    card.querySelector('[data-action="finish"]')?.addEventListener('click', () => requestMarkFinished(item.id, 'used'));
    card.querySelector('[data-action="whatsapp"]')?.addEventListener('click', () => shareSingleWhatsApp(item, st));
    card.querySelector('[data-action="sticker"]')?.addEventListener('click', () => openStickerForItem(item));
    card.querySelector('[data-action="edit"]')?.addEventListener('click', () => openItemModal(item));
    card.querySelector('[data-action="delete"]')?.addEventListener('click', () => requestRemoveItem(item.id));
    return card;
  }

  function buildHistoryCard(entry) {
    const card = document.createElement('article');
    card.className = 'item-card status-history';
    const shop = isShopAccount();
    const hi = currentLang === 'hi';
    const outcomeText = entry.outcome === 'used'
      ? (hi ? (shop ? 'बिक गया' : 'इस्तेमाल हुआ') : (shop ? 'Sold' : 'Used / Finished'))
      : (hi ? 'हटाया गया' : 'Removed');
    card.innerHTML = `
      <div class="item-top">
        <div>
          <h3 class="item-title">${escapeHtml(entry.name)}</h3>
          <span class="item-cat">${escapeHtml(entry.category)} • Closed ${new Date(entry.closedAt).toLocaleDateString('en-IN')}</span>
        </div>
        <span class="status-pill pill-history">${outcomeText}</span>
      </div>
      <div class="item-meta">
        <span>Qty: ${entry.qty || 1}</span>
        ${entry.price ? `<span>Value: ₹${Number(entry.price) * Number(entry.qty || 1)}</span>` : ''}
      </div>
      <div class="item-actions">
        <button type="button" class="btn btn-sm btn-outline" data-action="readd">🔄 Add Again</button>
        <button type="button" class="btn btn-sm btn-danger-outline" data-action="purge">🗑️ Delete</button>
      </div>
    `;
    card.querySelector('[data-action="readd"]').addEventListener('click', () => {
      openItemModal({
        name: entry.name,
        category: entry.category,
        code: entry.code || '',
        qty: entry.qty || 1,
        price: entry.price || '',
        expiryDate: '',
        needsManualExpiry: true,
        manualExpiryText: 'Re-adding from history — enter the expiry date printed on this pack.',
      });
    });
    card.querySelector('[data-action="purge"]').addEventListener('click', () => requestPurgeHistoryEntry(entry));
    return card;
  }

  // ---------- Item Actions & Confirmations ----------
  let pendingSoldAction = null;
  let pendingConfirmAction = null;

  function openConfirmDialog({ title, message, summaryHtml = '', confirmText = 'Confirm', cancelText = '', danger = false, onConfirm }) {
    const hi = currentLang === 'hi';
    $('confirmSoldTitle').textContent = title;
    $('confirmSoldMessage').textContent = message;
    const sumEl = $('confirmSoldSummary');
    if (sumEl) {
      sumEl.innerHTML = summaryHtml;
      sumEl.classList.toggle('hidden', !summaryHtml);
    }
    $('btnCancelSoldAction').textContent = cancelText || (hi ? 'रद्द करें' : 'Cancel');
    const confirmBtn = $('btnConfirmSoldAction');
    confirmBtn.textContent = confirmText;
    confirmBtn.classList.toggle('btn-danger-solid', Boolean(danger));
    confirmBtn.classList.toggle('btn-primary', !danger);
    pendingConfirmAction = onConfirm || null;
    openModal('confirmSoldModal');
  }

  function requestMarkFinished(id, outcome = 'used') {
    const acct = getActiveAccount();
    const item = acct.items.find((i) => i.id === id);
    if (!item) return;

    const shop = isShopAccount();
    const qty = Number(item.qty || 1);
    const totalPrice = Math.round(Number(item.price || 0) * qty * 100) / 100;
    const catIcon = CATEGORY_ICONS[item.category] || '📦';
    const qtyLabel = `${qty}${item.unit && item.unit !== 'pcs' ? ` ${escapeHtml(item.unit)}` : ''}`;
    pendingSoldAction = { id, outcome };

    const hi = currentLang === 'hi';
    openConfirmDialog({
      title: hi
        ? (shop ? '✅ बिकने की पुष्टि करें' : '✅ समाप्त करने की पुष्टि करें')
        : (shop ? '✅ Confirm Mark Sold' : '✅ Confirm Mark Finished'),
      message: hi
        ? (shop
            ? `क्या "${item.name}" को बिका हुआ (Sold) मानकर सेव्ड हिस्ट्री में भेजें?`
            : `क्या "${item.name}" को इस्तेमाल हो चुका मानकर हिस्ट्री में भेजें?`)
        : (shop
            ? `Mark "${item.name}" as sold and move it to Saved History?`
            : `Mark "${item.name}" as finished and move it to History?`),
      summaryHtml: `
        <span>${catIcon} <strong>${escapeHtml(item.category)}</strong></span>
        <span>${hi ? 'मात्रा' : 'Qty'}: <strong>${qtyLabel}</strong></span>
        ${totalPrice > 0 ? `<span>${hi ? 'कीमत' : 'Value'}: <strong>₹${totalPrice}</strong></span>` : ''}
        <span>Exp: <strong>${escapeHtml(formatReadableDate(item.expiryDate))}</strong></span>
      `,
      confirmText: hi ? (shop ? 'हाँ, बिक गया' : 'हाँ, हो गया') : (shop ? 'Yes, Mark Sold' : 'Yes, Mark Finished'),
      danger: false,
      onConfirm: () => {
        pendingSoldAction = null;
        markFinished(id, outcome);
      },
    });
  }

  function requestRemoveItem(id) {
    const acct = getActiveAccount();
    const item = acct?.items.find((i) => i.id === id);
    if (!item) return;
    const hi = currentLang === 'hi';
    const qty = Number(item.qty || 1);
    const qtyLabel = `${qty}${item.unit && item.unit !== 'pcs' ? ` ${escapeHtml(item.unit)}` : ''}`;
    const totalPrice = Math.round(Number(item.price || 0) * qty * 100) / 100;
    const catIcon = CATEGORY_ICONS[item.category] || '📦';
    openConfirmDialog({
      title: hi ? '🗑️ आइटम हटाने की पुष्टि करें' : '🗑️ Confirm Delete Item',
      message: hi
        ? `क्या आप "${item.name}" को लिस्ट से हटाना चाहते हैं?`
        : `Are you sure you want to delete "${item.name}" from your list?`,
      summaryHtml: `
        <span>${catIcon} <strong>${escapeHtml(item.category)}</strong></span>
        <span>${hi ? 'मात्रा' : 'Qty'}: <strong>${qtyLabel}</strong></span>
        ${totalPrice > 0 ? `<span>${hi ? 'कीमत' : 'Value'}: <strong>₹${totalPrice}</strong></span>` : ''}
        <span>Exp: <strong>${escapeHtml(formatReadableDate(item.expiryDate))}</strong></span>
      `,
      confirmText: hi ? 'हाँ, हटाएं' : 'Yes, Delete Item',
      danger: true,
      onConfirm: () => removeItem(id),
    });
  }

  function requestPurgeHistoryEntry(entry) {
    if (!entry) return;
    const hi = currentLang === 'hi';
    const qty = Number(entry.qty || 1);
    const qtyLabel = `${qty}${entry.unit && entry.unit !== 'pcs' ? ` ${escapeHtml(entry.unit)}` : ''}`;
    const totalPrice = Math.round(Number(entry.price || 0) * qty * 100) / 100;
    openConfirmDialog({
      title: hi ? '🗑️ हिस्ट्री से हटाने की पुष्टि करें' : '🗑️ Delete History Entry?',
      message: hi
        ? `क्या "${entry.name}" को हिस्ट्री से हमेशा के लिए हटा दें? (यह वापस नहीं आ सकेगा)`
        : `Permanently delete "${entry.name}" from history? This cannot be undone.`,
      summaryHtml: `
        <span><strong>${escapeHtml(entry.category || 'Other')}</strong></span>
        <span>${hi ? 'मात्रा' : 'Qty'}: <strong>${qtyLabel}</strong></span>
        ${totalPrice > 0 ? `<span>${hi ? 'कीमत' : 'Value'}: <strong>₹${totalPrice}</strong></span>` : ''}
      `,
      confirmText: hi ? 'हाँ, हमेशा के लिए हटाएं' : 'Yes, Delete Permanently',
      danger: true,
      onConfirm: () => {
        const acct = getActiveAccount();
        if (!acct) return;
        acct.history = acct.history.filter((h) => h.id !== entry.id || h.closedAt !== entry.closedAt);
        saveStore();
        render();
        showToast(hi ? `"${entry.name}" हिस्ट्री से हटा दिया गया।` : `"${entry.name}" deleted from history.`);
      },
    });
  }

  function adjustQty(id, delta) {
    const acct = getActiveAccount();
    const item = acct.items.find((i) => i.id === id);
    if (!item) return;
    const nextQty = Math.round((Number(item.qty || 1) + delta) * 100) / 100;
    if (nextQty <= 0) {
      requestMarkFinished(id, 'used');
      return;
    }
    item.qty = nextQty;
    saveStore();
    render();
  }

  function markFinished(id, outcome) {
    const acct = getActiveAccount();
    const idx = acct.items.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const [removed] = acct.items.splice(idx, 1);
    const histEntry = {
      ...removed,
      outcome,
      closedAt: new Date().toISOString(),
    };
    acct.history.unshift(histEntry);
    saveStore();
    render();

    showToast(`"${removed.name}" marked finished and removed from active alerts.`, () => {
      acct.history = acct.history.filter((h) => h.id !== histEntry.id || h.closedAt !== histEntry.closedAt);
      acct.items.push(removed);
      saveStore();
      render();
    });
  }

  function removeItem(id) {
    const acct = getActiveAccount();
    const idx = acct.items.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const [removed] = acct.items.splice(idx, 1);
    const wasExpired = getItemStatus(removed).key === 'expired';
    const histEntry = wasExpired
      ? { ...removed, outcome: 'removed', closedAt: new Date().toISOString() }
      : null;
    if (histEntry) acct.history.unshift(histEntry);
    saveStore();
    render();

    showToast(`"${removed.name}" removed.`, () => {
      if (histEntry) {
        acct.history = acct.history.filter((h) => h.id !== histEntry.id || h.closedAt !== histEntry.closedAt);
      }
      acct.items.push(removed);
      saveStore();
      render();
    });
  }

  function clearAllExpired() {
    const acct = getActiveAccount();
    const expired = acct.items.filter((i) => getItemStatus(i).key === 'expired');
    if (expired.length === 0) return;

    const hi = currentLang === 'hi';
    const totalLoss = Math.round(
      expired.reduce((sum, i) => sum + Number(i.price || 0) * Number(i.qty || 1), 0) * 100
    ) / 100;

    openConfirmDialog({
      title: hi ? '🧹 एक्सपायर आइटम हटाने की पुष्टि करें' : '🧹 Clear All Expired Items?',
      message: hi
        ? `क्या "${acct.accountName}" से सभी ${expired.length} एक्सपायर आइटम सक्रिय लिस्ट से हटाकर हिस्ट्री में भेजें?`
        : `Remove all ${expired.length} expired item(s) from "${acct.accountName}" and move them to History?`,
      summaryHtml: `
        <span>${hi ? 'एक्सपायर आइटम' : 'Expired Items'}: <strong>${expired.length}</strong></span>
        ${totalLoss > 0 ? `<span>${hi ? 'कुल मूल्य' : 'Total Value'}: <strong>₹${totalLoss}</strong></span>` : ''}
      `,
      confirmText: hi ? `हाँ, ${expired.length} हटाएं` : `Yes, Clear ${expired.length} Item(s)`,
      danger: true,
      onConfirm: () => {
        const curAcct = getActiveAccount();
        if (!curAcct) return;
        const curExpired = curAcct.items.filter((i) => getItemStatus(i).key === 'expired');
        const expiredIds = new Set(curExpired.map((i) => i.id));
        curAcct.items = curAcct.items.filter((i) => !expiredIds.has(i.id));
        const closedAt = new Date().toISOString();
        curExpired.forEach((item) => curAcct.history.unshift({ ...item, outcome: 'removed', closedAt }));
        saveStore();
        render();
        showToast(hi ? `${curExpired.length} एक्सपायर आइटम हटा दिए गए।` : `Cleared ${curExpired.length} expired item(s).`);
      },
    });
  }

  // ---------- Modal Helpers ----------
  function openModal(id) {
    const el = $(id);
    el.classList.remove('hidden');
    const resetScroll = () => {
      const card = el.querySelector('.modal-card');
      const body = el.querySelector('.modal-body');
      if (card) card.scrollTop = 0;
      if (body) body.scrollTop = 0;
    };
    resetScroll();
    requestAnimationFrame(resetScroll);
    syncMobileNavActive();
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
    if (id === 'scannerModal') stopCamera();
    if (id === 'itemModal' && activeVoiceSession?.cancel) activeVoiceSession.cancel();
    if (id === 'confirmSoldModal') {
      pendingConfirmAction = null;
      pendingSoldAction = null;
    }
    if (id === 'scanMatchModal') pendingScanMatch = null;
    syncMobileNavActive();
  }

  function getKnownProductMap(acct) {
    const map = new Map();
    for (const item of [...(acct?.items || []), ...(acct?.history || [])]) {
      const name = String(item.name || '').trim();
      if (!name) continue;
      if (!map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), {
          name,
          category: item.category || 'Groceries',
          price: item.price ?? '',
        });
      }
    }
    return map;
  }

  function refreshNameHistoryDatalist(acct) {
    const listEl = $('itemNameHistory');
    if (!listEl) return;
    listEl.innerHTML = '';
    const map = getKnownProductMap(acct);
    for (const entry of map.values()) {
      const opt = document.createElement('option');
      opt.value = entry.name;
      listEl.appendChild(opt);
    }
  }

  function openItemModal(prefill = null) {
    const acct = getActiveAccount();
    const isEdit = Boolean(prefill && prefill.id);
    const allowAutoExpiry = isEdit || Boolean(prefill && prefill.fromScanExpiry);
    const showBarcodeHint = Boolean(prefill && (prefill.needsManualExpiry || prefill.manualExpiryText));
    refreshNameHistoryDatalist(acct);
    $('itemModalTitle').textContent = isEdit ? '✏️ Edit Item' : `➕ Add Item (${acct.accountName})`;
    $('btnSaveAndNext').classList.toggle('hidden', isEdit);
    $('fieldId').value = isEdit ? prefill.id : '';
    $('fieldCode').value = prefill?.code || '';
    $('fieldName').value = prefill?.name || '';
    $('fieldCategory').value = prefill?.category || 'Groceries';
    $('fieldExpiry').value = allowAutoExpiry ? prefill?.expiryDate || '' : '';
    $('expiryScanHint').textContent =
      prefill?.manualExpiryText || "Barcodes don't include expiry dates — please enter the date printed on the pack.";
    $('expiryScanHint').classList.toggle('hidden', !showBarcodeHint);
    $('fieldQty').value = prefill?.qty !== undefined && prefill?.qty !== null ? prefill.qty : '';
    if ($('fieldUnit')) $('fieldUnit').value = prefill?.unit || 'pcs';
    $('fieldPrice').value = prefill?.price ?? '';
    $('fieldRemindDays').value = prefill?.remindDays ?? acct.defaultReminderDays ?? 3;
    $('fieldBatch').value = prefill?.batch || '';
    $('fieldRack').value = prefill?.rack || '';
    $('fieldNotes').value = prefill?.notes || '';
    $('fieldNotes').placeholder = isShopAccount()
      ? 'e.g. Front shelf / Supplier note'
      : 'e.g. Keep refrigerated / Kitchen shelf';
    openModal('itemModal');
    setTimeout(() => {
      if (prefill?.name && !$('fieldExpiry').value) {
        $('fieldExpiry').focus();
      } else {
        $('fieldName').focus();
      }
    }, 50);
  }

  function makeIsoDate(year, month, day) {
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return '';
    if (year < 1990 || year > 2100 || month < 1 || month > 12) return '';
    const maxDay = new Date(year, month, 0).getDate();
    if (day < 1 || day > maxDay) return '';
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function gs1DateToIso(yyStr, mmStr, ddStr) {
    const yy = Number(yyStr);
    const mm = Number(mmStr);
    if (!Number.isFinite(yy) || mm < 1 || mm > 12) return '';
    const year = 2000 + yy;
    const rawDay = Number(ddStr);
    const maxDay = new Date(year, mm, 0).getDate();
    const day = rawDay === 0 ? maxDay : rawDay;
    return makeIsoDate(year, mm, day);
  }

  function parseNumericValue(raw) {
    const cleaned = String(raw || '').replace(/[^\d.]/g, '');
    if (!cleaned) return '';
    const n = Number(cleaned);
    return Number.isFinite(n) && n >= 0 ? n : '';
  }

  function extractGs1Fields(text, out) {
    const gtinMatch = text.match(/(?:\(01\)|(?:^|\x1D)01)(\d{14})/);
    if (gtinMatch && !out.gtin) {
      out.gtin = gtinMatch[1];
    }

    const gs1ExpMatch =
      text.match(/(?:\((?:17|15)\)|\x1D(?:17|15))(\d{2})(\d{2})(\d{2})/) ||
      text.match(/^01\d{14}(?:17|15)(\d{2})(\d{2})(\d{2})/);
    if (gs1ExpMatch && !out.expiryDate) {
      out.expiryDate = gs1DateToIso(gs1ExpMatch[1], gs1ExpMatch[2], gs1ExpMatch[3]);
    }

    const batchMatch = text.match(/(?:\(10\)|\x1D10)([^\x1D()]{1,24})/);
    if (batchMatch && !out.batch) {
      out.batch = batchMatch[1].trim();
    }
  }

  function parseStructuredBarcode(rawCode) {
    const clean = String(rawCode || '')
      .trim()
      .replace(/^\](?:C1|d2|Q3|e0|E0)/, '');

    const out = {
      gtin: '',
      expiryDate: '',
      batch: '',
      name: '',
      category: '',
      price: '',
      qty: '',
      notes: '',
      isOpaqueUrl: false,
    };

    if (!clean) return out;

    // 1. JSON QR payload support
    if (clean.startsWith('{') && clean.endsWith('}')) {
      try {
        const obj = JSON.parse(clean);
        if (obj && typeof obj === 'object') {
          out.expiryDate = normalizeImportedDate(
            obj.expiryDate || obj.expiry || obj.exp || obj.bestBefore || obj.bb || obj.useBy || ''
          );
          out.name = String(obj.name || obj.product || obj.productName || obj.title || obj.item || obj.itemName || '').trim();
          const rawCat = String(obj.category || obj.cat || '').trim();
          if (rawCat) out.category = normalizeImportedCategory(rawCat);
          out.batch = String(obj.batch || obj.lot || obj.batchNo || '').trim();
          out.gtin = String(obj.gtin || obj.barcode || obj.ean || obj.code || '').trim();
          out.price = parseNumericValue(obj.price ?? obj.mrp);
          const q = parseNumericValue(obj.qty ?? obj.quantity);
          if (q !== '' && q > 0) out.qty = Math.round(q);
          out.notes = String(obj.notes || obj.note || obj.description || '').trim();
          return out;
        }
      } catch {
        // continue to URL / GS1 / text patterns
      }
    }

    // 2. URL QR & GS1 Digital Link URL support (e.g. https://id.gs1.org/01/0890.../17/261231/10/B12?name=...)
    if (/^(?:https?|upi|mailto|tel):/i.test(clean)) {
      if (!/^https?:/i.test(clean)) {
        out.isOpaqueUrl = true;
        out.notes = clean;
        return out;
      }
      try {
        const u = new URL(clean);
        const segs = u.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
        for (let i = 0; i < segs.length - 1; i++) {
          const ai = segs[i];
          const val = segs[i + 1];
          if (ai === '01' && /^\d{8,14}$/.test(val) && !out.gtin) {
            out.gtin = val;
            i++;
          } else if ((ai === '17' || ai === '15') && /^\d{6}$/.test(val) && !out.expiryDate) {
            out.expiryDate = gs1DateToIso(val.slice(0, 2), val.slice(2, 4), val.slice(4, 6));
            i++;
          } else if (ai === '10' && val && !out.batch) {
            out.batch = val.slice(0, 24);
            i++;
          }
        }

        for (const [rawKey, rawVal] of u.searchParams.entries()) {
          const k = rawKey.trim().toLowerCase();
          const v = rawVal.trim();
          if (!v) continue;
          if ((k === 'name' || k === 'product' || k === 'productname' || k === 'title' || k === 'item') && !out.name) {
            out.name = v;
          } else if ((k === 'cat' || k === 'category') && !out.category) {
            out.category = normalizeImportedCategory(v);
          } else if ((k === 'exp' || k === 'expiry' || k === 'expirydate' || k === 'expiry_date' || k === 'bb' || k === 'bestbefore' || k === 'useby') && !out.expiryDate) {
            out.expiryDate = normalizeImportedDate(v);
          } else if ((k === '17' || k === '15') && /^\d{6}$/.test(v) && !out.expiryDate) {
            out.expiryDate = gs1DateToIso(v.slice(0, 2), v.slice(2, 4), v.slice(4, 6));
          } else if ((k === '01' || k === 'gtin' || k === 'ean' || k === 'barcode' || k === 'code') && !out.gtin) {
            out.gtin = v;
          } else if ((k === 'batch' || k === 'lot' || k === '10') && !out.batch) {
            out.batch = v;
          } else if ((k === 'price' || k === 'mrp' || k === 'rate') && out.price === '') {
            out.price = parseNumericValue(v);
          } else if ((k === 'qty' || k === 'quantity') && out.qty === '') {
            const q = parseNumericValue(v);
            if (q !== '' && q > 0) out.qty = Math.round(q);
          }
        }

        if (!out.name && !out.gtin && !out.expiryDate && !out.batch) {
          out.isOpaqueUrl = true;
          out.notes = clean;
        }
        return out;
      } catch {
        out.isOpaqueUrl = true;
        out.notes = clean;
        return out;
      }
    }

    // 3. GS1-128 / GS1 DataMatrix bracketed or FNC1 (\x1D) format
    extractGs1Fields(clean, out);

    // 4. Multi-line / structured key-value QR text (Name:, Product:, Exp:, MRP:, Batch:, Category:, Qty:, Barcode:)
    const segments = clean
      .split(/[\r\n;|]+|,\s*(?=(?:name|product|item|title|cat(?:egory)?|exp(?:iry)?|best\s*before|bb|use\s*by|ed|batch|lot|mrp|price|rate|qty|quantity|barcode|gtin|ean)\s*[:=])/i)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of segments) {
      const kv = seg.match(/^([a-zA-Z][a-zA-Z0-9 _.-]{1,24})\s*[:=]\s*(.+)$/);
      if (!kv) continue;
      const k = kv[1].trim().toLowerCase().replace(/\s+/g, ' ');
      const v = kv[2].trim();
      if (!v) continue;

      if ((k === 'name' || k === 'product' || k === 'product name' || k === 'item' || k === 'item name' || k === 'title') && !out.name) {
        out.name = v;
      } else if ((k === 'category' || k === 'cat' || k === 'type') && !out.category) {
        out.category = normalizeImportedCategory(v);
      } else if ((k === 'expiry' || k === 'expiry date' || k === 'exp' || k === 'exp date' || k === 'ed' || k === 'bb' || k === 'best before' || k === 'use by') && !out.expiryDate) {
        out.expiryDate = normalizeImportedDate(v);
      } else if ((k === 'batch' || k === 'batch no' || k === 'lot' || k === 'lot no') && !out.batch) {
        out.batch = v;
      } else if ((k === 'price' || k === 'mrp' || k === 'rate') && out.price === '') {
        out.price = parseNumericValue(v);
      } else if ((k === 'qty' || k === 'quantity') && out.qty === '') {
        const q = parseNumericValue(v);
        if (q !== '' && q > 0) out.qty = Math.round(q);
      } else if ((k === 'barcode' || k === 'gtin' || k === 'ean' || k === 'code') && !out.gtin) {
        out.gtin = v;
      }
    }

    // 5. Inline expiry pattern e.g. EXP:2026-12-31, BB:12/2026, EXP 20 Dec 2026
    const expRegex = /\b(?:exp(?:iry)?(?:\s*date)?|best\s*before|use\s*by|ed|bb)\s*[:=\-]?\s*(\d{4}[-\/]\d{1,2}[-\/]\d{1,2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}|\d{1,2}[-\/]\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}|[A-Za-z]{3,9}[-\s]\d{4})\b/i;
    if (!out.expiryDate) {
      const kvMatch = clean.match(expRegex);
      if (kvMatch) {
        out.expiryDate = normalizeImportedDate(kvMatch[1]);
      }
    }

    // 6. Plain human-readable QR text (e.g. "Amul Taaza 1L EXP 20/12/2026 MRP 54")
    if (!out.name && !/^\d+$/.test(clean) && !out.gtin) {
      const priceInline = clean.match(/\b(?:mrp|price|rs\.?|inr)\s*[:=\-]?\s*₹?\s*(\d+(?:\.\d{1,2})?)\b/i) || clean.match(/₹\s*(\d+(?:\.\d{1,2})?)/);
      if (priceInline && out.price === '') {
        out.price = parseNumericValue(priceInline[1]);
      }
      const batchInline = clean.match(/\b(?:batch|lot)(?:\s*no)?\s*[:=\-]?\s*([A-Za-z0-9/_-]{2,20})\b/i);
      if (batchInline && !out.batch) {
        out.batch = batchInline[1];
      }

      const stripped = clean
        .replace(expRegex, ' ')
        .replace(/\b(?:mfg|pkd|packed)(?:\s*date)?\s*[:=\-]?\s*[A-Za-z0-9\/-]+/gi, ' ')
        .replace(/\b(?:mrp|price|rs\.?|inr)\s*[:=\-]?\s*₹?\s*\d+(?:\.\d{1,2})?/gi, ' ')
        .replace(/₹\s*\d+(?:\.\d{1,2})?/g, ' ')
        .replace(/\b(?:batch|lot)(?:\s*no)?\s*[:=\-]?\s*[A-Za-z0-9/_-]+/gi, ' ')
        .replace(/[|;,]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (stripped.length >= 2 && /[A-Za-z]{2,}/.test(stripped) && !/^(true|false|ok|test)$/i.test(stripped)) {
        out.name = stripped.slice(0, 90);
      }
    }

    return out;
  }

  function mapOpenFoodFactsCategory(product, defaultCat = 'Groceries') {
    const tags = `${(product?.categories_tags || []).join(' ')} ${product?.categories || ''}`.toLowerCase();
    if (/dairy|milk|cheese|paneer|yogurt|curd|butter/.test(tags)) return 'Dairy';
    if (/bread|biscuit|bakery|cookie|cake|snack|chips|namkeen/.test(tags)) return 'Bakery';
    if (/beverage|drink|juice|tea|coffee|soda|water/.test(tags)) return 'Beverages';
    if (/fruit|vegetable|produce/.test(tags)) return 'Fruits & Veg';
    if (/cosmetic|soap|shampoo|cream|lotion|oil|beauty|skin|hair|deodorant/.test(tags)) return 'Cosmetics';
    if (/medicine|pharma|tablet|syrup|supplement|vitamin/.test(tags)) return 'Medicines';
    return defaultCat;
  }

  function extractOpenFactsProduct(data, fallbackCategory = 'Groceries') {
    const prod = data && data.status === 1 ? data.product : null;
    if (!prod) return null;
    const rawName = String(prod.product_name || prod.product_name_en || prod.generic_name || '').trim();
    const rawBrand = String(prod.brands || '')
      .split(',')[0]
      .trim();
    let name = rawName;
    if (rawBrand && rawName && !rawName.toLowerCase().includes(rawBrand.toLowerCase())) {
      name = `${rawBrand} ${rawName}`.trim();
    } else if (!name && rawBrand) {
      name = rawBrand;
    }
    if (!name) return null;
    return {
      name: name.slice(0, 90),
      category: mapOpenFoodFactsCategory(prod, fallbackCategory),
      price: '',
    };
  }

  async function fetchOpenFactsJson(baseHost, code, timeoutMs = 4500) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`https://${baseHost}/api/v2/product/${encodeURIComponent(code)}.json`, {
        signal: ctrl.signal,
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookupOnlineBarcode(code) {
    if (!/^\d{8,14}$/.test(code) || !navigator.onLine) return null;
    const offData = await fetchOpenFactsJson('world.openfoodfacts.org', code, 4500);
    const offHit = extractOpenFactsProduct(offData, 'Groceries');
    if (offHit) return offHit;

    // Fallback for personal care / cosmetics & general household goods
    const [beautyData, generalData] = await Promise.all([
      fetchOpenFactsJson('world.openbeautyfacts.org', code, 4000),
      fetchOpenFactsJson('world.openproductsfacts.org', code, 4000),
    ]);
    return (
      extractOpenFactsProduct(beautyData, 'Cosmetics') ||
      extractOpenFactsProduct(generalData, 'Groceries') ||
      null
    );
  }

  // ---------- QR / Barcode Parsing & Scanning ----------
  let pendingScanMatch = null;

  function findExistingActiveMatch(acct, rawCode, lookupCode = '', sgMeta = null) {
    if (!acct || !Array.isArray(acct.items)) return null;
    const cleanRaw = String(rawCode || '').trim();
    const cleanLookup = String(lookupCode || '').trim();
    const exact = acct.items.find(
      (i) =>
        (cleanRaw && (i.code === cleanRaw || i.stickerCode === cleanRaw)) ||
        (cleanLookup && (i.code === cleanLookup || i.stickerCode === cleanLookup))
    );
    if (exact) return exact;

    if (sgMeta && cleanRaw.startsWith('SG|') && sgMeta.name) {
      const targetName = sgMeta.name.trim().toLowerCase();
      const targetCat = String(sgMeta.category || '').trim().toLowerCase();
      return (
        acct.items.find((i) => {
          const hasQr = Boolean(
            (i.stickerCode && i.stickerCode.startsWith('SG|')) ||
            (i.code && i.code.startsWith('SG|'))
          );
          if (!hasQr) return false;
          return (
            String(i.name || '').trim().toLowerCase() === targetName &&
            (!targetCat || String(i.category || '').trim().toLowerCase() === targetCat)
          );
        }) || null
      );
    }
    return null;
  }

  function openScanDuplicatePrompt(matchedItem, newPrefill, fallbackToast = '') {
    pendingScanMatch = { existing: matchedItem, newPrefill, fallbackToast };
    const hi = currentLang === 'hi';
    const st = getItemStatus(matchedItem);
    const catIcon = CATEGORY_ICONS[matchedItem.category] || '📦';
    const qty = Number(matchedItem.qty || 1);
    const qtyLabel = `${qty}${matchedItem.unit && matchedItem.unit !== 'pcs' ? ` ${escapeHtml(matchedItem.unit)}` : ''}`;
    const totalPrice = Math.round(Number(matchedItem.price || 0) * qty * 100) / 100;

    $('scanMatchTitle').textContent = hi ? '🔍 यह प्रोडक्ट पहले से ऐप में है' : '🔍 Existing Entry Found';
    $('scanMatchMessage').textContent = hi
      ? 'इस QR / बारकोड की एंट्री पहले से आपके ऐप में मौजूद है। नई एंट्री बनाने की जगह आप इसी को खोलकर एडिट कर सकते हैं:'
      : 'This QR / barcode matches an item already in your list. Open and edit the existing entry instead of creating a duplicate:';
    $('btnScanMatchEdit').textContent = hi ? '✏️ पुरानी एंट्री खोलें व एडिट करें' : '✏️ Open & Edit Existing Entry';
    $('btnScanMatchNew').textContent = hi ? '➕ फिर भी नई एंट्री बनाएं' : '➕ Add Separate New Entry';

    $('scanMatchCard').innerHTML = `
      <strong>${catIcon} ${escapeHtml(matchedItem.name)}</strong>
      <div class="scan-match-meta">
        <span>${escapeHtml(matchedItem.category || 'Other')}</span>
        <span>${hi ? 'मात्रा' : 'Qty'}: ${qtyLabel}</span>
        ${totalPrice > 0 ? `<span>₹${totalPrice}</span>` : ''}
        <span>Exp: ${escapeHtml(formatReadableDate(matchedItem.expiryDate))}</span>
        <span>• ${escapeHtml(st.label)}</span>
      </div>
    `;
    openModal('scanMatchModal');
  }

  async function handleDecodedPayload(rawText) {
    const code = String(rawText || '').trim();
    if (!code) return;

    stopCamera();
    closeModal('scannerModal');

    const acct = getActiveAccount();

    if (code.startsWith('SG|')) {
      const parts = code.split('|');
      const name = parts[1] || 'Scanned Item';
      const category = parts[2] || 'Groceries';
      const days = Math.max(1, Number(parts[3] || 7));
      const qty = Math.max(0.01, Number(parts[4] || 1));
      const price = parts[5] !== undefined && parts[5] !== '' ? Number(parts[5]) : '';
      const unit = parts[6] || 'pcs';
      const rawExp = (parts[7] || '').trim();
      const expiryDate = /^\d{4}-\d{2}-\d{2}$/.test(rawExp)
        ? rawExp
        : formatDateInput(addDays(todayLocal(), days));
      const newPrefill = {
        code,
        stickerCode: code,
        name,
        category,
        expiryDate,
        fromScanExpiry: true,
        qty,
        unit,
        price,
      };
      const matched = findExistingActiveMatch(acct, code, '', { name, category });
      if (matched) {
        openScanDuplicatePrompt(matched, newPrefill, `QR scanned: ${name} auto-filled!`);
        return;
      }
      openItemModal(newPrefill);
      showToast(`QR scanned: ${name} auto-filled!`);
      return;
    }

    const parsed = parseStructuredBarcode(code);
    const scannedExp = parsed.expiryDate;
    const lookupCode =
      parsed.gtin && parsed.gtin.startsWith('0') && parsed.gtin.length === 14
        ? parsed.gtin.slice(1)
        : parsed.gtin || code;

    const historyMatch = [...(acct.items || []), ...(acct.history || [])].find(
      (i) => i.code && (i.code === code || i.code === lookupCode || (parsed.gtin && i.code === parsed.gtin))
    );

    let catalogHit =
      barcodeCatalog[code] ||
      barcodeCatalog[parsed.gtin] ||
      barcodeCatalog[lookupCode] ||
      (historyMatch
        ? { name: historyMatch.name, category: historyMatch.category || 'Groceries', price: historyMatch.price ?? '' }
        : null);

    if (!catalogHit && parsed.name) {
      catalogHit = {
        name: parsed.name,
        category: parsed.category || 'Groceries',
        price: parsed.price ?? '',
      };
    }

    if (!catalogHit && /^\d{8,14}$/.test(lookupCode)) {
      showToast('Looking up barcode product name...');
      const onlineHit = await lookupOnlineBarcode(lookupCode);
      if (onlineHit) {
        catalogHit = onlineHit;
        barcodeCatalog[lookupCode] = onlineHit;
        localStorage.setItem(CATALOG_KEY, JSON.stringify(barcodeCatalog));
      }
    }

    const resolvedName = parsed.name || catalogHit?.name || '';
    const resolvedCategory = parsed.category || catalogHit?.category || 'Groceries';
    const resolvedPrice = parsed.price !== '' ? parsed.price : (catalogHit?.price ?? '');
    const resolvedQty = parsed.qty || '';
    const displayCode = parsed.isOpaqueUrl ? '' : lookupCode;

    let manualHint = '';
    let toastMsg = '';
    if (parsed.isOpaqueUrl && !resolvedName && !scannedExp) {
      manualHint = "This QR only contains a website link — the pack didn't encode product name or expiry inside it. Enter them manually once.";
      toastMsg = 'Website link QR scanned — product name & expiry not inside QR. Enter manually.';
    } else if (resolvedName && scannedExp) {
      toastMsg = `Auto-filled from scan: ${resolvedName} (name & expiry ready).`;
    } else if (resolvedName && !scannedExp) {
      manualHint = `Found "${resolvedName}". This barcode/QR didn't carry an expiry date — enter the date printed on the pack.`;
      toastMsg = `Matched: ${resolvedName}. Enter expiry date from pack.`;
    } else if (!resolvedName && scannedExp) {
      manualHint = 'Expiry date read from code! Enter the product name once so ExpiryClock remembers it next time.';
      toastMsg = 'Expiry date read from barcode! Enter product name.';
    } else {
      manualHint = 'Product details were not embedded in this code/database yet. Enter Name & Expiry once — ExpiryClock will remember it next time.';
      toastMsg = 'Code scanned! Enter product name and expiry date.';
    }

    const newPrefill = {
      code: displayCode,
      name: resolvedName,
      category: resolvedCategory,
      expiryDate: scannedExp,
      fromScanExpiry: Boolean(scannedExp),
      needsManualExpiry: !scannedExp,
      manualExpiryText: manualHint,
      batch: parsed.batch || '',
      qty: resolvedQty,
      price: resolvedPrice,
      notes: parsed.notes || '',
    };

    const existing = findExistingActiveMatch(acct, code, lookupCode);
    if (existing) {
      openScanDuplicatePrompt(existing, newPrefill, toastMsg);
      return;
    }

    openItemModal(newPrefill);
    showToast(toastMsg);
  }

  function resetScannerUi(statusMessage = 'Ready to scan a QR code or product barcode.') {
    const mountEl = $('html5QrMount');
    if (mountEl) {
      mountEl.classList.add('hidden');
      mountEl.innerHTML = '';
    }
    if ($('cameraVideo')) $('cameraVideo').classList.add('hidden');
    if ($('scannerPlaceholder')) $('scannerPlaceholder').classList.remove('hidden');
    if ($('btnStartCamera')) $('btnStartCamera').classList.remove('hidden');
    if ($('btnStopCamera')) $('btnStopCamera').classList.add('hidden');
    if (statusMessage && $('scanStatus')) $('scanStatus').textContent = statusMessage;
  }

  async function startCamera() {
    const statusEl = $('scanStatus');
    const videoEl = $('cameraVideo');
    const placeholder = $('scannerPlaceholder');
    const mountEl = $('html5QrMount');

    if (window.Html5Qrcode && mountEl) {
      try {
        placeholder.classList.add('hidden');
        videoEl.classList.add('hidden');
        mountEl.classList.remove('hidden');
        $('btnStartCamera').classList.add('hidden');
        $('btnStopCamera').classList.remove('hidden');
        statusEl.textContent = 'Starting camera... Point it at a QR code or barcode.';

        html5Scanner = new window.Html5Qrcode('html5QrMount');
        await html5Scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 230, height: 160 } },
          (decodedText) => handleDecodedPayload(decodedText),
          () => {}
        );
        return;
      } catch (err) {
        try {
          html5Scanner?.clear();
        } catch {
          // ignore
        }
        html5Scanner = null;
        mountEl.classList.add('hidden');
        mountEl.innerHTML = '';
        statusEl.textContent = `Camera error: ${err?.message || err}. Retrying native camera...`;
      }
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      resetScannerUi('Camera access requires HTTPS or localhost. Try image upload, manual code, or demo presets.');
      return;
    }

    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      videoEl.srcObject = cameraStream;
      await videoEl.play();
      placeholder.classList.add('hidden');
      videoEl.classList.remove('hidden');
      $('btnStartCamera').classList.add('hidden');
      $('btnStopCamera').classList.remove('hidden');

      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({
          formats: ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'code_128'],
        });
        statusEl.textContent = 'Scanning active... Hold QR or barcode steady.';
        const tick = async () => {
          if (!cameraStream) return;
          try {
            const codes = await detector.detect(videoEl);
            if (codes.length > 0 && codes[0].rawValue) {
              handleDecodedPayload(codes[0].rawValue);
              return;
            }
          } catch {
            // ignore transient frame errors
          }
          scanFrameId = requestAnimationFrame(tick);
        };
        scanFrameId = requestAnimationFrame(tick);
      } else {
        statusEl.textContent = 'Camera is open, but native BarcodeDetector is unavailable in this browser. Upload a QR photo or enter code manually below.';
      }
    } catch (err) {
      resetScannerUi(`Camera permission denied or unavailable: ${err.message}`);
    }
  }

  async function stopCamera() {
    if (scanFrameId) {
      cancelAnimationFrame(scanFrameId);
      scanFrameId = null;
    }
    if (html5Scanner) {
      try {
        await html5Scanner.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        html5Scanner.clear();
      } catch {
        // ignore
      }
      html5Scanner = null;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    resetScannerUi('Camera stopped. Click "Start Camera" to scan again.');
  }

  async function scanUploadedImage(file) {
    if (!file) return;
    const statusEl = $('scanStatus');
    if (window.Html5Qrcode) {
      try {
        const tempId = 'qrImageTemp';
        let tempDiv = $(tempId);
        if (!tempDiv) {
          tempDiv = document.createElement('div');
          tempDiv.id = tempId;
          tempDiv.className = 'hidden';
          document.body.appendChild(tempDiv);
        }
        const scanner = new window.Html5Qrcode(tempId);
        const decoded = await scanner.scanFile(file, true);
        scanner.clear();
        handleDecodedPayload(decoded);
        return;
      } catch {
        // Fallback below to BarcodeDetector or Pack Label OCR
      }
    }
    if ('BarcodeDetector' in window) {
      try {
        const bitmap = await createImageBitmap(file);
        const detector = new window.BarcodeDetector();
        const res = await detector.detect(bitmap);
        if (res.length > 0) {
          handleDecodedPayload(res[0].rawValue);
          return;
        }
      } catch {
        // fall through to Pack Label OCR
      }
    }
    statusEl.textContent = currentLang === 'hi'
      ? 'इस फोटो में कोई QR या बारकोड नहीं मिला — साफ फोटो चुनें या मैनुअल भरें।'
      : 'No QR or barcode found in image — try a clearer QR/barcode photo or enter item details manually.';
    showToast(currentLang === 'hi' ? 'फोटो में QR/बारकोड नहीं मिला।' : 'No QR or barcode found in image.');
  }

  function addMonthsToIsoDate(isoDate, monthsToAdd) {
    const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    const yr = Number(m[1]);
    const mo = Number(m[2]) - 1 + Number(monthsToAdd || 0);
    const day = Number(m[3]);
    const targetYear = yr + Math.floor(mo / 12);
    const targetMonth = ((mo % 12) + 12) % 12 + 1;
    const maxDay = new Date(targetYear, targetMonth, 0).getDate();
    return makeIsoDate(targetYear, targetMonth, Math.min(day, maxDay));
  }

  function addDaysToIsoDate(isoDate, daysToAdd) {
    const dt = parseLocalDate(isoDate);
    if (!dt || Number.isNaN(dt.getTime())) return '';
    return formatDateInput(addDays(dt, Number(daysToAdd || 0)));
  }

  function normalizeOcrMonthName(rawMon) {
    const clean = String(rawMon || '').trim().toLowerCase();
    const fixes = {
      '1an': 'jan', ian: 'jan', jam: 'jan',
      f3b: 'feb', eeb: 'feb', reb: 'feb',
      m4r: 'mar', har: 'mar',
      '4pr': 'apr', hpr: 'apr',
      m4y: 'may', hay: 'may',
      '1un': 'jun', iun: 'jun', jvn: 'jun',
      '1ul': 'jul', iul: 'jul', jvl: 'jul',
      au6: 'aug', a0g: 'aug', auc: 'aug', '4ug': 'aug', hug: 'aug', huc: 'aug', hu6: 'aug', avg: 'aug', ag6: 'aug', rug: 'aug', bug: 'aug', alg: 'aug', sug: 'aug',
      '5ep': 'sep', s3p: 'sep',
      '0ct': 'oct', dct: 'oct', o0t: 'oct',
      n0v: 'nov', hov: 'nov', mov: 'nov',
      d3c: 'dec', bec: 'dec', oec: 'dec',
    };
    return fixes[clean] || clean;
  }

  function normalizeOcrDateCandidate(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    s = s.replace(/(?<=\d)[Oo]|[Oo](?=\d)/g, '0');
    // Normalize dots/spaces/commas around separators inside dates e.g. 20.12.2026 -> 20/12/2026
    const dotted = s.replace(/,/g, ' ').replace(/\s+/g, ' ').replace(/(\d)\.(\d)/g, '$1/$2');
    const base = normalizeImportedDate(dotted);
    if (base) return base;

    const MONTHS = {
      jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
      apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
      aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
      nov: 11, november: 11, dec: 12, december: 12,
    };

    // Month-first dot-matrix format: AUG 28 26, AUG 28 2026, AUG-28-2026
    const monDY = dotted.match(/^([A-Za-z0-9]{3,9})[\s.\/-]+([0-9OoB]{1,2})(?:st|nd|rd|th)?[\s.\/-]+([0-9OoB]{2,4})$/i);
    if (monDY) {
      const mo = MONTHS[normalizeOcrMonthName(monDY[1])];
      const dClean = Number(monDY[2].replace(/[Oo]/g, '0').replace(/B/g, '8'));
      const yTok = monDY[3].replace(/[Oo]/g, '0').replace(/B/g, '8');
      const yr = yTok.length === 2 ? 2000 + Number(yTok) : Number(yTok);
      if (mo && yr >= 2020 && yr <= 2045) {
        return makeIsoDate(yr, mo, dClean);
      }
    }

    // Day-first 2-digit year with Month name: 28 AUG 26
    const dMonYy = dotted.match(/^([0-9Oo]{1,2})[\s.\/-]+([A-Za-z0-9]{3,9})[\s.\/-]+([0-9Oo]{2})$/i);
    if (dMonYy) {
      const mo = MONTHS[normalizeOcrMonthName(dMonYy[2])];
      const dClean = Number(dMonYy[1].replace(/[Oo]/g, '0'));
      const yr = 2000 + Number(dMonYy[3].replace(/[Oo]/g, '0'));
      if (mo && yr >= 2020 && yr <= 2045) {
        return makeIsoDate(yr, mo, dClean);
      }
    }

    // MMM-YY or MMM YY (e.g. DEC 26, DEC-26)
    const monYy = dotted.match(/^([A-Za-z0-9]{3,9})[-\s\/]+([0-9Oo]{2})$/);
    if (monYy) {
      const mo = MONTHS[normalizeOcrMonthName(monYy[1])];
      const yr = 2000 + Number(monYy[2].replace(/[Oo]/g, '0'));
      if (mo && yr >= 2020 && yr <= 2045) {
        return makeIsoDate(yr, mo, new Date(yr, mo, 0).getDate());
      }
    }

    // MM/YY (e.g. 12/26, 08/27) -> last day of that month
    const mmYy = dotted.match(/^(\d{1,2})[-\/](\d{2})$/);
    if (mmYy) {
      const mo = Number(mmYy[1]);
      const yy = Number(mmYy[2]);
      if (mo >= 1 && mo <= 12 && yy >= 20 && yy <= 45) {
        const yr = 2000 + yy;
        return makeIsoDate(yr, mo, new Date(yr, mo, 0).getDate());
      }
    }

    // 8-digit compact DDMMYYYY e.g. 23022027
    const dmyCompact8 = dotted.match(/^(\d{2})(\d{2})((?:19|20)\d{2})$/);
    if (dmyCompact8) {
      const iso8 = makeIsoDate(Number(dmyCompact8[3]), Number(dmyCompact8[2]), Number(dmyCompact8[1]));
      if (iso8) return iso8;
    }

    // 6-digit compact DDMMYY (230217 -> 2017-02-23) or YYMMDD (270223 -> 2027-02-23)
    const compact6 = dotted.match(/^(\d{2})(\d{2})(\d{2})$/);
    if (compact6) {
      const a = Number(compact6[1]);
      const b = Number(compact6[2]);
      const c = Number(compact6[3]);
      const dmyIso = makeIsoDate(2000 + c, b, a);
      const ymdIso = makeIsoDate(2000 + a, b, c);
      if (dmyIso && ymdIso) {
        const dmyYr = 2000 + c;
        const ymdYr = 2000 + a;
        if (dmyYr >= 2024 && ymdYr < 2024) return dmyIso;
        if (ymdYr >= 2024 && dmyYr < 2024) return ymdIso;
        return dmyIso;
      }
      return dmyIso || ymdIso || '';
    }

    return '';
  }

  function parsePackLabelOcrText(rawText) {
    const cleanedRaw = String(rawText || '').replace(/\r/g, '\n');
    const text = cleanedRaw
      .replace(/\b([A-Za-z]{3,9}[-\s\/]+)([0-9Oo]{2,4})\b/g, (_, mon, yr) => `${mon}${yr.replace(/[Oo]/g, '0')}`)
      .replace(/\b([0-9Oo]{1,4}[-\/.][0-9Oo]{1,2}(?:[-\/.][0-9Oo]{2,4})?)\b/g, (tok) => (/\d/.test(tok) ? tok.replace(/[Oo]/g, '0') : tok));
    const out = { name: '', expiryDate: '', mfgDate: '', price: '', batch: '' };
    if (!text.trim()) return out;

    // Strip HH:MM:SS timestamps so they never confuse fallback date matching
    const textNoTimes = text.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ');

    // Order matters: Month Day Year MUST come before Month Year so "AUG 28 26" is not misread as "AUG 2028"
    // Month token must contain letters (never match pure 6-digit numbers like "230217")
    const MON_PAT = '(?:[A-Za-z][A-Za-z0-9]{2,8}|[0145][A-Za-z]{2,8})';
    const DATE_PAT = `(\\d{4}[-\\/.]\\d{1,2}[-\\/.]\\d{1,2}|\\d{1,2}[-\\/.]\\d{1,2}[-\\/.]\\d{2,4}|${MON_PAT}[,\\s.\\/-]+[0-9OoB]{1,2}(?:st|nd|rd|th)?[,\\s.\\/-]+[0-9OoB]{2,4}|\\d{1,2}[-\\s]+${MON_PAT}[-\\s]+\\d{2,4}|${MON_PAT}[-\\s\\/]+\\d{2,4}|\\d{1,2}[-\\/.]\\d{2,4}|\\b\\d{8}\\b|\\b\\d{6}\\b)`;

    const mfgRe = new RegExp(`(?:pkd|pfd|mfd|mfg|packed(?:\\s*on)?|dom|m\\.?\\s*f\\.?\\s*g\\.?)\\s*(?:date)?\\s*[:=\\-\\.\\n]*\\s*${DATE_PAT}`, 'i');
    const mfgMatch = textNoTimes.match(mfgRe);
    if (mfgMatch) {
      out.mfgDate = normalizeOcrDateCandidate(mfgMatch[1]);
    }

    const expRe = new RegExp(`(?:exp(?:iry)?(?:\\s*date)?|best\\s*if\\s*used\\s*by|best\\s*used\\s*by|best\\s*before\\s*end|best\\s*by|use\\s*(?:by|before)|sell\\s*by|consume\\s*before|valid\\s*(?:up\\s*to|till)|best\\s*before(?:\\s*date)?|bbf|bbe|b\\.?\\s*b\\.?\\s*d?|u\\.?\\s*b\\.?\\s*d?)\\s*[:=\\-\\.\\n]*\\s*${DATE_PAT}`, 'i');
    const expMatch = textNoTimes.match(expRe);
    if (expMatch) {
      out.expiryDate = normalizeOcrDateCandidate(expMatch[1]);
    }

    // Disambiguate paired 6-digit compact dates (e.g. MFD 230816 + BBF 230217 -> DDMMYY gives 2016-08-23 < 2017-02-23)
    if (mfgMatch && expMatch && /^\d{6}$/.test(mfgMatch[1]) && /^\d{6}$/.test(expMatch[1])) {
      const m1 = mfgMatch[1], e1 = expMatch[1];
      const dmyM = makeIsoDate(2000 + Number(m1.slice(4, 6)), Number(m1.slice(2, 4)), Number(m1.slice(0, 2)));
      const dmyE = makeIsoDate(2000 + Number(e1.slice(4, 6)), Number(e1.slice(2, 4)), Number(e1.slice(0, 2)));
      const ymdM = makeIsoDate(2000 + Number(m1.slice(0, 2)), Number(m1.slice(2, 4)), Number(m1.slice(4, 6)));
      const ymdE = makeIsoDate(2000 + Number(e1.slice(0, 2)), Number(e1.slice(2, 4)), Number(e1.slice(4, 6)));
      const ymdValid = Boolean(ymdM && ymdE && ymdE >= ymdM);
      const dmyValid = Boolean(dmyM && dmyE && dmyE >= dmyM);
      if (dmyValid && (!ymdValid || Number(dmyE.slice(0, 4)) >= 2024 || Number(ymdE.slice(0, 4)) < 2024)) {
        out.mfgDate = dmyM;
        out.expiryDate = dmyE;
      } else if (ymdValid) {
        out.mfgDate = ymdM;
        out.expiryDate = ymdE;
      }
    }

    // "Best before 6 months from packaging / MFG" calculation
    if (!out.expiryDate && out.mfgDate) {
      const durMatch = textNoTimes.match(/(?:best\s*before|use\s*within|consume\s*within|shelf\s*life)[^.\n]{0,36}?\b(\d{1,3})\s*(months?|mths?|mos?|years?|yrs?|days?)\b/i);
      if (durMatch) {
        const num = Number(durMatch[1]);
        const unit = durMatch[2].toLowerCase();
        if (unit.startsWith('y') && num > 0 && num <= 10) {
          out.expiryDate = addMonthsToIsoDate(out.mfgDate, num * 12);
        } else if (unit.startsWith('m') && num > 0 && num <= 120) {
          out.expiryDate = addMonthsToIsoDate(out.mfgDate, num);
        } else if (unit.startsWith('d') && num > 0 && num <= 3650) {
          out.expiryDate = addDaysToIsoDate(out.mfgDate, num);
        }
      }
    }

    // Fallback unlabeled date heuristic (pick latest plausible date not equal to mfgDate)
    if (!out.expiryDate) {
      const allRe = new RegExp(DATE_PAT, 'gi');
      const candidates = [];
      let m;
      while ((m = allRe.exec(textNoTimes)) !== null) {
        const iso = normalizeOcrDateCandidate(m[1]);
        if (!iso) continue;
        const yr = Number(iso.slice(0, 4));
        if (yr < 2024 || yr > 2040) continue;
        if (out.mfgDate && iso === out.mfgDate) continue;
        candidates.push(iso);
      }
      if (candidates.length > 0) {
        candidates.sort();
        out.expiryDate = candidates[candidates.length - 1];
      }
    }

    // MRP / Price (handles "MRP (Incl. of all taxes) ₹ 45.00")
    const mrpMatch =
      text.match(/(?:m\.?\s*r\.?\s*p\.?|max\.?\s*retail\s*price)\s*(?:\([^)]{0,40}\))?\s*[:=\-]?\s*(?:rs\.?|inr|₹)?\s*(\d{1,5}(?:\.\d{1,2})?)/i) ||
      text.match(/(?:₹|rs\.?|inr)\s*(\d{1,5}(?:\.\d{1,2})?)/i);
    if (mrpMatch) {
      const n = Number(mrpMatch[1]);
      if (Number.isFinite(n) && n > 0 && n < 100000) {
        out.price = Math.round(n * 100) / 100;
      }
    }

    // Batch / Lot No
    const batchMatch = text.match(/(?:batch\s*(?:no\.?)?|b\.?\s*no\.?|lot\s*(?:no\.?)?|l\.?\s*no\.?)\s*[:=\-]?\s*([A-Za-z0-9/_-]{2,20})/i);
    if (batchMatch) {
      out.batch = batchMatch[1].trim();
    }

    // Best-effort clean product name line
    const skipLineRe = /\b(exp|expiry|pkd|pfd|mfd|mfg|dom|packed|bbf|bbe|best\s*before|best\s*if\s*use[dp]?|bestfusedby|best\s*f?used\s*by|best\s*used|use\s*by|use\s*before|sell\s*by|consume\s*before|valid|mrp|m\.r\.p|incl\.?\s*of|taxes|batch|lot|fssai|lic|net\s*wt|weight|ingredients|marketed|manufactured|customer|toll\s*free|email|www\.|http|instagram|whatsapp|facebook|youtube|snapchat|screenshot)\b/i;
    const isOcrDateLine = (lineStr) => {
      const m = lineStr.match(/^([A-Za-z0-9]{3,9})\s+\d{1,2}\s+\d{2,4}\b/i);
      if (!m) return false;
      const mon = normalizeOcrMonthName(m[1]);
      return /^(?:jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)$/.test(mon);
    };
    const lines = text
      .split('\n')
      .map((l) => l.replace(/[^\w\s&().,/-]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[\W_]+|[\W_]+$/g, ''))
      .filter((l) => l.length >= 3 && l.length <= 65 && /[A-Za-z]{3,}/.test(l));
    for (const line of lines) {
      if (skipLineRe.test(line) || isOcrDateLine(line)) continue;
      if (/^\d[\d\s./:-]*$/.test(line)) continue;
      const letterCount = (line.match(/[A-Za-z]/g) || []).length;
      const digitCount = (line.match(/\d/g) || []).length;
      if (letterCount <= digitCount || !/\b[A-Za-z]{3,}\b/.test(line)) continue;
      out.name = line;
      break;
    }

    return out;
  }

  function applyBradleyThreshold(grayBuf, w, h, sRatio = 1 / 16, t = 0.12) {
    const integral = new Uint32Array(w * h);
    for (let x = 0; x < w; x++) {
      let colSum = 0;
      for (let y = 0; y < h; y++) {
        colSum += grayBuf[y * w + x];
        integral[y * w + x] = (x > 0 ? integral[y * w + x - 1] : 0) + colSum;
      }
    }
    const radius = Math.max(8, Math.round(Math.max(w, h) * sRatio * 0.5));
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - radius);
      const y2 = Math.min(h - 1, y + radius);
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - radius);
        const x2 = Math.min(w - 1, x + radius);
        const count = (x2 - x1 + 1) * (y2 - y1 + 1);
        const sum =
          integral[y2 * w + x2] -
          (y1 > 0 ? integral[(y1 - 1) * w + x2] : 0) -
          (x1 > 0 ? integral[y2 * w + x1 - 1] : 0) +
          (x1 > 0 && y1 > 0 ? integral[(y1 - 1) * w + x1 - 1] : 0);
        out[y * w + x] = grayBuf[y * w + x] * count <= sum * (1 - t) ? 0 : 255;
      }
    }
    return out;
  }

  // ---------- Automatic Notifications Engine ----------
  async function fireSystemNotification(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') {
      return false;
    }
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg && reg.showNotification) {
          await reg.showNotification(title, {
            body,
            icon: './icon.svg',
            badge: './icon.svg',
            tag: 'shelfguard-expiry-alert',
            renotify: true,
          });
          return true;
        }
      }
      new Notification(title, { body, icon: './icon.svg' });
      return true;
    } catch {
      return false;
    }
  }

  async function runAutoExpiryEngine() {
    const acct = getActiveAccount();
    if (!acct || acct.notificationsEnabled === false) return;

    const urgent = acct.items
      .map((item) => ({ item, st: getItemStatus(item) }))
      .filter(({ st }) => st.key === 'expired' || st.key === 'soon')
      .sort((a, b) => a.st.left - b.st.left);

    if (urgent.length === 0) return;

    const now = new Date();
    const todayKey = formatDateInput(now);
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const signature = `${todayKey}|${urgent.map((u) => `${u.item.id}:${u.st.left}`).join(',')}`;

    if (acct.lastAlertSignature === signature) return;
    const alertedTodayInApp = String(acct.lastAlertSignature || '').startsWith(`${todayKey}|`);
    if (!alertedTodayInApp && currentHHMM < (acct.alertTime || '09:00')) {
      return;
    }

    const summary = urgent
      .slice(0, 4)
      .map(({ item, st }) => `• ${item.name} (${st.label})`)
      .join('\n');

    const notifTitle =
      acct.type === 'shop'
        ? `🏪 Shop Stock Alert (${acct.accountName}): ${urgent.length} batch(es)`
        : `🏠 Home Expiry Alert (${acct.accountName}): ${urgent.length} item(s)`;
    const pushed = await fireSystemNotification(notifTitle, summary);

    const channels = [];
    if (pushed) channels.push('browser-push');

    try {
      const res = await fetch(`${apiBase()}/api/alerts/sweep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: acct.id }),
      });
      if (res.ok) {
        const data = await res.json();
        const match = (data.triggered || []).find((t) => t.userId === acct.id);
        if (match && Array.isArray(match.channels)) {
          match.channels.forEach((c) => {
            if (!channels.includes(c)) channels.push(c);
          });
        }
      }
    } catch {
      // Static mode still logs browser auto-alert locally
    }

    if (channels.includes('whatsapp-cloud') || !apiBase()) {
      acct.lastAlertDate = todayKey;
    }
    acct.lastAlertSignature = signature;
    acct.alertLogs = [
      {
        id: `log_${Date.now()}`,
        sentAt: now.toISOString(),
        itemCount: urgent.length,
        summary: urgent.slice(0, 3).map((u) => `${u.item.name} (${u.st.label})`).join(', '),
        items: urgent.map(({ item, st }) => ({
          name: item.name,
          category: item.category,
          expiryDate: item.expiryDate,
          status: st.label,
          qty: item.qty || 1,
        })),
        channels: channels.length ? channels : ['in-app-banner'],
        whatsappAutoSent: channels.includes('whatsapp-cloud'),
      },
      ...(acct.alertLogs || []),
    ].slice(0, 30);

    saveStore(false);
  }

  function openAlertsCenter() {
    const acct = getActiveAccount();
    if (!acct) return;

    const noteEl = $('waTestNote');
    if (noteEl) {
      noteEl.textContent = '';
      noteEl.classList.add('hidden');
    }

    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    $('engineBrowserStatus').textContent =
      perm === 'granted'
        ? '🟢 Active (Fires automatically)'
        : perm === 'denied'
          ? '🔴 Blocked in browser settings'
          : '🟡 Permission needed once';
    $('btnModalAllowPush').classList.toggle('hidden', perm === 'granted' || perm === 'unsupported');

    $('engineWhatsappStatus').textContent = serverHealth.whatsappCloudConfigured
      ? `🟢 Auto-Send Active (+${acct.whatsappNumber})`
      : serverHealth.online
        ? '🟡 Local Mode (Add WHATSAPP_TOKEN in .env for background WhatsApp)'
        : '🟡 Static Mode (Browser auto-notifications active)';

    $('engineScheduleTime').textContent = `${acct.alertTime || '09:00'} daily (+ immediate on urgent scan)`;

    const logsEl = $('alertLogsList');
    logsEl.innerHTML = '';
    const logs = acct.alertLogs || [];
    if (logs.length === 0) {
      logsEl.innerHTML =
        '<div class="alert-log-item"><small>No automatic alerts fired yet. When an item enters your reminder window, alerts trigger automatically.</small></div>';
    } else {
      for (const log of logs) {
        const div = document.createElement('div');
        div.className = 'alert-log-item';
        const itemsList = Array.isArray(log.items) ? log.items : [];
        const fallbackSummary = log.summary || '';

        const head = document.createElement('div');
        head.className = 'alert-log-head';
        head.innerHTML = `
          <div>
            <strong>${log.itemCount} item(s) alerted</strong>
            <small>${new Date(log.sentAt).toLocaleString('en-IN')} • ${escapeHtml((log.channels || []).join(', '))}</small>
          </div>
        `;

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'alert-toggle-btn';
        toggleBtn.textContent = 'Show List ⌄';

        const dropdown = document.createElement('div');
        dropdown.className = 'alert-log-dropdown hidden';

        if (itemsList.length > 0) {
          itemsList.forEach((entry, idx) => {
            const row = document.createElement('div');
            row.className = 'alert-sub-row';
            row.innerHTML = `
              <span><strong>${idx + 1}. ${escapeHtml(entry.name)}</strong> (Qty: ${entry.qty || 1})</span>
              <span>${escapeHtml(entry.status)} • ${formatReadableDate(entry.expiryDate)}</span>
            `;
            dropdown.appendChild(row);
          });
        } else {
          const row = document.createElement('div');
          row.className = 'alert-sub-row';
          row.textContent = fallbackSummary || 'No item details recorded.';
          dropdown.appendChild(row);
        }

        toggleBtn.addEventListener('click', () => {
          const opening = dropdown.classList.contains('hidden');
          dropdown.classList.toggle('hidden', !opening);
          toggleBtn.textContent = opening ? 'Hide List ^' : 'Show List ⌄';
        });

        head.appendChild(toggleBtn);
        div.appendChild(head);
        div.appendChild(dropdown);
        logsEl.appendChild(div);
      }
    }
    openModal('alertsModal');
  }

  function buildWhatsAppUrl(text) {
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  function getUrgentEntries(acct) {
    return acct.items
      .map((item) => ({ item, st: getItemStatus(item) }))
      .filter(({ st }) => st.key === 'expired' || st.key === 'soon')
      .sort((a, b) => a.st.left - b.st.left);
  }

  function getExportEntriesForAccount(acct, selectedStatuses, dateFrom, dateTo) {
    if (!acct) return [];
    const wantSet = new Set(selectedStatuses || []);
    if (wantSet.size === 0) return [];

    const out = [];
    for (const item of acct.items || []) {
      const st = getItemStatus(item);
      if (!wantSet.has(st.key)) continue;
      const exp = item.expiryDate || '';
      if (dateFrom && (!exp || exp < dateFrom)) continue;
      if (dateTo && (!exp || exp > dateTo)) continue;
      out.push({ item, st });
    }

    if (wantSet.has('history')) {
      for (const h of acct.history || []) {
        const exp = h.expiryDate || (h.closedAt ? String(h.closedAt).slice(0, 10) : '');
        if (dateFrom && (!exp || exp < dateFrom)) continue;
        if (dateTo && (!exp || exp > dateTo)) continue;
        const st = {
          key: 'history',
          left: null,
          label: h.outcome === 'used' ? 'Completed / Sold' : 'Removed',
        };
        out.push({ item: { ...h, expiryDate: exp }, st });
      }
    }

    out.sort((a, b) => {
      const la = a.st.left === null || a.st.left === undefined ? Number.POSITIVE_INFINITY : a.st.left;
      const lb = b.st.left === null || b.st.left === undefined ? Number.POSITIVE_INFINITY : b.st.left;
      if (la !== lb) return la - lb;
      return String(a.item.name || '').localeCompare(String(b.item.name || ''));
    });
    return out;
  }

  function groupEntriesByCategory(entries) {
    const map = new Map();
    for (const entry of entries) {
      const cat = String(entry.item.category || 'Other').trim() || 'Other';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat).push(entry);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }

  function readExportModalFilterState() {
    const statuses = Array.from(document.querySelectorAll('#exportStatusGroup input[type="checkbox"]:checked')).map(
      (cb) => cb.value
    );
    const dateFrom = $('exportDateFrom').value || '';
    const dateTo = $('exportDateTo').value || '';
    return { statuses, dateFrom, dateTo };
  }

  function formatFilterBadgeText(statuses, dateFrom, dateTo) {
    const names = {
      expired: 'Expired',
      soon: 'Expiring Soon',
      safe: 'Fresh / Safe',
      history: 'Finished',
    };
    const stText = statuses.map((s) => names[s] || s).join(', ') || 'None';
    const rangeText =
      dateFrom && dateTo
        ? `${formatReadableDate(dateFrom)} to ${formatReadableDate(dateTo)}`
        : dateFrom
          ? `From ${formatReadableDate(dateFrom)}`
          : dateTo
            ? `Up to ${formatReadableDate(dateTo)}`
            : 'All Dates';
    return { stText, rangeText };
  }

  const EXPORT_STATUS_TABS = [
    { key: 'expired', sheetName: 'Expired', label: 'Expired' },
    { key: 'soon', sheetName: 'Expiring Soon', label: 'Expiring Soon' },
    { key: 'safe', sheetName: 'Fresh Safe', label: 'Fresh / Safe' },
    { key: 'history', sheetName: 'Finished', label: 'Finished' },
  ];

  function updateExportPreview() {
    const acct = getActiveAccount();
    if (!acct) return;

    let cExpired = 0;
    let cSoon = 0;
    let cSafe = 0;
    for (const item of acct.items || []) {
      const k = getItemStatus(item).key;
      if (k === 'expired') cExpired++;
      else if (k === 'soon') cSoon++;
      else cSafe++;
    }
    $('expCountExpired').textContent = String(cExpired);
    $('expCountSoon').textContent = String(cSoon);
    $('expCountSafe').textContent = String(cSafe);
    $('expCountHistory').textContent = String((acct.history || []).length);

    const { statuses, dateFrom, dateTo } = readExportModalFilterState();
    const matched = getExportEntriesForAccount(acct, statuses, dateFrom, dateTo);
    const statusSet = new Set(statuses);
    const selectedTabs = EXPORT_STATUS_TABS.filter((t) => statusSet.has(t.key));

    const summaryEl = $('shareListSummary');
    const pillsEl = $('exportSheetsPreview');
    pillsEl.innerHTML = '';

    if (selectedTabs.length === 0) {
      summaryEl.textContent = 'Select at least one status from the picklist above.';
      $('btnShareExcel').disabled = true;
      $('btnShareExcelWhatsapp').disabled = true;
      return;
    }

    $('btnShareExcel').disabled = false;
    $('btnShareExcelWhatsapp').disabled = false;
    summaryEl.textContent = `${matched.length} item(s) matched • Overview + ${selectedTabs.length} picklist sheet(s)`;

    const overviewPill = document.createElement('span');
    overviewPill.className = 'sheet-tab-pill';
    overviewPill.textContent = 'Overview';
    pillsEl.appendChild(overviewPill);

    for (const tab of selectedTabs) {
      const count = matched.filter((e) => e.st.key === tab.key).length;
      const pill = document.createElement('span');
      pill.className = 'sheet-tab-pill';
      pill.textContent = `${tab.label} (${count})`;
      pillsEl.appendChild(pill);
    }
  }

  function openExportModal(preset = 'all') {
    const acct = getActiveAccount();
    if (!acct) return;

    const notice = $('waShareNotice');
    if (notice) {
      notice.textContent = '';
      notice.classList.add('hidden');
    }

    const wantSet = preset === 'urgent' ? new Set(['expired', 'soon']) : new Set(['expired', 'soon', 'safe']);
    document.querySelectorAll('#exportStatusGroup input[type="checkbox"]').forEach((cb) => {
      cb.checked = wantSet.has(cb.value);
    });
    $('exportDateFrom').value = '';
    $('exportDateTo').value = '';
    document.querySelectorAll('[data-exp-range]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.expRange === 'all');
    });

    updateExportPreview();
    openModal('shareListModal');
  }

  // ---------- Pure JS Multi-Sheet .xlsx Builder (OOXML + ZIP Store) ----------
  function escapeXml(str) {
    return String(str ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function excelColName(n) {
    let s = '';
    let idx = n;
    while (idx > 0) {
      const rem = (idx - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      idx = Math.floor((idx - 1) / 26);
    }
    return s;
  }

  function sanitizeSheetName(raw, usedLower) {
    let base = String(raw || 'Other')
      .replace(/[:\\/?*\[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!base) base = 'Other';
    if (base.toLowerCase() === 'history') base = 'Finished History';
    let candidate = base.slice(0, 31).trim() || 'Sheet';
    let counter = 2;
    while (usedLower.has(candidate.toLowerCase())) {
      const suffix = ` (${counter})`;
      candidate = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
      counter++;
    }
    usedLower.add(candidate.toLowerCase());
    return candidate;
  }

  function buildWorksheetXml(rows, colWidths, autoFilterRef = '') {
    const colsXml = colWidths
      .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
      .join('');

    const rowsXml = rows
      .map((cells, rIdx) => {
        const rNum = rIdx + 1;
        const cellsXml = cells
          .map((cell, cIdx) => {
            if (cell === null || cell === undefined) return '';
            const ref = `${excelColName(cIdx + 1)}${rNum}`;
            const val = typeof cell === 'object' && cell !== null && 'v' in cell ? cell.v : cell;
            const style = typeof cell === 'object' && cell !== null && cell.s ? ` s="${cell.s}"` : '';
            if (typeof val === 'number' && Number.isFinite(val)) {
              return `<c r="${ref}" t="n"${style}><v>${val}</v></c>`;
            }
            const text = String(val ?? '');
            if (text === '' && !style) return '';
            return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rNum}">${cellsXml}</row>`;
      })
      .join('');

    const afXml = autoFilterRef ? `<autoFilter ref="${autoFilterRef}"/>` : '';
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<cols>${colsXml}</cols>` +
      `<sheetData>${rowsXml}</sheetData>` +
      afXml +
      '</worksheet>'
    );
  }

  const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      tbl[i] = c >>> 0;
    }
    return tbl;
  })();

  function crc32Bytes(u8) {
    let crc = 0xffffffff;
    for (let i = 0; i < u8.length; i++) {
      crc = CRC32_TABLE[(crc ^ u8[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZipStore(entries) {
    const enc = new TextEncoder();
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;

    const now = new Date();
    const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const dataBytes = typeof entry.data === 'string' ? enc.encode(entry.data) : entry.data;
      const crc = crc32Bytes(dataBytes);
      const size = dataBytes.length;

      const lh = new Uint8Array(30 + nameBytes.length);
      const lhv = new DataView(lh.buffer);
      lhv.setUint32(0, 0x04034b50, true);
      lhv.setUint16(4, 20, true);
      lhv.setUint16(6, 0x0800, true);
      lhv.setUint16(8, 0, true);
      lhv.setUint16(10, dosTime, true);
      lhv.setUint16(12, dosDate, true);
      lhv.setUint32(14, crc, true);
      lhv.setUint32(18, size, true);
      lhv.setUint32(22, size, true);
      lhv.setUint16(26, nameBytes.length, true);
      lhv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      localChunks.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const chv = new DataView(ch.buffer);
      chv.setUint32(0, 0x02014b50, true);
      chv.setUint16(4, 20, true);
      chv.setUint16(6, 20, true);
      chv.setUint16(8, 0x0800, true);
      chv.setUint16(10, 0, true);
      chv.setUint16(12, dosTime, true);
      chv.setUint16(14, dosDate, true);
      chv.setUint32(16, crc, true);
      chv.setUint32(20, size, true);
      chv.setUint32(24, size, true);
      chv.setUint16(28, nameBytes.length, true);
      chv.setUint16(30, 0, true);
      chv.setUint16(32, 0, true);
      chv.setUint16(34, 0, true);
      chv.setUint16(36, 0, true);
      chv.setUint32(38, 0, true);
      chv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      centralChunks.push(ch);
      offset += lh.length + size;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const c of centralChunks) centralSize += c.length;

    const eocd = new Uint8Array(22);
    const eocdv = new DataView(eocd.buffer);
    eocdv.setUint32(0, 0x06054b50, true);
    eocdv.setUint16(4, 0, true);
    eocdv.setUint16(6, 0, true);
    eocdv.setUint16(8, entries.length, true);
    eocdv.setUint16(10, entries.length, true);
    eocdv.setUint32(12, centralSize, true);
    eocdv.setUint32(16, centralOffset, true);
    eocdv.setUint16(20, 0, true);

    const out = new Uint8Array(centralOffset + centralSize + eocd.length);
    let pos = 0;
    for (const c of localChunks) {
      out.set(c, pos);
      pos += c.length;
    }
    for (const c of centralChunks) {
      out.set(c, pos);
      pos += c.length;
    }
    out.set(eocd, pos);
    return out;
  }

  function buildMultiSheetXlsx(acct, entries, filterMeta, statuses) {
    const statusSet = new Set(statuses && statuses.length ? statuses : EXPORT_STATUS_TABS.map((t) => t.key));
    const selectedTabs = EXPORT_STATUS_TABS.filter((t) => statusSet.has(t.key));
    const categoryGroups = groupEntriesByCategory(entries);
    const usedNames = new Set();
    const sheets = [];

    const overviewName = sanitizeSheetName('Overview', usedNames);
    const statusSheetMeta = selectedTabs.map((tab) => {
      const list = entries
        .filter((e) => e.st.key === tab.key)
        .sort((a, b) => {
          const catCmp = String(a.item.category || 'Other').localeCompare(String(b.item.category || 'Other'));
          if (catCmp !== 0) return catCmp;
          const la = a.st.left === null || a.st.left === undefined ? Number.POSITIVE_INFINITY : a.st.left;
          const lb = b.st.left === null || b.st.left === undefined ? Number.POSITIVE_INFINITY : b.st.left;
          if (la !== lb) return la - lb;
          return String(a.item.name || '').localeCompare(String(b.item.name || ''));
        });
      return {
        ...tab,
        list,
        sheetName: sanitizeSheetName(tab.sheetName, usedNames),
      };
    });

    // Overview Sheet (Picklist Sheets Summary + Product Category Breakdown)
    const { stText, rangeText } = filterMeta;
    const overviewRows = [
      [{ v: `ExpiryClock Report — ${acct.accountName}`, s: 1 }],
      [{ v: `Picklist Sheets: ${stText} | Date Range: ${rangeText} | Generated: ${formatDateInput(todayLocal())}`, s: 5 }],
      [],
      [{ v: '1. Selected Picklist Sheets Summary', s: 5 }],
      [
        { v: 'Excel Sheet Tab', s: 2 },
        { v: 'Picklist Status', s: 2 },
        { v: 'Items Count', s: 2 },
        { v: 'Total Qty', s: 2 },
        { v: 'Stock Value (INR)', s: 2 },
      ],
    ];

    let sumItems = 0;
    let sumQty = 0;
    let sumVal = 0;
    for (const meta of statusSheetMeta) {
      let tQty = 0;
      let tVal = 0;
      for (const { item } of meta.list) {
        const q = Number(item.qty || 1);
        tQty += q;
        tVal += Number(item.price || 0) * q;
      }
      sumItems += meta.list.length;
      sumQty += tQty;
      sumVal += tVal;
      const stStyle = meta.key === 'expired' ? 3 : meta.key === 'soon' ? 4 : meta.key === 'safe' ? 7 : 8;
      overviewRows.push([
        { v: meta.sheetName, s: 0 },
        { v: meta.label, s: stStyle },
        { v: meta.list.length, s: 0 },
        { v: tQty, s: 0 },
        { v: tVal, s: 0 },
      ]);
    }
    overviewRows.push([
      { v: 'TOTAL', s: 6 },
      { v: `${statusSheetMeta.length} Picklist Sheets`, s: 6 },
      { v: sumItems, s: 6 },
      { v: sumQty, s: 6 },
      { v: sumVal, s: 6 },
    ]);

    overviewRows.push([]);
    overviewRows.push([{ v: '2. Product Category Breakdown', s: 5 }]);
    overviewRows.push([
      { v: 'Product Category', s: 2 },
      { v: 'Expired', s: 2 },
      { v: 'Expiring Soon', s: 2 },
      { v: 'Fresh / Safe', s: 2 },
      { v: 'Finished', s: 2 },
      { v: 'Total Items', s: 2 },
      { v: 'Total Qty', s: 2 },
      { v: 'Stock Value (INR)', s: 2 },
    ]);

    let gExp = 0;
    let gSoon = 0;
    let gSafe = 0;
    let gHist = 0;
    let gItems = 0;
    let gQty = 0;
    let gVal = 0;

    if (categoryGroups.length === 0) {
      overviewRows.push([{ v: 'No matching items in selected statuses / dates.', s: 0 }]);
    } else {
      for (const [cat, list] of categoryGroups) {
        let cExp = 0;
        let cSoon = 0;
        let cSafe = 0;
        let cHist = 0;
        let cQty = 0;
        let cVal = 0;
        for (const { item, st } of list) {
          if (st.key === 'expired') cExp++;
          else if (st.key === 'soon') cSoon++;
          else if (st.key === 'safe') cSafe++;
          else cHist++;
          const q = Number(item.qty || 1);
          cQty += q;
          cVal += Number(item.price || 0) * q;
        }
        gExp += cExp;
        gSoon += cSoon;
        gSafe += cSafe;
        gHist += cHist;
        gItems += list.length;
        gQty += cQty;
        gVal += cVal;

        overviewRows.push([
          { v: cat, s: 0 },
          { v: cExp, s: cExp > 0 ? 3 : 0 },
          { v: cSoon, s: cSoon > 0 ? 4 : 0 },
          { v: cSafe, s: cSafe > 0 ? 7 : 0 },
          { v: cHist, s: 0 },
          { v: list.length, s: 0 },
          { v: cQty, s: 0 },
          { v: cVal, s: 0 },
        ]);
      }
      overviewRows.push([
        { v: 'GRAND TOTAL', s: 6 },
        { v: gExp, s: 6 },
        { v: gSoon, s: 6 },
        { v: gSafe, s: 6 },
        { v: gHist, s: 6 },
        { v: gItems, s: 6 },
        { v: gQty, s: 6 },
        { v: gVal, s: 6 },
      ]);
    }

    sheets.push({
      name: overviewName,
      xml: buildWorksheetXml(overviewRows, [24, 18, 16, 15, 16, 13, 12, 18]),
    });

    // Separate Sheet Per Selected Multi-Picklist Status (items organized by Product Category)
    const statusColWidths = [7, 18, 28, 14, 18, 11, 9, 15, 17, 14, 16, 22, 26];
    for (const meta of statusSheetMeta) {
      const rows = [
        [{ v: `${acct.accountName} — ${meta.label} (${meta.list.length} items) | Date Range: ${rangeText}`, s: 1 }],
        [
          { v: 'S.No', s: 2 },
          { v: 'Category', s: 2 },
          { v: 'Item Name', s: 2 },
          { v: 'Expiry Date', s: 2 },
          { v: 'Status', s: 2 },
          { v: 'Days Left', s: 2 },
          { v: 'Qty', s: 2 },
          { v: 'Unit Price (INR)', s: 2 },
          { v: 'Total Value (INR)', s: 2 },
          { v: 'Batch', s: 2 },
          { v: 'Rack / Shelf', s: 2 },
          { v: 'Barcode / QR', s: 2 },
          { v: 'Notes', s: 2 },
        ],
      ];

      let tabQty = 0;
      let tabVal = 0;
      if (meta.list.length === 0) {
        rows.push([
          { v: '', s: 0 },
          { v: '—', s: 0 },
          { v: `No items in "${meta.label}" for selected date range.`, s: 0 },
        ]);
      } else {
        meta.list.forEach(({ item, st }, idx) => {
          const q = Number(item.qty || 1);
          const unit = Number(item.price || 0);
          const tot = unit * q;
          tabQty += q;
          tabVal += tot;
          const stStyle = st.key === 'expired' ? 3 : st.key === 'soon' ? 4 : st.key === 'safe' ? 7 : 8;
          rows.push([
            { v: idx + 1, s: 0 },
            { v: item.category || 'Other', s: 0 },
            { v: item.name || '', s: 0 },
            { v: item.expiryDate || '', s: 0 },
            { v: st.label, s: stStyle },
            { v: st.left === null || st.left === undefined ? '—' : st.left, s: 0 },
            { v: q, s: 0 },
            { v: unit || 0, s: 0 },
            { v: tot || 0, s: 0 },
            { v: item.batch || '', s: 0 },
            { v: item.rack || '', s: 0 },
            { v: item.code || '', s: 0 },
            { v: item.notes || '', s: 0 },
          ]);
        });
      }

      rows.push([
        { v: '', s: 6 },
        { v: `${meta.label} Total`, s: 6 },
        { v: `${meta.list.length} items`, s: 6 },
        { v: '', s: 6 },
        { v: '', s: 6 },
        { v: '', s: 6 },
        { v: tabQty, s: 6 },
        { v: '', s: 6 },
        { v: tabVal, s: 6 },
        { v: '', s: 6 },
        { v: '', s: 6 },
        { v: '', s: 6 },
        { v: '', s: 6 },
      ]);

      sheets.push({
        name: meta.sheetName,
        xml: buildWorksheetXml(
          rows,
          statusColWidths,
          meta.list.length > 0 ? `A2:M${2 + meta.list.length}` : 'A2:M2'
        ),
      });
    }

    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="7">' +
      '<font><sz val="11"/><name val="Calibri"/><color rgb="FF0F172A"/></font>' +
      '<font><b/><sz val="12"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF991B1B"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF92400E"/></font>' +
      '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF475569"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF166534"/></font>' +
      '</fonts>' +
      '<fills count="9">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF0D9488"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>' +
      '</fills>' +
      '<borders count="2">' +
      '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>' +
      '</borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="9">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0"/>' +
      '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0"/>' +
      '<xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0"/>' +
      '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="5" fillId="6" borderId="1" xfId="0"/>' +
      '<xf numFmtId="0" fontId="6" fillId="7" borderId="1" xfId="0"/>' +
      '<xf numFmtId="0" fontId="5" fillId="8" borderId="1" xfId="0"/>' +
      '</cellXfs>' +
      '</styleSheet>';

    const contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
        )
        .join('') +
      '</Types>';

    const rootRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';

    const workbookXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets>' +
      sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets>' +
      '</workbook>';

    const workbookRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
        )
        .join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>';

    const zipFiles = [
      { name: '[Content_Types].xml', data: contentTypesXml },
      { name: '_rels/.rels', data: rootRelsXml },
      { name: 'xl/workbook.xml', data: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
      { name: 'xl/styles.xml', data: stylesXml },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: s.xml })),
    ];

    return { bytes: buildZipStore(zipFiles), sheetCount: sheets.length };
  }

  function prepareFilteredExcelPayload() {
    const acct = getActiveAccount();
    if (!acct) return null;
    const { statuses, dateFrom, dateTo } = readExportModalFilterState();
    if (statuses.length === 0) {
      showToast('Select at least one status from the picklist.');
      return null;
    }
    const entries = getExportEntriesForAccount(acct, statuses, dateFrom, dateTo);
    const filterMeta = formatFilterBadgeText(statuses, dateFrom, dateTo);
    const { bytes, sheetCount } = buildMultiSheetXlsx(acct, entries, filterMeta, statuses);
    const filename = `expiryclock-${acct.type}-report-${formatDateInput(todayLocal())}.xlsx`;
    const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    return { acct, entries, statuses, bytes, sheetCount, filename, mime };
  }

  function buildFilteredCsvString(acct, entries) {
    const header = [
      'Picklist Status',
      'Category',
      'Item Name',
      'Expiry Date',
      'Status Detail',
      'Days Left',
      'Qty',
      'Unit Price (INR)',
      'Total Value (INR)',
      'Batch',
      'Rack',
      'Barcode / QR',
      'Notes',
    ];
    const lines = [header.join(',')];
    for (const { item, st } of entries) {
      const q = Number(item.qty || 1);
      const unit = Number(item.price || 0);
      const stBucket = st.key === 'expired' ? 'Expired' : st.key === 'soon' ? 'Expiring Soon' : st.key === 'safe' ? 'Fresh / Safe' : 'Finished';
      const row = [
        stBucket,
        item.category || 'Other',
        item.name || '',
        item.expiryDate || '',
        st.label,
        st.left === null || st.left === undefined ? '' : st.left,
        q,
        unit,
        unit * q,
        item.batch || '',
        item.rack || '',
        item.code || '',
        item.notes || '',
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
      lines.push(row.join(','));
    }
    return '\uFEFF' + lines.join('\n');
  }

  async function downloadFilteredExcelLocal() {
    const payload = prepareFilteredExcelPayload();
    if (!payload) return;
    const result = await downloadFile(payload.filename, payload.bytes, payload.mime);
    if (result === 'cancelled') return;

    if (result === 'needs_fallback') {
      const btn = $('btnShareExcel');
      const notice = $('waShareNotice');
      const orig = btn ? btn.textContent : '';
      if (cloudEnabled() && window.ShelfGuardCloud?.uploadReportXlsx) {
        if (btn) {
          btn.disabled = true;
          btn.textContent = currentLang === 'hi' ? '⏳ Excel तैयार हो रही है...' : '⏳ Preparing Excel file...';
        }
        try {
          const up = await window.ShelfGuardCloud.uploadReportXlsx(payload.filename, payload.bytes);
          if (up.ok && up.publicUrl) {
            if (notice) {
              notice.innerHTML = `${currentLang === 'hi' ? 'फ़ोन APK में डाउनलोड लिंक:' : 'Tap to open/download Excel:'} <a href="${up.publicUrl}" target="_blank" rel="noopener">${escapeHtml(payload.filename)}</a>`;
              notice.classList.remove('hidden');
            }
            window.open(up.publicUrl, '_system');
            showToast(currentLang === 'hi' ? 'Excel लिंक खुल रहा है!' : 'Opening Excel download link...');
            return;
          }
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.textContent = orig;
          }
        }
      }
      showToast(currentLang === 'hi'
        ? 'पुराने APK में Share WhatsApp बटन या नया APK अपडेट इस्तेमाल करें।'
        : 'Use WhatsApp Share below or update APK for direct Downloads.');
      return;
    }

    closeModal('shareListModal');
    showToast(
      result === 'native'
        ? `Saved ${payload.filename} to Downloads/ExpiryClock!`
        : result === 'shared'
          ? `Excel (.xlsx) ready to save or share!`
          : `Downloaded ${payload.filename} (${payload.sheetCount} sheets)!`
    );
  }

  async function shareExcelOnWhatsapp() {
    const payload = prepareFilteredExcelPayload();
    if (!payload) return;

    const notice = $('waShareNotice');
    if (notice) notice.classList.add('hidden');
    const btn = $('btnShareExcelWhatsapp');
    const originalBtnText = btn ? btn.textContent : '';

    // 1. Upload .xlsx to public cloud storage and open WhatsApp contact picker with a real clickable .xlsx download link
    if (cloudEnabled() && window.ShelfGuardCloud?.uploadReportXlsx) {
      if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Preparing clickable Excel link...';
      }
      try {
        const up = await window.ShelfGuardCloud.uploadReportXlsx(payload.filename, payload.bytes);
        if (up.ok && up.publicUrl) {
          const stSet = new Set(payload.statuses || []);
          const sheetList = ['Overview', ...EXPORT_STATUS_TABS.filter((t) => stSet.has(t.key)).map((t) => t.label)].join(', ');
          const viewerUrl = new URL('./report.html', window.location.href);
          viewerUrl.searchParams.set('f', up.filename);
          const msg = `*ExpiryClock Excel Report — ${payload.acct.accountName}*\nItems: ${payload.entries.length}\nSheets: ${sheetList}\n\nOpen Excel Sheets:\n${viewerUrl.toString()}`;
          closeModal('shareListModal');
          window.open(buildWhatsAppUrl(msg), '_blank', 'noopener');
          showToast('Excel viewer link opened in WhatsApp — pick your contact!');
          return;
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = originalBtnText;
        }
      }
    }

    // 2. Fallback on phones / Safari that permit direct file sharing via native Share Sheet
    const xlsxFile = new File([payload.bytes], payload.filename, { type: payload.mime });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [xlsxFile] })) {
      try {
        await navigator.share({
          title: `ExpiryClock — ${payload.acct.accountName}`,
          files: [xlsxFile],
        });
        closeModal('shareListModal');
        showToast(`Excel (.xlsx) with ${payload.sheetCount} sheets shared!`);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    const csvName = payload.filename.replace(/\.xlsx$/i, '.csv');
    const csvFile = new File([buildFilteredCsvString(payload.acct, payload.entries)], csvName, {
      type: 'text/csv',
    });
    if (isMobileDevice && navigator.share && navigator.canShare && navigator.canShare({ files: [csvFile] })) {
      try {
        await navigator.share({
          title: `ExpiryClock — ${payload.acct.accountName}`,
          files: [csvFile],
        });
        closeModal('shareListModal');
        showToast('Excel-compatible spreadsheet (.csv) attached for WhatsApp!');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    if (notice) {
      notice.textContent =
        'Cloud Excel link needs Supabase storage upload permission once (or click "Download Excel (.xlsx) Locally" above and attach the file manually in WhatsApp).';
      notice.classList.remove('hidden');
    }
    showToast('Use Download Excel (.xlsx) above, then attach the file in WhatsApp.');
  }

  function shareAllUrgentWhatsApp() {
    const acct = getActiveAccount();
    if (!acct) return;
    const urgent = getUrgentEntries(acct);
    openExportModal(urgent.length > 0 ? 'urgent' : 'all');
  }

  function shareSingleWhatsApp(item, st) {
    const acct = getActiveAccount();
    if (isShopAccount() && isItemDiscountEligible(item, st, acct)) {
      openClearanceModal(item.id);
      return;
    }
    const msg = `*[EXPIRY REMINDER] ${acct.accountName}*\nItem: *${item.name}*\nStatus: ${st.label}\nExpiry: ${formatReadableDate(item.expiryDate)}\nQty: ${item.qty || 1}\n\nMark finished in ExpiryClock if already used.`;
    window.open(buildWhatsAppUrl(msg), '_blank', 'noopener');
  }

  // ---------- QR / Barcode Sticker Generator ----------
  function renderStickerGraphic() {
    const spec = getCurrentStickerSpec();
    const target = $('stkCodeGraphic');
    target.innerHTML = '';

    if (!spec.name || !spec.hasExpiry || !spec.hasValidQty || !spec.hasPrice) {
      $('stkPreviewTitle').textContent = spec.name || (currentLang === 'hi' ? 'स्टिकर प्रीव्यू' : 'QR Sticker Preview');
      const missing = [];
      if (!spec.name) missing.push(currentLang === 'hi' ? 'नाम' : 'Name');
      if (!spec.hasExpiry) missing.push(currentLang === 'hi' ? 'तारीख या दिन' : 'Date or Days');
      if (!spec.hasValidQty) missing.push(currentLang === 'hi' ? 'मात्रा' : 'Qty');
      if (!spec.hasPrice) missing.push(currentLang === 'hi' ? 'कीमत (₹)' : 'Price (₹)');
      $('stkPreviewMeta').textContent = currentLang === 'hi'
        ? `ज़रूरी भरें: ${missing.join(', ')}`
        : `Required: ${missing.join(', ')}`;
      $('stkPayloadText').textContent = 'SG|<Item>|<Category>|<Days>|<Qty>|<Price>|<Unit>|<Date>';
      target.innerHTML = `<div class="stk-empty-hint">${
        currentLang === 'hi'
          ? 'नाम, तारीख/दिन, मात्रा और कीमत (₹) भरते ही QR बन जाएगा'
          : 'Enter Item Name, Expiry Date/Days, Qty & Price (₹) to generate QR'
      }</div>`;
      return;
    }

    const unitText = `${spec.qty} ${spec.unit}`;
    $('stkPreviewTitle').textContent = spec.name;
    $('stkPreviewMeta').textContent = `${spec.category} • ${unitText} • Exp: ${formatReadableDate(spec.expiryDate)} (+${spec.days}d) • ₹${spec.price}`;
    $('stkPayloadText').textContent = spec.payload;

    if (typeof window.qrcode === 'function') {
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(spec.payload);
        qr.make();
        target.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2 });
        return;
      } catch {
        // Fallback below
      }
    }

    target.innerHTML = buildDeterministicCodeSvg(spec.payload);
  }

  function resetStickerSavedPreview() {
    if ($('stkSavedImgWrap')) $('stkSavedImgWrap').classList.add('hidden');
    if ($('stkSavedImg')) $('stkSavedImg').removeAttribute('src');
  }

  function renderStickerPngData() {
    return new Promise((resolve, reject) => {
      const spec = getCurrentStickerSpec();
      if (!spec.name) {
        reject(new Error('EMPTY_NAME'));
        return;
      }
      const title = spec.name;
      const svg = $('stkCodeGraphic').querySelector('svg');
      if (!svg) {
        reject(new Error('NO_SVG'));
        return;
      }

      const svgData = new XMLSerializer().serializeToString(svg);
      const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgData)}`;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 440;
        canvas.height = 500;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 4;
        ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

        ctx.fillStyle = '#0f766e';
        ctx.font = 'bold 16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('EXPIRYCLOCK QR STICKER', canvas.width / 2, 48);

        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText(title.slice(0, 26), canvas.width / 2, 86);

        const qrSize = 260;
        ctx.drawImage(img, (canvas.width - qrSize) / 2, 110, qrSize, qrSize);

        ctx.fillStyle = '#475569';
        ctx.font = '600 17px sans-serif';
        ctx.fillText(`${spec.category} • ${spec.qty} ${spec.unit} • Exp ${spec.expiryDate}${spec.price ? ` • Rs.${spec.price}` : ''}`, canvas.width / 2, 412);

        ctx.fillStyle = '#64748b';
        ctx.font = '500 14px sans-serif';
        ctx.fillText('Scan with ExpiryClock to edit or track expiry', canvas.width / 2, 452);

        const dataUrl = canvas.toDataURL('image/png');
        const filename = `sticker-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'label'}.png`;
        canvas.toBlob(
          (blob) => resolve({ title, filename, dataUrl, blob }),
          'image/png'
        );
      };
      img.onerror = () => reject(new Error('SVG_RENDER_ERR'));
      img.src = svgUrl;
    });
  }

  function showStickerSavedImageFallback(dataUrl) {
    if ($('stkSavedImg') && $('stkSavedImgWrap')) {
      $('stkSavedImg').src = dataUrl;
      $('stkSavedImgWrap').classList.remove('hidden');
    }
    if ($('stkSavedImgHint')) {
      $('stkSavedImgHint').textContent = currentLang === 'hi'
        ? 'फ़ोन में सेव या प्रिंट करने के लिए इमेज को दबाकर रखें (Long press)।'
        : 'Long-press the sticker image above to Save or Share on phone.';
    }
  }

  let stickerLinkedItemId = null;
  let stickerCreatedFromModal = false;

  function getCurrentStickerSpec() {
    const name = $('stkName').value.trim();
    const category = $('stkCategory').value.trim() || 'Groceries';
    const rawDate = $('stkExpiryDate')?.value?.trim() || '';
    const rawDays = $('stkDays').value.trim();
    const numDays = Number(rawDays);
    let days = 0;
    let expiryDate = '';
    let hasExpiry = false;
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      expiryDate = rawDate;
      days = Math.max(1, daysUntil(rawDate));
      hasExpiry = true;
    } else if (rawDays !== '' && Number.isFinite(numDays) && numDays >= 1) {
      days = Math.round(numDays);
      expiryDate = formatDateInput(addDays(todayLocal(), days));
      hasExpiry = true;
    }

    const rawQtyStr = $('stkQty')?.value?.trim() || '';
    const rawQty = Number(rawQtyStr);
    const hasValidQty = rawQtyStr !== '' && Number.isFinite(rawQty) && rawQty > 0;
    const qty = hasValidQty ? Math.round(rawQty * 100) / 100 : 0;
    const unit = $('stkUnit')?.value?.trim() || 'pcs';

    const rawPriceStr = $('stkPrice').value.trim();
    const priceNum = Number(rawPriceStr);
    const hasPrice = rawPriceStr !== '' && Number.isFinite(priceNum) && priceNum > 0;
    const price = hasPrice ? String(Math.round(priceNum * 100) / 100) : '';

    const payload = name && hasExpiry && hasValidQty && hasPrice ? `SG|${name}|${category}|${days}|${qty}|${price}|${unit}|${expiryDate}` : '';
    return { name, category, days, expiryDate, hasExpiry, qty, hasValidQty, unit, price, priceNum, hasPrice, payload };
  }

  function validateStickerInputs({ focusOnError = true } = {}) {
    const spec = getCurrentStickerSpec();
    const hi = currentLang === 'hi';
    if (!spec.name) {
      showToast(hi ? 'पहले आइटम का नाम लिखें।' : 'Please enter Item Name first.');
      if (focusOnError) $('stkName').focus();
      return null;
    }
    if (!spec.hasExpiry) {
      showToast(hi ? 'एक्सपायरी तारीख या दिन (Days) भरना ज़रूरी है।' : 'Please enter either Expiry Date or Days.');
      if (focusOnError) ($('stkExpiryDate') || $('stkDays')).focus();
      return null;
    }
    if (!spec.hasValidQty) {
      showToast(hi ? 'सही मात्रा (Qty) भरना ज़रूरी है ताकि हिसाब सही रहे।' : 'Please enter Quantity (> 0) so total value calculates accurately.');
      if (focusOnError && $('stkQty')) $('stkQty').focus();
      return null;
    }
    if (!spec.hasPrice) {
      showToast(hi ? 'सही कीमत (₹) भरना ज़रूरी है ताकि हिसाब सही रहे।' : 'Please enter Unit Price (₹) so total value calculates accurately.');
      if (focusOnError) $('stkPrice').focus();
      return null;
    }
    return spec;
  }

  function saveStickerItemToInventory({ explicitClick = false } = {}) {
    const spec = validateStickerInputs({ focusOnError: explicitClick });
    if (!spec) return null;

    const acct = getActiveAccount();
    if (!acct) return null;

    let target = stickerLinkedItemId ? acct.items.find((i) => i.id === stickerLinkedItemId) : null;

    if (!target) {
      target = findExistingActiveMatch(acct, spec.payload, '', { name: spec.name, category: spec.category });
      if (target) {
        stickerLinkedItemId = target.id;
      }
    }

    if (target) {
      target.stickerCode = spec.payload;
      if (!target.code || target.code.startsWith('SG|')) target.code = spec.payload;
      if (stickerCreatedFromModal) {
        target.name = spec.name;
        target.category = spec.category;
        target.expiryDate = spec.expiryDate;
        target.qty = spec.qty;
        target.unit = spec.unit;
        target.price = Number(spec.price);
      }
      saveStore();
      render();
      if (explicitClick) {
        closeModal('stickerModal');
        showToast(currentLang === 'hi'
          ? `"${target.name}" सेव व QR से लिंक हो गया!`
          : `"${target.name}" saved & linked with QR!`);
      }
      return target;
    }

    const newItem = {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      createdAt: Date.now(),
      code: spec.payload,
      stickerCode: spec.payload,
      name: spec.name,
      category: spec.category,
      expiryDate: spec.expiryDate,
      qty: spec.qty,
      unit: spec.unit,
      price: Number(spec.price),
      remindDays: acct.defaultReminderDays || (isShopAccount() ? 15 : 3),
      batch: '',
      rack: '',
      notes: '',
    };
    acct.items.unshift(newItem);
    stickerLinkedItemId = newItem.id;
    stickerCreatedFromModal = true;
    saveStore();
    render();
    runAutoExpiryEngine();
    if (explicitClick) {
      closeModal('stickerModal');
      showToast(currentLang === 'hi'
        ? `"${newItem.name}" ऐप में सेव व QR से लिंक हो गया!`
        : `"${newItem.name}" saved to app & linked with QR!`);
    }
    return newItem;
  }

  async function downloadStickerPng() {
    if (!validateStickerInputs({ focusOnError: true })) return;
    saveStickerItemToInventory({ explicitClick: false });
    try {
      const { filename, dataUrl, blob } = await renderStickerPngData();
      showStickerSavedImageFallback(dataUrl);

      if (window.ShelfGuardAndroid?.saveBase64File) {
        const ok = window.ShelfGuardAndroid.saveBase64File(filename, 'image/png', dataUrl);
        if (ok) {
          showToast(currentLang === 'hi' ? 'स्टिकर इमेज Downloads में सेव हो गई!' : 'Sticker PNG saved to Downloads!');
          return;
        }
      }

      const result = blob ? await downloadFile(filename, blob, 'image/png') : 'needs_fallback';
      if (result === 'cancelled') return;
      if (result === 'shared') {
        showToast(currentLang === 'hi' ? 'स्टिकर शेयर/सेव शीट खुल गई!' : 'Choose Save Image or Share on your phone!');
        return;
      }
      if (result === 'downloaded') {
        showToast('Sticker PNG downloaded! Ready to print or share.');
        return;
      }
      showToast(currentLang === 'hi'
        ? 'नीचे बनी स्टिकर इमेज को दबाकर Save Image करें!'
        : 'Sticker image ready below — long-press to Save Image!');
    } catch {
      showToast('Could not generate sticker PNG — check Item Name & try again.');
    }
  }

  async function handlePrintSticker() {
    if (!validateStickerInputs({ focusOnError: true })) return;
    saveStickerItemToInventory({ explicitClick: false });
    if (window.ShelfGuardAndroid?.printCurrentPage) {
      window.ShelfGuardAndroid.printCurrentPage();
      return;
    }

    const isCapacitorNative = Boolean(window.Capacitor?.isNativePlatform?.());
    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

    if (isCapacitorNative || isMobile) {
      try {
        const { filename, dataUrl, blob } = await renderStickerPngData();
        showStickerSavedImageFallback(dataUrl);
        const pngFile = blob ? new File([blob], filename, { type: 'image/png' }) : null;
        if (pngFile && navigator.share && navigator.canShare && navigator.canShare({ files: [pngFile] })) {
          await navigator.share({ title: filename, files: [pngFile] });
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    if (isCapacitorNative) {
      showToast(currentLang === 'hi'
        ? 'नीचे बनी इमेज को Save करें, या Print के लिए नया APK इंस्टॉल करें।'
        : 'Image ready below — or update APK for direct Android Print.');
      return;
    }
    window.print();
  }

  function buildDeterministicCodeSvg(text) {
    let bars = '';
    let x = 8;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      for (let b = 0; b < 4; b++) {
        const w = ((code >> (b * 2)) & 3) + 1;
        if (b % 2 === 0) {
          bars += `<rect x="${x}" y="4" width="${w}" height="46" fill="#0f172a"/>`;
        }
        x += w + 1;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.min(240, x + 8)}" height="54" viewBox="0 0 ${x + 8} 54">${bars}</svg>`;
  }

  function openBlankStickerModal() {
    stickerLinkedItemId = null;
    stickerCreatedFromModal = false;
    $('stkName').value = '';
    $('stkCategory').value = 'Groceries';
    if ($('stkExpiryDate')) $('stkExpiryDate').value = '';
    $('stkDays').value = '';
    if ($('stkQty')) $('stkQty').value = '';
    if ($('stkUnit')) $('stkUnit').value = 'pcs';
    $('stkPrice').value = '';
    if ($('btnStickerSaveToApp')) {
      $('btnStickerSaveToApp').textContent = currentLang === 'hi' ? '💾 सेव करें व बंद करें' : '💾 Save Entry & Close';
    }
    resetStickerSavedPreview();
    renderStickerGraphic();
    openModal('stickerModal');
    setTimeout(() => $('stkName').focus(), 60);
  }

  function openStickerForItem(item) {
    stickerLinkedItemId = item.id;
    stickerCreatedFromModal = false;
    $('stkName').value = item.name;
    $('stkCategory').value = item.category;
    if ($('stkExpiryDate')) $('stkExpiryDate').value = item.expiryDate || '';
    $('stkDays').value = Math.max(1, daysUntil(item.expiryDate));
    if ($('stkQty')) $('stkQty').value = item.qty || 1;
    if ($('stkUnit')) $('stkUnit').value = item.unit || 'pcs';
    $('stkPrice').value = item.price || '';
    if ($('btnStickerSaveToApp')) {
      $('btnStickerSaveToApp').textContent = currentLang === 'hi' ? '💾 लिंक सेव करें व बंद करें' : '💾 Save Link & Close';
    }
    resetStickerSavedPreview();
    renderStickerGraphic();
    openModal('stickerModal');
  }

  let selectedProPlan = 'monthly';
  let adsenseScriptLoaded = false;

  function syncProUi(acct) {
    const isPro = Boolean(acct && acct.isPro);
    const adBar = $('adBannerBar');
    if (adBar) {
      adBar.classList.toggle('hidden', isPro || !acct);
    }

    const cfg = window.SHELFGUARD_CONFIG || {};
    const monthly = Number(cfg.PRO_MONTHLY_INR || 99);
    const badge = $('drawerProBadge');
    if (badge) {
      badge.textContent = isPro ? 'PRO ACTIVE' : `₹${monthly}`;
      badge.classList.toggle('is-pro', isPro);
    }

    if (!isPro && acct && cfg.ADSENSE_CLIENT && cfg.ADSENSE_SLOT && !adsenseScriptLoaded) {
      adsenseScriptLoaded = true;
      const adContent = $('adBannerContent');
      if (adContent) {
        const ins = document.createElement('ins');
        ins.className = 'adsbygoogle';
        ins.style.display = 'block';
        ins.setAttribute('data-ad-client', cfg.ADSENSE_CLIENT);
        ins.setAttribute('data-ad-slot', cfg.ADSENSE_SLOT);
        ins.setAttribute('data-ad-format', 'auto');
        ins.setAttribute('data-full-width-responsive', 'true');
        adContent.innerHTML = '';
        adContent.appendChild(ins);
        const s = document.createElement('script');
        s.async = true;
        s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(cfg.ADSENSE_CLIENT)}`;
        s.crossOrigin = 'anonymous';
        s.onload = () => {
          try {
            (window.adsbygoogle = window.adsbygoogle || []).push({});
          } catch {
            // ignore adblocker
          }
        };
        document.head.appendChild(s);
      }
    }
  }

  function updateProPlanSelection(plan) {
    selectedProPlan = plan === 'yearly' ? 'yearly' : 'monthly';
    const cfg = window.SHELFGUARD_CONFIG || {};
    const monthly = Number(cfg.PRO_MONTHLY_INR || 99);
    const yearly = Number(cfg.PRO_YEARLY_INR || 799);
    $('proMonthlyPriceText').textContent = `₹${monthly} / month`;
    $('proYearlyPriceText').textContent = `₹${yearly} / year`;

    document.querySelectorAll('[data-pro-plan]').forEach((card) => {
      card.classList.toggle('active', card.dataset.proPlan === selectedProPlan);
    });
    const payAmt = selectedProPlan === 'yearly' ? yearly : monthly;
    $('btnPayGoPro').textContent = `💳 Pay ₹${payAmt} & Remove Ads`;
  }

  function openProUpgradeModal() {
    const acct = getActiveAccount();
    const isPro = Boolean(acct && acct.isPro);
    $('proActiveBanner').classList.toggle('hidden', !isPro);
    $('proPurchaseSection').classList.toggle('hidden', isPro);
    $('proPaymentNotice').classList.add('hidden');
    updateProPlanSelection(selectedProPlan);
    openModal('proUpgradeModal');
  }

  let razorpayScriptPromise = null;

  function loadRazorpayCheckoutScript() {
    if (window.Razorpay) return Promise.resolve();
    if (razorpayScriptPromise) return razorpayScriptPromise;
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error('Could not load Razorpay checkout'));
      };
      document.head.appendChild(s);
    });
    return razorpayScriptPromise;
  }

  function activateProLocally(plan) {
    const acct = getActiveAccount();
    if (!acct) return;
    acct.isPro = true;
    acct.proPlan = plan === 'yearly' ? 'yearly' : 'monthly';
    saveStore(false);
    render();
    closeModal('proUpgradeModal');
    showToast('👑 Payment verified! ExpiryClock Pro is active & ads are off.');
  }

  async function handleProCheckout() {
    const cfg = window.SHELFGUARD_CONFIG || {};
    const notice = $('proPaymentNotice');
    const payBtn = $('btnPayGoPro');
    const acct = getActiveAccount();
    const payUrl = String(cfg.RAZORPAY_PAYMENT_LINK || '').trim();
    const playUrl = String(cfg.PLAY_STORE_URL || '').trim();
    const restorePayBtn = () => {
      if (payBtn) payBtn.disabled = false;
      updateProPlanSelection(selectedProPlan);
    };

    notice.classList.add('hidden');
    if (!acct) return;

    // 1. Native Android / Google Play Billing bridge (when wrapped for Play Store)
    if (window.ShelfGuardNativeBilling && typeof window.ShelfGuardNativeBilling.purchasePro === 'function') {
      try {
        if (payBtn) {
          payBtn.disabled = true;
          payBtn.textContent = '⏳ Opening Google Play Billing...';
        }
        const nativeRes = await window.ShelfGuardNativeBilling.purchasePro({
          accountId: acct.id,
          plan: selectedProPlan,
        });
        if (nativeRes && nativeRes.ok) {
          activateProLocally(nativeRes.plan || selectedProPlan);
        } else if (nativeRes && nativeRes.message) {
          notice.textContent = nativeRes.message;
          notice.classList.remove('hidden');
        }
      } catch (err) {
        notice.textContent = err?.message || 'Google Play Billing cancelled or failed.';
        notice.classList.remove('hidden');
      } finally {
        restorePayBtn();
      }
      return;
    }

    // 2. Automatic Razorpay Checkout + Server HMAC Verification (Web / PWA)
    if (serverHealth.online && serverHealth.razorpayConfigured) {
      try {
        if (payBtn) {
          payBtn.disabled = true;
          payBtn.textContent = '⏳ Starting secure checkout...';
        }
        const orderRes = await fetch(`${apiBase()}/api/payments/create-order`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountId: acct.id, plan: selectedProPlan }),
        });
        const orderData = await orderRes.json().catch(() => ({}));
        if (!orderRes.ok || !orderData.orderId || !orderData.keyId) {
          throw new Error(orderData.error || 'Unable to start Razorpay order');
        }

        await loadRazorpayCheckoutScript();
        if (!window.Razorpay) {
          throw new Error('Razorpay Checkout unavailable');
        }

        const rzp = new window.Razorpay({
          key: orderData.keyId,
          amount: orderData.amount,
          currency: orderData.currency || 'INR',
          name: 'ExpiryClock Pro',
          description: selectedProPlan === 'yearly' ? 'Yearly Ad-Free + WhatsApp Alerts' : 'Monthly Ad-Free + WhatsApp Alerts',
          order_id: orderData.orderId,
          prefill: {
            name: acct.accountName || '',
            contact: acct.whatsappNumber || '',
          },
          notes: {
            account_id: acct.id,
            plan: selectedProPlan,
          },
          theme: { color: '#1a73e8' },
          modal: {
            ondismiss() {
              restorePayBtn();
              notice.textContent = 'Payment cancelled. No amount was charged.';
              notice.classList.remove('hidden');
            },
          },
          handler: async (paymentResponse) => {
            try {
              if (payBtn) {
                payBtn.disabled = true;
                payBtn.textContent = '⏳ Verifying payment...';
              }
              const verifyRes = await fetch(`${apiBase()}/api/payments/verify`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  accountId: acct.id,
                  plan: selectedProPlan,
                  razorpay_order_id: paymentResponse.razorpay_order_id,
                  razorpay_payment_id: paymentResponse.razorpay_payment_id,
                  razorpay_signature: paymentResponse.razorpay_signature,
                }),
              });
              const verifyData = await verifyRes.json().catch(() => ({}));
              if (!verifyRes.ok || !verifyData.ok) {
                throw new Error(verifyData.error || 'Payment verification failed');
              }
              restorePayBtn();
              activateProLocally(verifyData.plan || selectedProPlan);
            } catch (verifyErr) {
              restorePayBtn();
              notice.textContent = `${verifyErr?.message || 'Verification pending'}. If amount was deducted, Razorpay webhook will activate Pro automatically within a minute.`;
              notice.classList.remove('hidden');
            }
          },
        });

        rzp.on('payment.failed', (failEvent) => {
          restorePayBtn();
          const reason = failEvent?.error?.description || 'Payment failed. Please try again.';
          notice.textContent = reason;
          notice.classList.remove('hidden');
        });
        rzp.open();
      } catch (err) {
        restorePayBtn();
        notice.textContent = err?.message || 'Unable to launch payment checkout.';
        notice.classList.remove('hidden');
      }
      return;
    }

    // 3. Payment Link with account note (auto-activates via Razorpay Webhook)
    if (payUrl) {
      let targetUrl = payUrl;
      try {
        const u = new URL(payUrl);
        u.searchParams.set('notes[account_id]', acct.id);
        u.searchParams.set('notes[plan]', selectedProPlan);
        targetUrl = u.toString();
      } catch {
        // use raw link if not a full URL
      }
      window.open(targetUrl, '_blank', 'noopener');
      notice.textContent =
        'Payment page opened! Once payment succeeds, Razorpay Webhook activates Pro automatically on your account (refresh after paying).';
      notice.classList.remove('hidden');
      return;
    }

    // 4. Play Store App fallback
    if (playUrl && /Android/i.test(navigator.userAgent || '')) {
      window.open(playUrl, '_blank', 'noopener');
      notice.textContent = 'Opening Google Play Store for automatic Pro subscription.';
      notice.classList.remove('hidden');
      return;
    }

    notice.textContent =
      'Automatic checkout needs BACKEND_URL in config.js plus RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET & RAZORPAY_WEBHOOK_SECRET on the server (or Google Play Billing on Android).';
    notice.classList.remove('hidden');
  }

  async function sendTestWhatsappFromModal() {
    const acct = getActiveAccount();
    if (!acct) return;
    const noteEl = $('waTestNote');
    const phone = normalizeWhatsapp(acct.whatsappNumber);
    if (!phone) {
      showToast('Add a valid WhatsApp number in Account Settings first.');
      return;
    }
    if (!serverHealth.online || !serverHealth.whatsappCloudConfigured) {
      noteEl.textContent =
        'WhatsApp Auto-Sender server is not connected yet. Deploy server.js (e.g. on Render using render.yaml) with WHATSAPP_TOKEN & WHATSAPP_PHONE_NUMBER_ID, and set BACKEND_URL in config.js.';
      noteEl.classList.remove('hidden');
      return;
    }

    try {
      const pinHash = acct.pinHash || (acct.pin ? await sha256HexLocal(acct.pin) : '');
      const res = await fetch(`${apiBase()}/api/whatsapp/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: phone,
          accountName: acct.accountName,
          accountId: acct.id,
          pinHash,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        noteEl.textContent = `✅ Test WhatsApp sent to +${phone}!`;
        noteEl.classList.remove('hidden');
        showToast('Test WhatsApp sent!');
      } else {
        noteEl.textContent = `WhatsApp API error: ${data.reason || data.error || 'Check Meta token & test number'}`;
        noteEl.classList.remove('hidden');
      }
    } catch (err) {
      noteEl.textContent = `Could not reach backend server: ${err.message}`;
      noteEl.classList.remove('hidden');
    }
  }

  // ---------- Toast ----------
  function showToast(msg, undoFn = null) {
    clearTimeout(toastTimer);
    $('toastMessage').textContent = msg;
    const undoBtn = $('toastUndo');
    lastUndoAction = undoFn;
    undoBtn.classList.toggle('hidden', !undoFn);
    $('toast').classList.remove('hidden');
    toastTimer = setTimeout(() => {
      $('toast').classList.add('hidden');
      lastUndoAction = null;
    }, 4500);
  }

  // ---------- Navigation Drawer, Bulk Import, Rate & Share App ----------
  function openDrawer() {
    const acct = getActiveAccount();
    if (acct) {
      $('drawerAvatar').textContent = acct.type === 'shop' ? '🏪' : '🏠';
      $('drawerAccountName').textContent = acct.accountName;
      $('drawerAccountMeta').textContent = `${acct.type === 'shop' ? 'Shop' : 'Home'} • ${formatDisplayWhatsapp(acct.whatsappNumber)}`;
    }
    $('drawerBackdrop').classList.remove('hidden');
    $('appDrawer').classList.remove('hidden');
  }

  function closeDrawer() {
    $('drawerBackdrop').classList.add('hidden');
    $('appDrawer').classList.add('hidden');
  }

  function setSelectedStars(stars) {
    selectedAppRating = Math.max(1, Math.min(5, Number(stars || 5)));
    document.querySelectorAll('#ratingStarsGroup .star-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.star) <= selectedAppRating);
    });
  }

  function openRateAppModal() {
    setSelectedStars(5);
    $('rateFeedbackInput').value = '';
    const playUrl = String(window.SHELFGUARD_CONFIG?.PLAY_STORE_URL || '').trim();
    const playBtn = $('btnRatePlayStore');
    if (playBtn) {
      if (playUrl) {
        playBtn.href = playUrl;
        playBtn.classList.remove('hidden');
      } else {
        playBtn.classList.add('hidden');
      }
    }
    openModal('rateAppModal');
  }

  async function shareAppWithFriends() {
    const appUrl = new URL('./', window.location.href).toString();
    const shareText = `Try ExpiryClock — Smart Expiry Reminder & Barcode Scanner for Home & Shop! Track expiry dates, get WhatsApp & browser reminders, and export Excel reports:\n${appUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'ExpiryClock — Smart Expiry Reminder',
          text: 'Never let groceries, medicines, or store stock expire silently.',
          url: appUrl,
        });
        showToast('Thanks for sharing ExpiryClock!');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(appUrl);
      showToast('App link copied! Opening WhatsApp to share...');
    } catch {
      // ignore clipboard block
    }
    window.open(buildWhatsAppUrl(shareText), '_blank', 'noopener');
  }

  function downloadImportTemplateCsv() {
    const sample = [
      'Item Name,Category,Expiry Date,Qty,Unit,Unit Price,Batch,Rack,Barcode,Notes',
      'Fresh Milk 1L,Dairy,2026-12-20,2,L,54,D-101,Fridge Top,8901262010023,Daily stock',
      'Basmati Rice,Groceries,2027-06-15,5,kg,110,G-12,Rack 2,,5kg sack',
    ].join('\n');
    downloadFile('expiryclock-import-template.csv', '\uFEFF' + sample, 'text/csv;charset=utf-8');
  }

  function parseCsvRows(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"' && clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r') {
        // ignore CR
      } else if (ch === '\n') {
        row.push(cell.trim());
        if (row.some((v) => v !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    row.push(cell.trim());
    if (row.some((v) => v !== '')) rows.push(row);
    return rows;
  }

  async function unzipXlsxFilesForImport(arrayBuffer) {
    const u8 = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    const dec = new TextDecoder('utf-8');

    let eocdOffset = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) throw new Error('Invalid .xlsx file');

    const totalEntries = dv.getUint16(eocdOffset + 10, true);
    let ptr = dv.getUint32(eocdOffset + 16, true);
    const files = new Map();

    for (let i = 0; i < totalEntries; i++) {
      if (dv.getUint32(ptr, true) !== 0x02014b50) break;
      const method = dv.getUint16(ptr + 10, true);
      const compSize = dv.getUint32(ptr + 20, true);
      const nameLen = dv.getUint16(ptr + 28, true);
      const extraLen = dv.getUint16(ptr + 30, true);
      const commentLen = dv.getUint16(ptr + 32, true);
      const localOffset = dv.getUint32(ptr + 42, true);
      const name = dec.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen));

      const lNameLen = dv.getUint16(localOffset + 26, true);
      const lExtraLen = dv.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const compressed = u8.subarray(dataStart, dataStart + compSize);

      let rawBytes;
      if (method === 0) {
        rawBytes = compressed;
      } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([compressed]).stream().pipeThrough(ds);
        rawBytes = new Uint8Array(await new Response(stream).arrayBuffer());
      } else {
        throw new Error(`Unsupported ZIP compression method ${method}`);
      }
      files.set(name, dec.decode(rawBytes));
      ptr += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  function colLettersToZeroIndex(ref) {
    const m = String(ref || '').match(/^([A-Z]+)/i);
    if (!m) return 0;
    const letters = m[1].toUpperCase();
    let n = 0;
    for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return Math.max(0, n - 1);
  }

  function extractXlsxTables(files) {
    const ssXml = files.get('xl/sharedStrings.xml');
    const shared = [];
    if (ssXml) {
      const ssDoc = new DOMParser().parseFromString(ssXml, 'application/xml');
      for (const si of Array.from(ssDoc.getElementsByTagName('si'))) {
        const parts = Array.from(si.getElementsByTagName('t')).map((t) => t.textContent || '');
        shared.push(parts.join(''));
      }
    }

    const wbDoc = new DOMParser().parseFromString(files.get('xl/workbook.xml') || '', 'application/xml');
    const relDoc = new DOMParser().parseFromString(files.get('xl/_rels/workbook.xml.rels') || '', 'application/xml');
    const relMap = new Map();
    for (const rel of Array.from(relDoc.getElementsByTagName('Relationship'))) {
      const target = String(rel.getAttribute('Target') || '').replace(/^\/+/, '');
      relMap.set(rel.getAttribute('Id'), target.startsWith('xl/') ? target : `xl/${target}`);
    }

    const sheetNodes = Array.from(wbDoc.getElementsByTagName('sheet'));
    const tables = [];
    for (const sh of sheetNodes) {
      const sheetName = String(sh.getAttribute('name') || '').trim();
      if (sheetName.toLowerCase() === 'overview' && sheetNodes.length > 1) continue;
      const rId = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const path = relMap.get(rId);
      if (!path || !files.has(path)) continue;

      const doc = new DOMParser().parseFromString(files.get(path), 'application/xml');
      const tableRows = [];
      for (const rEl of Array.from(doc.getElementsByTagName('row'))) {
        const arr = [];
        for (const cEl of Array.from(rEl.getElementsByTagName('c'))) {
          const idx = colLettersToZeroIndex(cEl.getAttribute('r'));
          const t = cEl.getAttribute('t') || '';
          let val = '';
          if (t === 's') {
            const vNode = cEl.getElementsByTagName('v')[0];
            val = vNode ? shared[Number(vNode.textContent)] ?? '' : '';
          } else if (t === 'inlineStr') {
            const tNode = cEl.getElementsByTagName('t')[0];
            val = tNode ? tNode.textContent || '' : '';
          } else {
            const vNode = cEl.getElementsByTagName('v')[0];
            val = vNode ? vNode.textContent || '' : '';
          }
          arr[idx] = String(val).trim();
        }
        if (arr.some((v) => v && v !== '')) tableRows.push(arr.map((v) => v || ''));
      }
      if (tableRows.length > 0) tables.push(tableRows);
    }
    return tables;
  }

  function normalizeImportedDate(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';

    const ymd = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/);
    if (ymd) {
      return makeIsoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
    }
    const ymdCompact = s.match(/^((?:19|20)\d{2})(\d{2})(\d{2})$/);
    if (ymdCompact) {
      return makeIsoDate(Number(ymdCompact[1]), Number(ymdCompact[2]), Number(ymdCompact[3]));
    }
    const dmy = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})$/);
    if (dmy) {
      const y = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
      return makeIsoDate(y, Number(dmy[2]), Number(dmy[1]));
    }
    const mmyyyy = s.match(/^(\d{1,2})[-\/](\d{4})$/);
    if (mmyyyy) {
      const yr = Number(mmyyyy[2]);
      const mo = Number(mmyyyy[1]);
      if (mo >= 1 && mo <= 12) {
        return makeIsoDate(yr, mo, new Date(yr, mo, 0).getDate());
      }
    }
    const MONTHS = {
      jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
      apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
      aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
      nov: 11, november: 11, dec: 12, december: 12,
    };
    const dMonY = s.match(/^(\d{1,2})[-\s]+([A-Za-z]{3,9})[-\s]+(\d{2,4})$/);
    if (dMonY) {
      const mo = MONTHS[dMonY[2].toLowerCase()];
      const y = dMonY[3].length === 2 ? 2000 + Number(dMonY[3]) : Number(dMonY[3]);
      if (mo) return makeIsoDate(y, mo, Number(dMonY[1]));
    }
    const monY = s.match(/^([A-Za-z]{3,9})[-\s]+(\d{4})$/);
    if (monY) {
      const mo = MONTHS[monY[1].toLowerCase()];
      const yr = Number(monY[2]);
      if (mo) return makeIsoDate(yr, mo, new Date(yr, mo, 0).getDate());
    }
    if (/^\d+(\.\d+)?$/.test(s)) {
      const num = Number(s);
      if (num >= 30000 && num <= 90000) {
        const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(num) * 86400000);
        return formatDateInput(dt);
      }
    }
    return '';
  }

  function normalizeImportedCategory(raw) {
    const v = String(raw || '').trim().toLowerCase();
    if (!v) return 'Groceries';
    if (v.includes('dairy') || v.includes('milk')) return 'Dairy';
    if (v.includes('med')) return 'Medicines';
    if (v.includes('bak') || v.includes('snack') || v.includes('bread')) return 'Bakery';
    if (v.includes('fruit') || v.includes('veg')) return 'Fruits & Veg';
    if (v.includes('cosmet') || v.includes('care')) return 'Cosmetics';
    if (v.includes('bever') || v.includes('drink')) return 'Beverages';
    if (v.includes('other')) return 'Other';
    return 'Groceries';
  }

  function normalizeImportedUnit(raw) {
    const u = String(raw || '').trim().toLowerCase();
    if (!u) return 'pcs';
    if (u === 'kg' || u.includes('kilo')) return 'kg';
    if (u === 'g' || u === 'gm' || u.includes('gram')) return 'g';
    if (u === 'l' || u === 'ltr' || u.includes('lit')) return 'L';
    if (u === 'ml') return 'ml';
    if (u.startsWith('pkt') || u.includes('pack')) return 'pkt';
    if (u.includes('box')) return 'box';
    return 'pcs';
  }

  function parseImportedTableRows(rows, defaultRemindDays) {
    if (!rows || rows.length === 0) return { items: [], skipped: 0 };

    let headerIdx = -1;
    let colMap = {};
    for (let i = 0; i < Math.min(5, rows.length); i++) {
      const normalized = rows[i].map((c) => String(c || '').toLowerCase().trim());
      const nameIdx = normalized.findIndex((c) => c === 'name' || c === 'item name' || c === 'product' || c === 'product name');
      const expIdx = normalized.findIndex((c) => c.includes('expiry') || c === 'exp date' || c === 'exp');
      if (nameIdx !== -1 && expIdx !== -1) {
        headerIdx = i;
        colMap = {
          name: nameIdx,
          expiry: expIdx,
          category: normalized.findIndex((c) => c === 'category' || c === 'cat'),
          qty: normalized.findIndex((c) => c === 'qty' || c === 'quantity' || c === 'units'),
          unit: normalized.findIndex((c) => c === 'unit' || c === 'uom'),
          price: normalized.findIndex((c) => c.includes('unit price') || c === 'price' || c.includes('mrp')),
          batch: normalized.findIndex((c) => c.includes('batch')),
          rack: normalized.findIndex((c) => c.includes('rack') || c.includes('shelf')),
          code: normalized.findIndex((c) => c.includes('barcode') || c === 'code' || c === 'qr'),
          notes: normalized.findIndex((c) => c.includes('note')),
        };
        break;
      }
    }

    if (headerIdx === -1) return { items: [], skipped: rows.length };

    const items = [];
    let skipped = 0;
    const now = Date.now();
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const name = String(row[colMap.name] || '').trim();
      const upperName = name.toUpperCase();
      if (!name || upperName.includes('TOTAL')) {
        continue;
      }
      const expiryDate = normalizeImportedDate(row[colMap.expiry]);
      const qtyStr = colMap.qty !== -1 ? String(row[colMap.qty] ?? '').trim() : '';
      const qtyRaw = qtyStr !== '' ? Number(qtyStr) : NaN;
      const priceStr = colMap.price !== -1 ? String(row[colMap.price] ?? '').trim() : '';
      const priceRaw = priceStr !== '' ? Number(priceStr) : NaN;
      if (!expiryDate || !Number.isFinite(qtyRaw) || qtyRaw <= 0 || !Number.isFinite(priceRaw) || priceRaw <= 0) {
        skipped++;
        continue;
      }
      items.push({
        id: crypto.randomUUID ? crypto.randomUUID() : `imp_${now}_${r}`,
        createdAt: now - r,
        code: colMap.code !== -1 ? String(row[colMap.code] || '').trim() : '',
        name,
        category: normalizeImportedCategory(colMap.category !== -1 ? row[colMap.category] : ''),
        expiryDate,
        qty: Math.round(qtyRaw * 100) / 100,
        unit: normalizeImportedUnit(colMap.unit !== -1 ? row[colMap.unit] : ''),
        price: Math.round(priceRaw * 100) / 100,
        remindDays: Number(defaultRemindDays || 3),
        batch: colMap.batch !== -1 ? String(row[colMap.batch] || '').trim() : '',
        rack: colMap.rack !== -1 ? String(row[colMap.rack] || '').trim() : '',
        notes: colMap.notes !== -1 ? String(row[colMap.notes] || '').trim() : '',
      });
    }
    return { items, skipped };
  }

  function openImportModal() {
    pendingImportedItems = [];
    $('importItemsFile').value = '';
    $('importPreviewBox').classList.add('hidden');
    $('importPreviewList').innerHTML = '';
    $('importItemsError').classList.add('hidden');
    $('btnConfirmImportItems').disabled = true;
    $('btnConfirmImportItems').textContent = '📥 Import Items';
    openModal('importItemsModal');
  }

  async function handleImportFileSelect(file) {
    const errEl = $('importItemsError');
    const box = $('importPreviewBox');
    const listEl = $('importPreviewList');
    const confirmBtn = $('btnConfirmImportItems');
    errEl.classList.add('hidden');
    box.classList.add('hidden');
    listEl.innerHTML = '';
    pendingImportedItems = [];
    confirmBtn.disabled = true;
    if (!file) return;

    const acct = getActiveAccount();
    const defaultRemind = Number(acct?.defaultReminderDays || (isShopAccount() ? 15 : 3));

    try {
      const lowerName = String(file.name || '').toLowerCase();
      let allItems = [];
      let totalSkipped = 0;

      if (lowerName.endsWith('.xlsx')) {
        const files = await unzipXlsxFilesForImport(await file.arrayBuffer());
        const tables = extractXlsxTables(files);
        for (const rows of tables) {
          const parsed = parseImportedTableRows(rows, defaultRemind);
          allItems = allItems.concat(parsed.items);
          totalSkipped += parsed.skipped;
        }
      } else {
        const text = await file.text();
        const rows = parseCsvRows(text);
        const parsed = parseImportedTableRows(rows, defaultRemind);
        allItems = parsed.items;
        totalSkipped = parsed.skipped;
      }

      if (allItems.length === 0) {
        errEl.textContent =
          'No valid rows found. Make sure your file has "Item Name" and "Expiry Date" (YYYY-MM-DD or DD-MM-YYYY) headers — download our Sample CSV Template to check format.';
        errEl.classList.remove('hidden');
        return;
      }

      pendingImportedItems = allItems;
      $('importPreviewSummary').textContent = `${allItems.length} valid item(s) ready to import${
        totalSkipped > 0 ? ` (${totalSkipped} skipped without expiry date, quantity, or price)` : ''
      }`;
      allItems.slice(0, 6).forEach((it) => {
        const row = document.createElement('div');
        row.className = 'import-preview-row';
        row.innerHTML = `<span><strong>${escapeHtml(it.name)}</strong> (${escapeHtml(it.category)})</span><span>Exp: ${escapeHtml(it.expiryDate)} • Qty ${it.qty}</span>`;
        listEl.appendChild(row);
      });
      if (allItems.length > 6) {
        const more = document.createElement('small');
        more.className = 'muted-note';
        more.style.margin = '4px 0 0';
        more.textContent = `...and ${allItems.length - 6} more item(s).`;
        listEl.appendChild(more);
      }

      box.classList.remove('hidden');
      confirmBtn.disabled = false;
      confirmBtn.textContent = `📥 Import ${allItems.length} Item(s)`;
    } catch (err) {
      errEl.textContent = `Could not read file: ${err?.message || err}`;
      errEl.classList.remove('hidden');
    }
  }

  // ---------- Export / Import ----------
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('READ_ERR'));
      reader.readAsDataURL(blob);
    });
  }

  async function downloadFile(filename, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type });

    if (window.ShelfGuardAndroid?.saveBase64File) {
      try {
        const b64 = await blobToBase64(blob);
        if (window.ShelfGuardAndroid.saveBase64File(filename, type, b64)) {
          return 'native';
        }
      } catch {
        // Fall through to web download
      }
    }

    const isCapacitorNative = Boolean(window.Capacitor?.isNativePlatform?.());
    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

    if (isMobile && navigator.share && navigator.canShare) {
      try {
        const shareFile = new File([blob], filename, { type });
        if (navigator.canShare({ files: [shareFile] })) {
          await navigator.share({ title: filename, files: [shareFile] });
          return 'shared';
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return 'cancelled';
      }
    }

    if (isCapacitorNative) {
      return 'needs_fallback';
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return 'downloaded';
  }

  function exportCsv() {
    const acct = getActiveAccount();
    const header = ['Account', 'Name', 'Category', 'ExpiryDate', 'Status', 'Qty', 'UnitPriceINR', 'Code', 'Batch', 'Rack'];
    const lines = [header.join(',')];
    for (const item of acct.items) {
      const st = getItemStatus(item);
      const row = [
        acct.accountName,
        item.name,
        item.category,
        item.expiryDate,
        st.label,
        item.qty || 1,
        item.price || 0,
        item.code || '',
        item.batch || '',
        item.rack || '',
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
      lines.push(row.join(','));
    }
    downloadFile(
      `expiryclock-${acct.type}-${formatDateInput(todayLocal())}.csv`,
      '\uFEFF' + lines.join('\n'),
      'text/csv;charset=utf-8'
    );
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function requestPushPermission() {
    if (!('Notification' in window)) {
      showToast('This browser does not support desktop/mobile push notifications.');
      return;
    }
    const perm = await Notification.requestPermission();
    render();
    if (perm === 'granted') {
      showToast('Auto-notifications enabled! Alerts will fire automatically.');
      const acct = getActiveAccount();
      if (acct) {
        acct.lastAlertSignature = '';
        runAutoExpiryEngine();
      }
      if (!$('alertsModal').classList.contains('hidden')) {
        openAlertsCenter();
      }
    } else {
      showToast('Notification permission denied in browser.');
    }
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    $('tabSignup').addEventListener('click', () => showAuthTab('signup'));
    $('tabLogin').addEventListener('click', () => showAuthTab('login'));
    $('signupTypeHome').addEventListener('click', () => setSignupType('home'));
    $('signupTypeShop').addEventListener('click', () => setSignupType('shop'));
    $('loginTypeHome').addEventListener('click', () => {
      selectedLoginUserId = null;
      setLoginType('home');
    });
    $('loginTypeShop').addEventListener('click', () => {
      selectedLoginUserId = null;
      setLoginType('shop');
    });

    $('btnChangeSignupPhone').addEventListener('click', () => {
      resetSignupOtpUi();
      $('signupError').classList.add('hidden');
      $('signupWhatsapp').focus();
    });

    $('btnResendSignupOtp').addEventListener('click', async () => {
      const errEl = $('signupError');
      const phoneCheck = validateWhatsappInput($('signupWhatsapp').value, currentLang === 'hi');
      if (!phoneCheck.ok || !phoneCheck.digits) {
        errEl.textContent = phoneCheck.reason || 'Enter a valid WhatsApp number.';
        errEl.classList.remove('hidden');
        return;
      }
      const otpRes = await postOtpEndpoint(
        '/api/otp/send',
        { whatsappNumber: phoneCheck.digits, purpose: 'signup', accountType: signupType },
        { buttonEl: $('btnResendSignupOtp'), loadingText: 'Sending...' }
      );
      if (!otpRes.ok) {
        errEl.textContent = otpRes.message || 'Could not resend OTP.';
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      signupOtpState = { phone: phoneCheck.digits, type: signupType, challengeToken: otpRes.challengeToken };
      $('signupOtpInput').value = '';
      $('signupOtpInput').focus();
      showToast(`New WhatsApp OTP sent to +${phoneCheck.digits}`);
    });

    $('signupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('signupError');
      const name = $('signupName').value.trim();
      const phoneCheck = validateWhatsappInput($('signupWhatsapp').value, currentLang === 'hi');
      const phone = phoneCheck.digits;
      const pin = $('signupPin').value.trim();
      const remindDays = Math.max(1, Number($('signupRemindDays').value || (signupType === 'shop' ? 15 : 3)));
      const alertTime = $('signupAlertTime').value || '09:00';
      const pushEnabled = $('signupPushCheck').checked;

      if (!name) {
        errEl.textContent = 'Please enter your name or shop name.';
        errEl.classList.remove('hidden');
        return;
      }
      if (!phoneCheck.ok || !phone) {
        errEl.textContent = phoneCheck.reason || 'Please enter a valid 10-digit WhatsApp mobile number.';
        errEl.classList.remove('hidden');
        $('signupWhatsapp').focus();
        return;
      }
      if (pin.length < 4) {
        errEl.textContent = 'PIN must be at least 4 characters.';
        errEl.classList.remove('hidden');
        return;
      }
      const duplicate = store.users.find((u) => normalizeWhatsappLookup(u.whatsappNumber) === phone && u.type === signupType);
      if (duplicate) {
        errEl.textContent = `A ${signupType === 'shop' ? 'Shop' : 'Home'} account already exists for +${phone}. You can only have 1 Home and 1 Shop account per number.`;
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');

      if (apiBase()) {
        if (!signupOtpState || signupOtpState.phone !== phone || signupOtpState.type !== signupType) {
          const sendRes = await postOtpEndpoint(
            '/api/otp/send',
            { whatsappNumber: phone, purpose: 'signup', accountType: signupType },
            { buttonEl: $('btnSignupSubmit'), loadingText: '⏳ Sending WhatsApp OTP...' }
          );
          if (!sendRes.ok) {
            errEl.textContent = sendRes.message || 'Failed to send WhatsApp OTP. Please try again.';
            errEl.classList.remove('hidden');
            return;
          }
          signupOtpState = { phone, type: signupType, challengeToken: sendRes.challengeToken };
          $('signupOtpTargetLabel').textContent = `Enter the 6-digit OTP sent to WhatsApp +${phone}:`;
          $('signupOtpBox').classList.remove('hidden');
          $('signupWhatsapp').readOnly = true;
          $('btnSignupSubmit').textContent = '✅ Verify OTP & Create Account';
          $('signupOtpInput').focus();
          showToast(`📲 6-digit OTP sent to WhatsApp +${phone}`);
          return;
        }

        const enteredOtp = $('signupOtpInput').value.replace(/\D/g, '');
        if (enteredOtp.length !== 6) {
          errEl.textContent = 'Please enter the 6-digit WhatsApp OTP.';
          errEl.classList.remove('hidden');
          $('signupOtpInput').focus();
          return;
        }
        const verifyRes = await postOtpEndpoint(
          '/api/otp/verify',
          {
            challengeToken: signupOtpState.challengeToken,
            otp: enteredOtp,
            whatsappNumber: phone,
            purpose: 'signup',
          },
          { buttonEl: $('btnSignupSubmit'), loadingText: '⏳ Verifying OTP...' }
        );
        if (!verifyRes.ok) {
          errEl.textContent = verifyRes.message || 'Invalid or expired OTP. Please check or resend.';
          errEl.classList.remove('hidden');
          $('signupOtpInput').focus();
          return;
        }
      }

      const pinHash = await sha256HexLocal(pin);
      if (cloudEnabled()) {
        const cloudRes = await window.ShelfGuardCloud.signup({
          type: signupType,
          accountName: name,
          whatsappNumber: phone,
          pin,
          defaultReminderDays: remindDays,
          alertTime,
          notificationsEnabled: pushEnabled,
        });
        if (!cloudRes.ok) {
          errEl.textContent =
            cloudRes.error === 'DUPLICATE_ACCOUNT'
              ? `A ${signupType === 'shop' ? 'Shop' : 'Home'} account already exists for +${phone}. Please log in instead.`
              : cloudRes.error === 'INVALID_PHONE'
                ? 'Please enter a valid 10-digit mobile number (or +CountryCode) with no dummy digits.'
                : `Cloud signup error: ${cloudRes.error}`;
          errEl.classList.remove('hidden');
          return;
        }
        const cloudUser = normalizeUser({ ...cloudRes.user, pinHash });
        store.users = store.users.filter(
          (u) => !(normalizeWhatsappLookup(u.whatsappNumber) === phone && u.type === signupType)
        );
        store.users.push(cloudUser);
        returnUserIdBeforeSwitch = null;
        store.activeUserId = cloudUser.id;
        activeFilter = 'all';
        saveStore(false);
        $('signupForm').reset();
        resetSignupOtpUi();
        setSignupType('home');
        render();
        showToast(`Welcome, ${cloudUser.accountName}! WhatsApp verified & cloud sync active.`);
        return;
      }

      const newUser = normalizeUser({
        id: crypto.randomUUID ? `usr_${crypto.randomUUID()}` : `usr_${Date.now()}`,
        type: signupType,
        accountName: name,
        whatsappNumber: phone,
        pinHash,
        defaultReminderDays: remindDays,
        alertTime,
        notificationsEnabled: pushEnabled,
      });

      if (pushEnabled && 'Notification' in window && Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // ignore
        }
      }

      store.users.push(newUser);
      returnUserIdBeforeSwitch = null;
      store.activeUserId = newUser.id;
      activeFilter = 'all';
      saveStore();
      $('signupForm').reset();
      resetSignupOtpUi();
      setSignupType('home');
      render();
      showToast(`Welcome, ${newUser.accountName}! Auto-alerts set for ${alertTime}.`);
    });

    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('loginError');
      const phone = normalizeWhatsappLookup($('loginWhatsapp').value);
      const pin = $('loginPin').value.trim();

      if (!phone) {
        errEl.textContent = 'Please enter a valid registered 10-digit (or +Code) WhatsApp number.';
        errEl.classList.remove('hidden');
        $('loginWhatsapp').focus();
        return;
      }

      const pinHash = await sha256HexLocal(pin);
      if (cloudEnabled()) {
        const cloudLogin = await window.ShelfGuardCloud.login({
          type: loginType,
          whatsappNumber: phone,
          pin,
        });
        if (cloudLogin.ok && cloudLogin.user) {
          errEl.classList.add('hidden');
          const syncedUser = normalizeUser({ ...cloudLogin.user, pinHash });
          const idx = store.users.findIndex((u) => u.id === syncedUser.id);
          if (idx !== -1) store.users[idx] = syncedUser;
          else store.users.push(syncedUser);
          selectedLoginUserId = null;
          returnUserIdBeforeSwitch = null;
          store.activeUserId = syncedUser.id;
          activeFilter = 'all';
          saveStore(false);
          $('loginForm').reset();
          render();
          runAutoExpiryEngine();
          showToast(`Welcome back, ${syncedUser.accountName}!`);
          return;
        }
      }

      const pinMatches = (u) => (u.pinHash ? u.pinHash === pinHash : u.pin === pin);
      let match = selectedLoginUserId
        ? store.users.find(
            (u) => u.id === selectedLoginUserId && normalizeWhatsappLookup(u.whatsappNumber) === phone && pinMatches(u)
          )
        : null;
      if (!match) {
        match = store.users.find(
          (u) => normalizeWhatsappLookup(u.whatsappNumber) === phone && u.type === loginType && pinMatches(u)
        );
      }

      if (!match) {
        errEl.textContent = `Invalid WhatsApp number, PIN, or account type (${loginType === 'shop' ? 'Shop' : 'Home'}).`;
        errEl.classList.remove('hidden');
        return;
      }
      if (!match.pinHash) match.pinHash = pinHash;
      delete match.pin;
      errEl.classList.add('hidden');
      selectedLoginUserId = null;
      returnUserIdBeforeSwitch = null;
      store.activeUserId = match.id;
      activeFilter = 'all';
      saveStore();
      $('loginForm').reset();
      render();
      runAutoExpiryEngine();
      showToast(`Welcome back, ${match.accountName}!`);
    });

    document.querySelectorAll('[data-toggle-pin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = $(btn.dataset.togglePin);
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.classList.toggle('is-shown', show);
      });
    });

    $('btnForgotLoginPin').addEventListener('click', () => {
      $('loginForgotPanel').classList.toggle('hidden');
      $('loginError').classList.add('hidden');
      if (!$('loginForgotPanel').classList.contains('hidden')) {
        $('resetAccountName').focus();
      }
    });

    $('btnCancelLoginReset').addEventListener('click', () => {
      $('loginForgotPanel').classList.add('hidden');
      $('loginError').classList.add('hidden');
      resetForgotOtpUi();
    });

    $('btnResendForgotOtp').addEventListener('click', async () => {
      const errEl = $('loginError');
      const phone = normalizeWhatsappLookup($('loginWhatsapp').value);
      if (!phone) {
        errEl.textContent = 'Enter your registered WhatsApp number first.';
        errEl.classList.remove('hidden');
        return;
      }
      const otpRes = await postOtpEndpoint(
        '/api/otp/send',
        { whatsappNumber: phone, purpose: 'forgot_pin', accountType: loginType },
        { buttonEl: $('btnResendForgotOtp'), loadingText: 'Sending...' }
      );
      if (!otpRes.ok) {
        errEl.textContent = otpRes.message || 'Could not resend OTP.';
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      forgotPinOtpState = { phone, type: loginType, challengeToken: otpRes.challengeToken };
      $('resetOtpInput').value = '';
      $('resetOtpInput').focus();
      showToast(`New WhatsApp OTP sent to +${phone}`);
    });

    $('btnApplyLoginReset').addEventListener('click', async () => {
      const errEl = $('loginError');
      const phone = normalizeWhatsappLookup($('loginWhatsapp').value);
      const acctName = $('resetAccountName').value.trim();
      const acctNameLower = acctName.toLowerCase();
      const newPin = $('resetNewPin').value.trim();

      if (!phone) {
        errEl.textContent = 'Enter your registered WhatsApp number first.';
        errEl.classList.remove('hidden');
        return;
      }
      if (!acctName) {
        errEl.textContent = 'Enter your registered account / shop name.';
        errEl.classList.remove('hidden');
        return;
      }
      if (newPin.length < 4) {
        errEl.textContent = 'New PIN must be at least 4 characters.';
        errEl.classList.remove('hidden');
        return;
      }

      if (apiBase()) {
        if (!forgotPinOtpState || forgotPinOtpState.phone !== phone || forgotPinOtpState.type !== loginType) {
          const sendRes = await postOtpEndpoint(
            '/api/otp/send',
            { whatsappNumber: phone, purpose: 'forgot_pin', accountType: loginType },
            { buttonEl: $('btnApplyLoginReset'), loadingText: '⏳ Sending OTP...' }
          );
          if (!sendRes.ok) {
            errEl.textContent = sendRes.message || 'Failed to send WhatsApp OTP.';
            errEl.classList.remove('hidden');
            return;
          }
          errEl.classList.add('hidden');
          forgotPinOtpState = { phone, type: loginType, challengeToken: sendRes.challengeToken };
          $('resetOtpTargetLabel').textContent = `6-Digit WhatsApp OTP sent to +${phone} *`;
          $('loginForgotOtpWrap').classList.remove('hidden');
          $('btnResendForgotOtp').classList.remove('hidden');
          $('btnApplyLoginReset').textContent = '✅ Verify OTP & Reset PIN';
          $('resetOtpInput').focus();
          showToast(`📲 WhatsApp OTP sent to +${phone}`);
          return;
        }

        const enteredOtp = $('resetOtpInput').value.replace(/\D/g, '');
        if (enteredOtp.length !== 6) {
          errEl.textContent = 'Enter the 6-digit WhatsApp OTP to reset your PIN.';
          errEl.classList.remove('hidden');
          $('resetOtpInput').focus();
          return;
        }
        const verifyRes = await postOtpEndpoint(
          '/api/otp/verify',
          {
            challengeToken: forgotPinOtpState.challengeToken,
            otp: enteredOtp,
            whatsappNumber: phone,
            purpose: 'forgot_pin',
          },
          { buttonEl: $('btnApplyLoginReset'), loadingText: '⏳ Verifying...' }
        );
        if (!verifyRes.ok) {
          errEl.textContent = verifyRes.message || 'Invalid or expired OTP. Please check or resend.';
          errEl.classList.remove('hidden');
          $('resetOtpInput').focus();
          return;
        }
      }

      if (cloudEnabled()) {
        const cloudReset = await window.ShelfGuardCloud.resetPin({
          type: loginType,
          whatsappNumber: phone,
          accountName: acctName,
          newPin,
        });
        if (!cloudReset.ok) {
          errEl.textContent = 'Account name, type, and WhatsApp number do not match.';
          errEl.classList.remove('hidden');
          return;
        }
      }

      const target = store.users.find(
        (u) =>
          normalizeWhatsappLookup(u.whatsappNumber) === phone &&
          u.type === loginType &&
          u.accountName.trim().toLowerCase() === acctNameLower
      );
      if (!cloudEnabled() && !target) {
        errEl.textContent = 'Account name, type, and WhatsApp number do not match.';
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      if (target) {
        target.pinHash = await sha256HexLocal(newPin);
        delete target.pin;
      }
      saveStore(false);
      $('loginForgotPanel').classList.add('hidden');
      $('resetAccountName').value = '';
      $('resetNewPin').value = '';
      resetForgotOtpUi();
      $('loginPin').value = '';
      $('loginPin').focus();
      showToast(`PIN updated! You can log in now.`);
    });

    function logoutActiveUser() {
      returnUserIdBeforeSwitch = null;
      store.activeUserId = null;
      saveStore();
      showAuthTab('login');
      render();
      showToast('Logged out.');
    }

    function restorePreviousAccountFromSwitch(fromPopstate = false) {
      const prevUser = returnUserIdBeforeSwitch
        ? store.users.find((u) => u.id === returnUserIdBeforeSwitch)
        : null;
      returnUserIdBeforeSwitch = null;
      if (!prevUser) return;
      store.activeUserId = prevUser.id;
      if (!fromPopstate && window.history.state?.sgSwitchAuth) {
        try {
          window.history.replaceState(null, '');
        } catch {
          // ignore
        }
      }
      render();
    }

    function openSwitchAuthScreen(tab) {
      closeModal('accountModal');
      returnUserIdBeforeSwitch = store.activeUserId;
      store.activeUserId = null;
      try {
        window.history.pushState({ sgSwitchAuth: true }, '');
      } catch {
        // ignore
      }
      showAuthTab(tab);
      render();
    }

    $('btnBackToAppFromAuth').addEventListener('click', () => restorePreviousAccountFromSwitch(false));
    window.addEventListener('popstate', () => {
      if (!getActiveAccount() && returnUserIdBeforeSwitch) {
        restorePreviousAccountFromSwitch(true);
      }
    });

    $('btnModalLoginAccount').addEventListener('click', () => openSwitchAuthScreen('login'));

    $('btnModalAddAccount').addEventListener('click', () => openSwitchAuthScreen('signup'));

    $('btnHelp').addEventListener('click', () => openModal('helpModal'));
    $('btnBell').addEventListener('click', openAlertsCenter);
    $('btnOpenAlertCenter').addEventListener('click', openAlertsCenter);
    $('btnEnableBrowserPush').addEventListener('click', requestPushPermission);
    $('btnModalAllowPush').addEventListener('click', requestPushPermission);
    $('btnBannerWhatsapp').addEventListener('click', shareAllUrgentWhatsApp);

    $('btnOpenScanner').addEventListener('click', () => openModal('scannerModal'));
    $('btnEmptyScan').addEventListener('click', () => openModal('scannerModal'));
    $('btnOpenAdd').addEventListener('click', () => openItemModal());
    $('btnEmptyAdd').addEventListener('click', () => openItemModal());
    $('btnBulkClearExpired').addEventListener('click', clearAllExpired);

    $('btnOpenExport').addEventListener('click', () => openExportModal('all'));

    function openSettingsModal() {
      const acct = getActiveAccount();
      if (!acct) return;
      $('setAccountNameLabel').textContent = isShopAccount() ? 'Shop / Business Name' : 'Home / Personal Name';
      $('setAccountName').value = acct.accountName || '';
      $('setDefaultRemind').value = acct.defaultReminderDays || (isShopAccount() ? 15 : 3);
      $('setAlertTime').value = acct.alertTime || '09:00';
      $('setWhatsapp').value = acct.whatsappNumber || '';
      openModal('settingsModal');
    }

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });

    document.querySelectorAll('.modal').forEach((modal) => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal(modal.id);
      });
    });

    document.querySelectorAll('.tab-btn, .stat-card, .mnav-btn[data-filter]').forEach((el) => {
      el.addEventListener('click', () => {
        activeFilter = el.dataset.filter;
        activeCategoryFilter = 'all';
        selectedCalendarDate = '';
        currentPage = 1;
        render();
        const toolbar = $('itemsToolbar');
        if (toolbar && toolbar.scrollIntoView) {
          toolbar.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    $('mnavScan').addEventListener('click', () => openModal('scannerModal'));
    $('mnavSticker').addEventListener('click', openBlankStickerModal);
    $('mnavSettings').addEventListener('click', openSettingsModal);

    function applySearchQueryUpdate(term, { fromVoice = false, scrollToResults = false } = {}) {
      const cleanTerm = String(term || '');
      $('searchInput').value = cleanTerm;
      searchQuery = cleanTerm;
      currentPage = 1;

      const acct = getActiveAccount();
      let switchedTo = null;
      if (acct && cleanTerm.trim()) {
        const hasActiveMatch = (acct.items || []).some((item) => smartSearchScore(item, cleanTerm) > 0);
        const hasHistMatch = (acct.history || []).some((h) => smartSearchScore(h, cleanTerm) > 0);

        if (fromVoice) {
          const targetTab = hasActiveMatch || !hasHistMatch ? 'all' : 'history';
          if (activeFilter !== targetTab || activeCategoryFilter !== 'all' || selectedCalendarDate) {
            activeFilter = targetTab;
            activeCategoryFilter = 'all';
            selectedCalendarDate = '';
            switchedTo = targetTab;
          }
        } else {
          const currentMatches =
            activeFilter === 'history'
              ? (acct.history || []).filter((h) => smartSearchScore(h, cleanTerm) > 0).length
              : (acct.items || []).filter((item) => {
                  const st = getItemStatus(item);
                  const tabOk = activeFilter === 'all' || st.key === activeFilter;
                  const catOk = activeCategoryFilter === 'all' || (String(item.category || 'Other').trim() || 'Other') === activeCategoryFilter;
                  const dateOk = !selectedCalendarDate || item.expiryDate === selectedCalendarDate;
                  return tabOk && catOk && dateOk && smartSearchScore(item, cleanTerm) > 0;
                }).length;
          if (currentMatches === 0 && (hasActiveMatch || hasHistMatch)) {
            const targetTab = hasActiveMatch ? 'all' : 'history';
            activeFilter = targetTab;
            activeCategoryFilter = 'all';
            selectedCalendarDate = '';
            switchedTo = targetTab;
          }
        }
      }

      render();
      if (scrollToResults) {
        const target = $('listSectionTitle') || $('itemsToolbar');
        if (target && target.scrollIntoView) {
          setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
        }
      }
      return switchedTo;
    }

    $('searchInput').addEventListener('input', (e) => {
      applySearchQueryUpdate(e.target.value, { fromVoice: false, scrollToResults: false });
    });

    $('categoryFilterSelect').addEventListener('change', (e) => {
      activeCategoryFilter = e.target.value || 'all';
      currentPage = 1;
      renderList();
    });

    $('sortSelect').addEventListener('change', (e) => {
      sortBy = e.target.value;
      currentPage = 1;
      renderList();
    });

    $('btnViewCards').addEventListener('click', () => {
      viewMode = 'cards';
      localStorage.setItem('sg_view_mode', viewMode);
      renderList();
    });

    $('btnViewCompact').addEventListener('click', () => {
      viewMode = 'compact';
      localStorage.setItem('sg_view_mode', viewMode);
      renderList();
    });

    $('pageSizeSelect').addEventListener('change', (e) => {
      pageSize = e.target.value === 'all' ? 'all' : Number(e.target.value || 12);
      currentPage = 1;
      renderList();
    });

    $('btnPagePrev').addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage--;
        renderList();
        const toolbar = $('itemsToolbar');
        if (toolbar && toolbar.scrollIntoView) toolbar.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    $('btnPageNext').addEventListener('click', () => {
      currentPage++;
      renderList();
      const toolbar = $('itemsToolbar');
      if (toolbar && toolbar.scrollIntoView) toolbar.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Scanner Controls
    $('btnStartCamera').addEventListener('click', startCamera);
    $('btnStopCamera').addEventListener('click', stopCamera);
    $('qrImageInput').addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      scanUploadedImage(f);
    });
    $('btnUseCode').addEventListener('click', () => handleDecodedPayload($('manualCodeInput').value));
    // Quick Date Chips
    document.querySelectorAll('[data-days]').forEach((chip) => {
      chip.addEventListener('click', () => {
        $('fieldExpiry').value = formatDateInput(addDays(todayLocal(), Number(chip.dataset.days)));
      });
    });

    // Smart product autocomplete from previous entries (never auto-fills expiry)
    $('fieldName').addEventListener('change', () => {
      if ($('fieldId').value.trim()) return;
      const acct = getActiveAccount();
      const match = getKnownProductMap(acct).get($('fieldName').value.trim().toLowerCase());
      if (match) {
        if (match.category) $('fieldCategory').value = match.category;
        if (match.price !== '' && !$('fieldPrice').value) $('fieldPrice').value = match.price;
      }
    });

    let isSavingItem = false;
    async function handleSaveItem(keepOpenForNext = false) {
      if (isSavingItem) return;
      if (!$('itemForm').reportValidity()) return;
      const hi = currentLang === 'hi';
      if (!$('fieldExpiry').value) {
        showToast(hi ? 'एक्सपायरी तारीख भरना ज़रूरी है।' : 'Expiry date is required.');
        $('fieldExpiry').focus();
        return;
      }
      const rawQty = $('fieldQty').value.trim();
      const qtyNum = Number(rawQty);
      if (rawQty === '' || !Number.isFinite(qtyNum) || qtyNum <= 0) {
        showToast(hi ? 'सही मात्रा (Qty) भरना ज़रूरी है ताकि हिसाब सही रहे।' : 'Please enter Quantity (> 0) so total value calculates accurately.');
        $('fieldQty').focus();
        return;
      }
      const rawPrice = $('fieldPrice').value.trim();
      const priceNum = Number(rawPrice);
      if (rawPrice === '' || !Number.isFinite(priceNum) || priceNum <= 0) {
        showToast(hi ? 'सही कीमत (₹) भरना ज़रूरी है ताकि हिसाब सही रहे।' : 'Please enter Unit Price (₹) so total value calculates accurately.');
        $('fieldPrice').focus();
        return;
      }
      const acct = getActiveAccount();
      if (!acct) return;

      isSavingItem = true;
      const submitBtn = $('itemForm')?.querySelector('button[type="submit"]');
      const nextBtn = $('btnSaveAndNext');
      if (submitBtn) submitBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;

      try {
        const id = $('fieldId').value.trim();
        const existing = id ? acct.items.find((i) => i.id === id) : null;
        const itemData = {
          id: id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
          createdAt: existing?.createdAt || Date.now(),
          code: $('fieldCode').value.trim(),
          stickerCode: $('fieldCode').value.trim().startsWith('SG|')
            ? $('fieldCode').value.trim()
            : (existing?.stickerCode || ''),
          name: $('fieldName').value.trim(),
          category: $('fieldCategory').value,
          expiryDate: $('fieldExpiry').value,
          qty: Math.round(qtyNum * 100) / 100,
          unit: $('fieldUnit')?.value || 'pcs',
          price: Math.round(priceNum * 100) / 100,
          remindDays: Number($('fieldRemindDays').value || acct.defaultReminderDays || 3),
          batch: $('fieldBatch').value.trim(),
          rack: $('fieldRack').value.trim(),
          notes: $('fieldNotes').value.trim(),
        };

        if (itemData.code && !itemData.code.startsWith('SG|')) {
          barcodeCatalog[itemData.code] = {
            name: itemData.name,
            category: itemData.category,
            price: itemData.price || '',
          };
          localStorage.setItem(CATALOG_KEY, JSON.stringify(barcodeCatalog));
        }

        if (id) {
          const idx = acct.items.findIndex((i) => i.id === id);
          if (idx !== -1) acct.items[idx] = itemData;
        } else {
          acct.items.unshift(itemData);
        }

        // Persist locally immediately & update UI right away so slow network never causes duplicate taps
        const syncPromise = saveStore();
        render();
        runAutoExpiryEngine();

        if (keepOpenForNext && !id) {
          refreshNameHistoryDatalist(acct);
          $('fieldId').value = '';
          $('fieldCode').value = '';
          $('fieldName').value = '';
          $('fieldExpiry').value = '';
          $('fieldQty').value = '';
          if ($('fieldUnit')) $('fieldUnit').value = 'pcs';
          $('fieldPrice').value = '';
          $('fieldBatch').value = '';
          $('fieldRack').value = '';
          $('fieldNotes').value = '';
          $('expiryScanHint').classList.add('hidden');
          $('fieldName').focus();
          showToast(`"${itemData.name}" saved! Add next item.`);
        } else {
          closeModal('itemModal');
          showToast(`"${itemData.name}" saved to ${acct.accountName}!`);
        }

        await syncPromise.catch(() => {});
      } finally {
        isSavingItem = false;
        if (submitBtn) submitBtn.disabled = false;
        if (nextBtn) nextBtn.disabled = false;
      }
    }

    // Save Item Form
    $('itemForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await handleSaveItem(false);
    });
    $('btnSaveAndNext').addEventListener('click', () => handleSaveItem(true));

    $('btnConfirmSoldAction').addEventListener('click', () => {
      const fn = pendingConfirmAction;
      const soldCtx = pendingSoldAction;
      pendingConfirmAction = null;
      pendingSoldAction = null;
      closeModal('confirmSoldModal');
      if (typeof fn === 'function') {
        fn();
        return;
      }
      if (soldCtx) {
        markFinished(soldCtx.id, soldCtx.outcome);
      }
    });

    $('btnScanMatchEdit').addEventListener('click', () => {
      const ctx = pendingScanMatch;
      pendingScanMatch = null;
      closeModal('scanMatchModal');
      if (ctx?.existing) {
        openItemModal(ctx.existing);
        showToast(
          currentLang === 'hi'
            ? `"${ctx.existing.name}" एडिट के लिए खुल गया है`
            : `Editing existing entry: "${ctx.existing.name}"`
        );
      }
    });

    $('btnScanMatchNew').addEventListener('click', () => {
      const ctx = pendingScanMatch;
      pendingScanMatch = null;
      closeModal('scanMatchModal');
      if (ctx?.newPrefill) {
        openItemModal(ctx.newPrefill);
        if (ctx.fallbackToast) showToast(ctx.fallbackToast);
      }
    });

    $('btnStickerSaveToApp').addEventListener('click', () => saveStickerItemToInventory({ explicitClick: true }));

    // Sticker Inputs (Date <-> Days two-way sync + Qty/Unit)
    $('stkExpiryDate')?.addEventListener('change', () => {
      const val = $('stkExpiryDate').value;
      if (val) {
        $('stkDays').value = String(Math.max(1, daysUntil(val)));
      }
      resetStickerSavedPreview();
      renderStickerGraphic();
    });
    $('stkDays').addEventListener('input', () => {
      const raw = $('stkDays').value.trim();
      if ($('stkExpiryDate')) {
        $('stkExpiryDate').value = raw ? formatDateInput(addDays(todayLocal(), Math.max(1, Number(raw)))) : '';
      }
      resetStickerSavedPreview();
      renderStickerGraphic();
    });
    ['stkName', 'stkCategory', 'stkQty', 'stkUnit', 'stkPrice'].forEach((id) => {
      const ev = id === 'stkCategory' || id === 'stkUnit' ? 'change' : 'input';
      $(id).addEventListener(ev, () => {
        resetStickerSavedPreview();
        renderStickerGraphic();
      });
    });
    $('btnCopyStickerCode').addEventListener('click', async () => {
      if (!validateStickerInputs({ focusOnError: true })) return;
      saveStickerItemToInventory({ explicitClick: false });
      try {
        await navigator.clipboard.writeText($('stkPayloadText').textContent);
        showToast('QR payload copied!');
      } catch {
        showToast('Copy failed — please select and copy the payload text manually.');
      }
    });
    $('btnDownloadStickerPng').addEventListener('click', downloadStickerPng);
    $('btnPrintSticker').addEventListener('click', handlePrintSticker);

    // Settings
    $('settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const phoneCheck = validateWhatsappInput($('setWhatsapp').value, currentLang === 'hi');
      const phone = phoneCheck.digits;
      if (!phoneCheck.ok || !phone) {
        showToast(phoneCheck.reason || 'Please enter a valid 10-digit WhatsApp mobile number.');
        $('setWhatsapp').focus();
        return;
      }
      const acct = getActiveAccount();
      const duplicate = store.users.find(
        (u) => u.id !== acct.id && normalizeWhatsappLookup(u.whatsappNumber) === phone && u.type === acct.type
      );
      if (duplicate) {
        showToast(`Another ${acct.type === 'shop' ? 'Shop' : 'Home'} account already uses +${phone}.`);
        $('setWhatsapp').focus();
        return;
      }
      const newRemindDays = Math.max(1, Number($('setDefaultRemind').value || (isShopAccount() ? 15 : 3)));
      const newAlertTime = $('setAlertTime').value || '09:00';
      const scheduleChanged =
        newAlertTime !== acct.alertTime ||
        newRemindDays !== Number(acct.defaultReminderDays || 0) ||
        phone !== acct.whatsappNumber;
      acct.accountName = $('setAccountName').value.trim() || (isShopAccount() ? 'Shop Account' : 'Home Account');
      acct.defaultReminderDays = newRemindDays;
      acct.alertTime = newAlertTime;
      acct.whatsappNumber = phone;
      if (scheduleChanged) {
        // Reset daily lock so changing alertTime / lead days triggers WhatsApp & app check cleanly
        acct.lastAlertDate = '';
        acct.lastAlertSignature = '';
      }
      saveStore();
      closeModal('settingsModal');
      render();
      if (scheduleChanged) runAutoExpiryEngine();
      showToast(`${acct.accountName} settings saved!`);
    });

    // Dedicated Discount Offer Rules Modal
    ['ruleMinDaysLeft', 'ruleOfferCutoffDays', 'ruleLowQtyMax', 'ruleLowMaxDays', 'ruleMedMaxDays', 'ruleHighQtyMin', 'ruleHighMaxDays'].forEach((id) => {
      if ($(id)) {
        $(id).addEventListener('input', updateDiscountRulesPreview);
      }
    });

    $('discountRulesForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const acct = getActiveAccount();
      if (!acct) return;
      const updatedRules = readDiscountRulesFromModal();
      acct.discountRules = updatedRules;
      try {
        localStorage.setItem(`sg_discount_rules_${acct.id}`, JSON.stringify(updatedRules));
      } catch {
        // ignore storage quota errors
      }
      saveStore();
      closeModal('discountRulesModal');
      render();
      showToast(currentLang === 'hi' ? 'डिस्काउंट ऑफ़र नियम सेव हो गए!' : 'Discount offer rules saved!');
      if (returnToClearanceAfterRules) {
        returnToClearanceAfterRules = false;
        openClearanceModal();
      }
    });

    if ($('btnResetDiscountRules')) {
      $('btnResetDiscountRules').addEventListener('click', () => {
        populateDiscountRulesInputs(normalizeDiscountRules(null));
        updateDiscountRulesPreview();
        showToast(currentLang === 'hi' ? 'डिफ़ॉल्ट नियम भर दिए गए — नीचे Save दबाएं।' : 'Default rules filled — tap Save Offer Rules.');
      });
    }

    document.querySelectorAll('#exportStatusGroup input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', updateExportPreview);
    });

    $('btnExpSelectAll').addEventListener('click', () => {
      const activeSet = new Set(['expired', 'soon', 'safe']);
      document.querySelectorAll('#exportStatusGroup input[type="checkbox"]').forEach((cb) => {
        cb.checked = activeSet.has(cb.value);
      });
      updateExportPreview();
    });

    $('btnExpSelectUrgent').addEventListener('click', () => {
      const urgentSet = new Set(['expired', 'soon']);
      document.querySelectorAll('#exportStatusGroup input[type="checkbox"]').forEach((cb) => {
        cb.checked = urgentSet.has(cb.value);
      });
      updateExportPreview();
    });

    $('btnExpClearDates').addEventListener('click', () => {
      $('exportDateFrom').value = '';
      $('exportDateTo').value = '';
      document.querySelectorAll('[data-exp-range]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.expRange === 'all');
      });
      updateExportPreview();
    });

    document.querySelectorAll('[data-exp-range]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const mode = chip.dataset.expRange;
        const today = todayLocal();
        const todayStr = formatDateInput(today);
        if (mode === 'all') {
          $('exportDateFrom').value = '';
          $('exportDateTo').value = '';
        } else if (mode === 'expired') {
          $('exportDateFrom').value = '';
          $('exportDateTo').value = todayStr;
        } else {
          const days = Number(mode);
          $('exportDateFrom').value = todayStr;
          $('exportDateTo').value = formatDateInput(addDays(today, days));
        }
        document.querySelectorAll('[data-exp-range]').forEach((btn) => {
          btn.classList.toggle('active', btn === chip);
        });
        updateExportPreview();
      });
    });

    ['exportDateFrom', 'exportDateTo'].forEach((id) => {
      $(id).addEventListener('change', () => {
        document.querySelectorAll('[data-exp-range]').forEach((btn) => btn.classList.remove('active'));
        updateExportPreview();
      });
    });

    $('btnShareExcel').addEventListener('click', downloadFilteredExcelLocal);

    $('btnShareExcelWhatsapp').addEventListener('click', shareExcelOnWhatsapp);

    $('btnExportCsv').addEventListener('click', exportCsv);

    $('btnOpenDrawer').addEventListener('click', openDrawer);
    $('btnCloseDrawer').addEventListener('click', closeDrawer);
    $('drawerBackdrop').addEventListener('click', closeDrawer);

    document.querySelectorAll('[data-drawer-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.drawerAction;
        closeDrawer();
        if (action === 'items') {
          activeFilter = 'all';
          activeCategoryFilter = 'all';
          currentPage = 1;
          render();
        } else if (action === 'import') {
          openImportModal();
        } else if (action === 'clearance') {
          openClearanceModal();
        } else if (action === 'discount-rules') {
          openDiscountRulesModal(false);
        } else if (action === 'analytics') {
          openAnalyticsModal();
        } else if (action === 'export') {
          openExportModal('all');
        } else if (action === 'sticker') {
          openBlankStickerModal();
        } else if (action === 'switch') {
          openAccountSwitcherModal();
        } else if (action === 'pro') {
          openProUpgradeModal();
        } else if (action === 'settings') {
          openSettingsModal();
        } else if (action === 'rate') {
          openRateAppModal();
        } else if (action === 'share-app') {
          shareAppWithFriends();
        } else if (action === 'help') {
          openModal('helpModal');
        }
      });
    });

    $('btnDrawerLogout').addEventListener('click', () => {
      closeDrawer();
      logoutActiveUser();
    });

    $('btnDownloadImportTemplate').addEventListener('click', downloadImportTemplateCsv);
    $('importItemsFile').addEventListener('change', (e) => {
      const f = e.target.files[0];
      handleImportFileSelect(f);
    });
    let isImportingItems = false;
    $('btnConfirmImportItems').addEventListener('click', async () => {
      if (isImportingItems) return;
      const acct = getActiveAccount();
      if (!acct || pendingImportedItems.length === 0) return;
      isImportingItems = true;
      $('btnConfirmImportItems').disabled = true;
      try {
        acct.items = [...pendingImportedItems, ...acct.items];
        const importedCount = pendingImportedItems.length;
        pendingImportedItems = [];
        const syncP = saveStore();
        closeModal('importItemsModal');
        activeFilter = 'all';
        activeCategoryFilter = 'all';
        currentPage = 1;
        render();
        runAutoExpiryEngine();
        showToast(`Imported ${importedCount} item(s) into ${acct.accountName}!`);
        await syncP.catch(() => {});
      } finally {
        isImportingItems = false;
      }
    });

    document.querySelectorAll('#ratingStarsGroup .star-btn').forEach((btn) => {
      btn.addEventListener('click', () => setSelectedStars(Number(btn.dataset.star)));
    });
    $('btnTestWhatsappAlert').addEventListener('click', sendTestWhatsappFromModal);
    $('btnAdUpgrade').addEventListener('click', openProUpgradeModal);
    document.querySelectorAll('[data-pro-plan]').forEach((btn) => {
      btn.addEventListener('click', () => updateProPlanSelection(btn.dataset.proPlan));
    });
    $('btnPayGoPro').addEventListener('click', handleProCheckout);

    $('btnSubmitAppRating').addEventListener('click', async () => {
      const btn = $('btnSubmitAppRating');
      const origText = btn ? btn.textContent : '';
      const feedback = $('rateFeedbackInput').value.trim();
      const acct = getActiveAccount();

      if (btn) {
        btn.disabled = true;
        btn.textContent = currentLang === 'hi' ? '⏳ भेज रहे हैं...' : '⏳ Sending...';
      }

      try {
        const localList = JSON.parse(localStorage.getItem('sg_local_ratings') || '[]');
        localList.unshift({
          id: `rat_${Date.now()}`,
          accountName: acct?.accountName || 'User',
          accountType: acct?.type || 'home',
          stars: selectedAppRating,
          feedback,
          createdAt: new Date().toISOString(),
        });
        localStorage.setItem('sg_local_ratings', JSON.stringify(localList.slice(0, 50)));
      } catch {
        // ignore local log error
      }

      let cloudOk = false;
      if (cloudEnabled() && window.ShelfGuardCloud?.submitRating) {
        try {
          const res = await window.ShelfGuardCloud.submitRating({
            accountId: acct?.id || '',
            accountName: acct?.accountName || 'User',
            accountType: acct?.type || 'home',
            stars: selectedAppRating,
            feedback,
          });
          cloudOk = Boolean(res && res.ok);
        } catch {
          cloudOk = false;
        }
      }

      if (btn) {
        btn.disabled = false;
        btn.textContent = origText;
      }
      $('rateFeedbackInput').value = '';
      localStorage.removeItem('sg_user_feedback');
      closeModal('rateAppModal');
      showToast(
        cloudOk
          ? `Thank you! Rating (${selectedAppRating}/5 ⭐) sent to Owner Dashboard.`
          : `Saved rating (${selectedAppRating}/5 ⭐)!`
      );
    });

    $('btnDeleteAccount').addEventListener('click', () => {
      const acct = getActiveAccount();
      if (acct) deleteAccountById(acct.id);
    });

    $('btnForgotDeletePin').addEventListener('click', () => {
      showDeleteForgotMode(true);
      $('deleteRecoveryWhatsapp').focus();
    });

    $('btnBackToDeletePin').addEventListener('click', () => {
      showDeleteForgotMode(false);
      $('deleteAccountPin').focus();
    });

    async function startDeleteOtpChallenge(target, auth, triggerBtn) {
      const phone = normalizeWhatsappLookup(target.whatsappNumber) || String(target.whatsappNumber || '').replace(/\D/g, '');
      if (!apiBase() || String(target.id).startsWith('demo_') || !phone) {
        executeDeleteAccount(target, auth);
        return;
      }
      const sendRes = await postOtpEndpoint(
        '/api/otp/send',
        { whatsappNumber: phone, purpose: 'delete', accountType: target.type },
        { buttonEl: triggerBtn, loadingText: '⏳ Sending WhatsApp OTP...' }
      );
      if (!sendRes.ok) {
        const errMsg = sendRes.message || 'Could not send WhatsApp OTP for account deletion.';
        const activeErr = $('deleteForgotPanel').classList.contains('hidden') ? $('deleteAccountError') : $('deleteRecoveryError');
        if (activeErr) {
          activeErr.textContent = errMsg;
          activeErr.classList.remove('hidden');
        }
        showToast(errMsg);
        return;
      }
      deleteOtpState = { userId: target.id, phone, auth, challengeToken: sendRes.challengeToken };
      $('deletePinGroup').classList.add('hidden');
      $('deletePinActions').classList.add('hidden');
      $('deleteForgotPanel').classList.add('hidden');
      $('deleteOtpSummary').textContent = `Enter the 6-digit OTP sent to WhatsApp +${phone} to permanently delete "${target.accountName}".`;
      $('deleteOtpInput').value = '';
      $('deleteOtpError').classList.add('hidden');
      $('deleteOtpPanel').classList.remove('hidden');
      $('deleteOtpInput').focus();
      showToast(`📲 Delete verification OTP sent to +${phone}`);
    }

    $('btnVerifyDeleteWhatsapp').addEventListener('click', () => {
      const target = store.users.find((u) => u.id === pendingDeleteUserId);
      if (!target) {
        closeModal('deleteAccountModal');
        return;
      }
      const enteredPhone = normalizeWhatsappLookup($('deleteRecoveryWhatsapp').value);
      const errEl = $('deleteRecoveryError');
      if (!enteredPhone || enteredPhone !== normalizeWhatsappLookup(target.whatsappNumber)) {
        errEl.textContent = 'WhatsApp number does not match this account.';
        errEl.classList.remove('hidden');
        $('deleteRecoveryWhatsapp').focus();
        return;
      }
      errEl.classList.add('hidden');
      startDeleteOtpChallenge(target, { whatsappNumber: enteredPhone }, $('btnVerifyDeleteWhatsapp'));
    });

    $('btnCancelDeleteOtp').addEventListener('click', () => {
      showDeleteForgotMode(false);
    });

    $('btnResendDeleteOtp').addEventListener('click', async () => {
      if (!deleteOtpState) return;
      const errEl = $('deleteOtpError');
      const otpRes = await postOtpEndpoint(
        '/api/otp/send',
        { whatsappNumber: deleteOtpState.phone, purpose: 'delete' },
        { buttonEl: $('btnResendDeleteOtp'), loadingText: 'Sending...' }
      );
      if (!otpRes.ok) {
        errEl.textContent = otpRes.message || 'Could not resend OTP.';
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      deleteOtpState.challengeToken = otpRes.challengeToken;
      $('deleteOtpInput').value = '';
      $('deleteOtpInput').focus();
      showToast(`New WhatsApp OTP sent to +${deleteOtpState.phone}`);
    });

    $('btnConfirmDeleteOtp').addEventListener('click', async () => {
      const target = store.users.find((u) => u.id === pendingDeleteUserId);
      if (!target || !deleteOtpState || deleteOtpState.userId !== target.id) {
        closeModal('deleteAccountModal');
        return;
      }
      const errEl = $('deleteOtpError');
      const enteredOtp = $('deleteOtpInput').value.replace(/\D/g, '');
      if (enteredOtp.length !== 6) {
        errEl.textContent = 'Please enter the 6-digit WhatsApp OTP.';
        errEl.classList.remove('hidden');
        $('deleteOtpInput').focus();
        return;
      }
      const verifyRes = await postOtpEndpoint(
        '/api/otp/verify',
        {
          challengeToken: deleteOtpState.challengeToken,
          otp: enteredOtp,
          whatsappNumber: deleteOtpState.phone,
          purpose: 'delete',
        },
        { buttonEl: $('btnConfirmDeleteOtp'), loadingText: '⏳ Verifying & Deleting...' }
      );
      if (!verifyRes.ok) {
        errEl.textContent = verifyRes.message || 'Invalid or expired OTP. Please check or resend.';
        errEl.classList.remove('hidden');
        $('deleteOtpInput').focus();
        return;
      }
      errEl.classList.add('hidden');
      const auth = deleteOtpState.auth;
      resetDeleteOtpUi();
      executeDeleteAccount(target, auth);
    });

    $('deleteAccountForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const target = store.users.find((u) => u.id === pendingDeleteUserId);
      if (!target) {
        closeModal('deleteAccountModal');
        return;
      }
      const enteredPin = $('deleteAccountPin').value.trim();
      const errEl = $('deleteAccountError');
      const enteredHash = enteredPin ? await sha256HexLocal(enteredPin) : '';
      const validPin = Boolean(
        enteredPin && (target.pinHash ? target.pinHash === enteredHash : target.pin === enteredPin)
      );
      if (!validPin) {
        errEl.textContent = 'Incorrect PIN. Use "Forgot PIN?" below if you do not remember it.';
        errEl.classList.remove('hidden');
        $('deleteAccountPin').focus();
        return;
      }
      errEl.classList.add('hidden');
      const submitBtn = e.submitter || $('deletePinActions')?.querySelector('button[type="submit"]');
      startDeleteOtpChallenge(target, { pinHash: enteredHash }, submitBtn);
    });

    $('btnClearAccount').addEventListener('click', () => {
      const acct = getActiveAccount();
      if (!acct) return;
      const hi = currentLang === 'hi';
      if (acct.items.length === 0 && acct.history.length === 0) {
        showToast(hi ? 'इस खाते में पहले से कोई आइटम नहीं है।' : `${acct.accountName} is already empty.`);
        return;
      }
      openConfirmDialog({
        title: hi ? '🧹 सभी आइटम हटाने की पुष्टि करें' : '🧹 Clear All Items & History?',
        message: hi
          ? `क्या आप "${acct.accountName}" के सभी सक्रिय आइटम और पूरी हिस्ट्री को हमेशा के लिए खाली करना चाहते हैं?`
          : `Are you sure you want to permanently clear all items and history in "${acct.accountName}"?`,
        summaryHtml: `
          <span>${hi ? 'सक्रिय आइटम' : 'Active Items'}: <strong>${acct.items.length}</strong></span>
          <span>${hi ? 'हिस्ट्री' : 'History'}: <strong>${acct.history.length}</strong></span>
        `,
        confirmText: hi ? 'हाँ, सब खाली करें' : 'Yes, Clear Everything',
        danger: true,
        onConfirm: () => {
          const curAcct = getActiveAccount();
          if (!curAcct) return;
          curAcct.items = [];
          curAcct.history = [];
          saveStore();
          closeModal('settingsModal');
          render();
          showToast(hi ? `${curAcct.accountName} खाली कर दिया गया।` : `${curAcct.accountName} cleared.`);
        },
      });
    });

    $('toastUndo').addEventListener('click', () => {
      if (lastUndoAction) {
        lastUndoAction();
        lastUndoAction = null;
        $('toast').classList.add('hidden');
      }
    });

    // Theme & App Language Selector
    $('btnThemeToggle').addEventListener('click', () => applyTheme(currentTheme === 'dark' ? 'light' : 'dark'));
    $('btnDrawerTheme').addEventListener('click', () => {
      closeDrawer();
      applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
    });
    $('btnLangToggle').addEventListener('click', () => openModal('languageModal'));
    $('btnDrawerLang').addEventListener('click', () => {
      closeDrawer();
      openModal('languageModal');
    });
    document.querySelectorAll('#languageOptionsGrid [data-lang-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.dataset.langChoice || 'en';
        applyLanguage(chosen);
        closeModal('languageModal');
        const meta = LANG_META[chosen] || LANG_META.en;
        showToast(`Language: ${meta.native} (${meta.label})`);
      });
    });

    // Weekly Calendar & Analytics
    $('btnClearCalendarFilter').addEventListener('click', () => {
      selectedCalendarDate = '';
      currentPage = 1;
      render();
    });
    $('btnCalendarClearFilter').addEventListener('click', () => {
      selectedCalendarDate = '';
      currentPage = 1;
      closeModal('analyticsModal');
      render();
    });
    $('btnOpenAnalytics').addEventListener('click', () => openAnalyticsModal());
    $('btnAnalyticsPrevMonth').addEventListener('click', () => stepAnalyticsMonth(-1));
    $('btnAnalyticsNextMonth').addEventListener('click', () => stepAnalyticsMonth(1));
    $('analyticsMonthSelect').addEventListener('change', (e) => openAnalyticsModal(e.target.value));

    // Clearance Deal Studio
    $('btnBannerClearance').addEventListener('click', () => openClearanceModal());
    if ($('btnClearanceOpenRules')) {
      $('btnClearanceOpenRules').addEventListener('click', () => openDiscountRulesModal(true));
    }
    document.querySelectorAll('#clearanceDiscountPills [data-discount]').forEach((chip) => {
      chip.addEventListener('click', () => {
        setClearanceDiscount(Number(chip.dataset.discount));
      });
    });
    $('clearanceCustomPct').addEventListener('input', () => {
      setClearanceDiscount(Number($('clearanceCustomPct').value || 20), false);
    });
    $('btnCopyClearance').addEventListener('click', async () => {
      const txt = $('clearanceMessageInput').value.trim();
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        showToast(currentLang === 'hi' ? 'ऑफ़र मैसेज कॉपी हो गया!' : 'Clearance offer copied!');
      } catch {
        $('clearanceMessageInput').select();
        showToast('Select & copy the text above.');
      }
    });
    $('btnShareClearanceWa').addEventListener('click', () => {
      const txt = $('clearanceMessageInput').value.trim();
      if (!txt) return;
      closeModal('clearanceModal');
      window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank', 'noopener');
    });

    // Voice Search & Voice Item Entry
    $('btnVoiceSearch').addEventListener('click', () => {
      startVoiceInput({
        mode: 'search',
        buttonEl: $('btnVoiceSearch'),
        fallbackInputEl: $('searchInput'),
        onInterim: (partial) => {
          const liveTerm = cleanVoiceSearchQuery(partial);
          if (!liveTerm) return;
          applySearchQueryUpdate(liveTerm, { fromVoice: true, scrollToResults: false });
        },
        onResult: (transcript) => {
          const term = cleanVoiceSearchQuery(transcript) || transcript.trim();
          const switched = applySearchQueryUpdate(term, { fromVoice: true, scrollToResults: true });
          const hi = currentLang === 'hi';
          if (switched === 'history') {
            showToast(hi ? `History में खोजा: "${term}"` : `Showing in History: "${term}"`);
          } else {
            showToast(hi ? `All Items में खोजा: "${term}"` : `Showing in All: "${term}"`);
          }
        },
      });
    });

    $('btnVoiceFillItem').addEventListener('click', () => {
      startVoiceInput({
        buttonEl: $('btnVoiceFillItem'),
        statusEl: $('voiceFillStatus'),
        fallbackInputEl: $('fieldName'),
        onResult: (transcript) => {
          const parsed = parseVoiceItemSpeech(transcript);
          if (parsed.name) $('fieldName').value = parsed.name;
          if (parsed.expiryDate) $('fieldExpiry').value = parsed.expiryDate;
          if (parsed.price !== '') $('fieldPrice').value = parsed.price;
          if (parsed.qty !== '') $('fieldQty').value = parsed.qty;
          if ($('fieldUnit') && parsed.unit) $('fieldUnit').value = parsed.unit;
          const parts = [];
          if (parsed.name) parts.push(parsed.name);
          if (parsed.qty !== '') parts.push(`${parsed.qty} ${parsed.unit || 'pcs'}`);
          if (parsed.expiryDate) parts.push(`Exp ${parsed.expiryDate}`);
          if (parsed.price !== '') parts.push(`₹${parsed.price}`);
          $('voiceFillStatus').textContent = `Heard: "${transcript}"${parts.length ? ` → ${parts.join(' • ')}` : ''}`;
          showToast(parts.length ? `Voice filled: ${parts.join(', ')}` : `Heard: "${transcript}"`);
        },
      });
    });
  }

  // ---------- Dark Mode, 10-Language UI, Smart Multilingual Voice, Clearance & Analytics ----------
  const I18N_UI = {
    en: {
      drawer_items: 'All Items',
      drawer_clearance: 'Clearance Deals (Share)',
      drawer_discount_rules: 'Discount Offer Rules',
      drawer_analytics: 'Savings & Calendar',
      drawer_sticker: 'Create QR Sticker',
      drawer_import: 'Import Items (Excel / CSV)',
      drawer_export: 'Export / Share Excel',
      drawer_switch: 'Switch Account',
      drawer_pro: 'Go Ad-Free (Pro)',
      drawer_settings: 'Account Settings',
      drawer_rate: 'Rate App',
      drawer_share: 'Share App',
      drawer_help: 'How It Works',
      stat_soon: 'Expiring Soon',
      stat_expired: 'Expired',
      stat_safe: 'Fresh / Safe',
      stat_saved: 'Used / Saved',
      stat_loss: 'Expired Loss',
      btn_scan: '📷 Scan QR / Barcode',
      btn_add: '➕ Add Item',
      btn_export: '📊 Export / Share Excel',
      btn_clearance: '🏷️ Clearance Deals',
      btn_analytics: '📅 Savings & Calendar',
      btn_voice_item: '🎤 Speak Item & Expiry',
      tab_all: 'All',
      tab_soon: 'Expiring Soon',
      tab_expired: 'Expired',
      tab_safe: 'Safe',
      tab_history: 'History',
      search_ph: 'Search by item name, barcode, category, or batch...',
      search_ph_home: 'Search by item name, barcode, or category...',
      mnav_items: 'Items',
      mnav_soon: 'Expiring',
      mnav_stickers: 'Stickers',
      mnav_settings: 'Settings',
      tab_signup: 'Create Account',
      tab_login: 'Log In',
      sec_all: 'All Active Items',
      sec_soon: 'Expiring Soon',
      sec_expired: 'Expired Items',
      sec_safe: 'Fresh / Safe Items',
      sec_history: 'Completed History',
      items_word: 'items',
      act_sold: 'Mark Sold',
      act_finished: 'Mark Finished',
      act_offer: '🏷️ Offer',
      act_share: 'Share',
      act_edit: 'Edit',
      act_sticker: 'Sticker',
      act_delete: 'Delete',
    },
    hi: {
      drawer_items: 'सभी आइटम',
      drawer_clearance: 'सेल ऑफ़र (WhatsApp शेयर)',
      drawer_discount_rules: 'डिस्काउंट ऑफ़र नियम',
      drawer_analytics: 'मासिक बचत और कैलेंडर',
      drawer_sticker: 'QR स्टिकर बनाएं',
      drawer_import: 'एक्सेल / CSV इम्पोर्ट',
      drawer_export: 'एक्सेल रिपोर्ट / शेयर',
      drawer_switch: 'अकाउंट बदलें',
      drawer_pro: 'विज्ञापन हटाएं (Pro)',
      drawer_settings: 'अकाउंट सेटिंग्स',
      drawer_rate: 'ऐप को रेट करें',
      drawer_share: 'ऐप शेयर करें',
      drawer_help: 'ऐप कैसे चलाएं',
      stat_soon: 'जल्द एक्सपायर',
      stat_expired: 'एक्सपायर हो चुके',
      stat_safe: 'ताज़ा / सुरक्षित',
      stat_saved: 'बचत / इस्तेमाल',
      stat_loss: 'कुल नुकसान',
      btn_scan: '📷 QR / बारकोड स्कैन',
      btn_add: '➕ नया आइटम',
      btn_export: '📊 एक्सेल शेयर करें',
      btn_clearance: '🏷️ सेल ऑफ़र',
      btn_analytics: '📅 बचत और कैलेंडर',
      btn_voice_item: '🎤 बोलकर नाम और एक्सपायरी डालें',
      tab_all: 'सभी',
      tab_soon: 'जल्द एक्सपायर',
      tab_expired: 'एक्सपायर',
      tab_safe: 'सुरक्षित',
      tab_history: 'हिस्ट्री',
      search_ph: 'आइटम का नाम, बारकोड, कैटेगरी या बैच खोजें...',
      search_ph_home: 'आइटम का नाम, बारकोड या कैटेगरी खोजें...',
      mnav_items: 'आइटम',
      mnav_soon: 'एक्सपायरिंग',
      mnav_stickers: 'स्टिकर',
      mnav_settings: 'सेटिंग्स',
      tab_signup: 'नया अकाउंट',
      tab_login: 'लॉग इन',
      sec_all: 'सभी सक्रिय आइटम',
      sec_soon: 'जल्द एक्सपायर होने वाले',
      sec_expired: 'एक्सपायर हो चुके',
      sec_safe: 'ताज़ा / सुरक्षित आइटम',
      sec_history: 'इतिहास (पूरे हुए)',
      items_word: 'आइटम',
      act_sold: 'बिक गया',
      act_finished: 'इस्तेमाल हुआ',
      act_offer: '🏷️ ऑफ़र',
      act_share: 'शेयर',
      act_edit: 'बदलें',
      act_sticker: 'स्टिकर',
      act_delete: 'हटाएं',
    },
    te: {
      drawer_items: 'అన్ని వస్తువులు',
      drawer_clearance: 'డిస్కౌంట్ ఆఫర్లు (షేర్)',
      drawer_discount_rules: 'డిస్కౌంట్ నియమాలు',
      drawer_analytics: 'పొదుపు & క్యాలెండర్',
      drawer_sticker: 'QR స్టిక్కర్ తయారీ',
      drawer_import: 'ఎక్సెల్ / CSV దిగుమతి',
      drawer_export: 'ఎక్సెల్ రిపోర్ట్ / షేర్',
      drawer_switch: 'ఖాతా మార్చండి',
      drawer_pro: 'యాడ్స్ తీసివేయండి (Pro)',
      drawer_settings: 'ఖాతా సెట్టింగ్స్',
      drawer_rate: 'యాప్ రేటింగ్',
      drawer_share: 'యాప్ షేర్ చేయండి',
      drawer_help: 'ఎలా వాడాలి',
      stat_soon: 'త్వరలో గడువు ముగిసేవి',
      stat_expired: 'గడువు ముగిసినవి',
      stat_safe: 'తాజా / సురక్షితం',
      stat_saved: 'వాడినవి / పొదుపు',
      stat_loss: 'నష్టం (గడువు ముగిసినవి)',
      btn_scan: '📷 QR / బార్‌కోడ్ స్కాన్',
      btn_add: '➕ వస్తువు జోడించు',
      btn_export: '📊 ఎక్సెల్ / షేర్',
      btn_clearance: '🏷️ క్లియరెన్స్ ఆఫర్లు',
      btn_analytics: '📅 పొదుపు & క్యాలెండర్',
      btn_voice_item: '🎤 మాట్లాడి వివరాలు నమోదు చేయండి',
      tab_all: 'అన్నీ',
      tab_soon: 'త్వరలో ముగిసేవి',
      tab_expired: 'గడువు ముగిసినవి',
      tab_safe: 'సురక్షితం',
      tab_history: 'చరిత్ర',
      search_ph: 'వస్తువు పేరు, బార్‌కోడ్, వర్గం లేదా బ్యాచ్ వెతకండి...',
      search_ph_home: 'వస్తువు పేరు, బార్‌కోడ్ లేదా వర్గం వెతకండి...',
      mnav_items: 'వస్తువులు',
      mnav_soon: 'త్వరలో',
      mnav_stickers: 'స్టిక్కర్లు',
      mnav_settings: 'సెట్టింగ్స్',
      tab_signup: 'కొత్త ఖాతా',
      tab_login: 'లాగిన్',
      sec_all: 'అన్ని వస్తువులు',
      sec_soon: 'త్వరలో గడువు ముగిసేవి',
      sec_expired: 'గడువు ముగిసినవి',
      sec_safe: 'తాజా / సురక్షితమైనవి',
      sec_history: 'పూర్తయిన చరిత్ర',
      items_word: 'వస్తువులు',
      act_sold: 'అమ్మడమైంది',
      act_finished: 'వాడేశాము',
      act_offer: '🏷️ ఆఫర్',
      act_share: 'షేర్',
      act_edit: 'మార్చు',
      act_sticker: 'స్టిక్కర్',
      act_delete: 'తొలగించు',
    },
    ta: {
      drawer_items: 'அனைத்து பொருட்கள்',
      drawer_clearance: 'தள்ளுபடி சலுகைகள்',
      drawer_discount_rules: 'தள்ளுபடி விதிகள்',
      drawer_analytics: 'சேமிப்பு & நாட்காட்டி',
      drawer_sticker: 'QR ஸ்டிக்கர் உருவாக்கு',
      drawer_import: 'எக்சెల్ / CSV இறக்குమதி',
      drawer_export: 'எக்சెల్ அறிக்கை / பகிர்',
      drawer_switch: 'கணக்கை மாற்று',
      drawer_pro: 'விளம்பரமின்றி (Pro)',
      drawer_settings: 'கணக்கு அமைப்புகள்',
      drawer_rate: 'மதிப்பிடு',
      drawer_share: 'செயலி பகிர்',
      drawer_help: 'உதவி',
      stat_soon: 'விரைவில் காலாவதி',
      stat_expired: 'காலாவதியானவை',
      stat_safe: 'புதியது / பாதுகாப்பானது',
      stat_saved: 'பயன்படுத்தியது / சேமிப்பு',
      stat_loss: 'காலாவதி இழப்பு',
      btn_scan: '📷 QR / பார்கோடு ஸ்கேன்',
      btn_add: '➕ பொருள் சேர்',
      btn_export: '📊 எக்சెల్ பகிர்',
      btn_clearance: '🏷️ தள்ளுபடி சலுகை',
      btn_analytics: '📅 சேமிப்பு & நாட்காட்டி',
      btn_voice_item: '🎤 பேசி பொருள் சேர்க்கவும்',
      tab_all: 'அனைத்தும்',
      tab_soon: 'விரைவில்',
      tab_expired: 'காலாவதி',
      tab_safe: 'பாதுகாப்பு',
      tab_history: 'வரலாறு',
      search_ph: 'பொருள் பெயர், பார்கோடு, வகை அல்லது பேட்ச் தேடு...',
      search_ph_home: 'பொருள் பெயர், பார்கோடு அல்லது வகை தேடு...',
      mnav_items: 'பொருட்கள்',
      mnav_soon: 'விரைவில்',
      mnav_stickers: 'ஸ்டிக்கர்',
      mnav_settings: 'அமைப்புகள்',
      tab_signup: 'புதிய கணக்கு',
      tab_login: 'உள்நுழை',
      sec_all: 'அனைத்து பொருட்கள்',
      sec_soon: 'விரைவில் காலாவதியாகும்',
      sec_expired: 'காலாவதியான பொருட்கள்',
      sec_safe: 'பாதுகாப்பான பொருட்கள்',
      sec_history: 'முடிந்த வரலாறு',
      items_word: 'பொருட்கள்',
      act_sold: 'விற்றது',
      act_finished: 'முடிந்தது',
      act_offer: '🏷️ சலுகை',
      act_share: 'பகிர்',
      act_edit: 'திருத்து',
      act_sticker: 'ஸ்டிக்கர்',
      act_delete: 'நீக்கு',
    },
    mr: {
      drawer_items: 'सर्व वस्तू',
      drawer_clearance: 'सवलत ऑफर्स (शेअर)',
      drawer_discount_rules: 'सवलत नियम',
      drawer_analytics: 'बचत आणि कॅलेंडर',
      drawer_sticker: 'QR स्टिकर बनवा',
      drawer_import: 'एक्सेल / CSV इम्पोर्ट',
      drawer_export: 'एक्सेल रिपोर्ट / शेअर',
      drawer_switch: 'खाते बदला',
      drawer_pro: 'जाहिराती काढा (Pro)',
      drawer_settings: 'खाते सेटिंग्ज',
      drawer_rate: 'अ‍ॅप रेट करा',
      drawer_share: 'अ‍ॅप शेअर करा',
      drawer_help: 'मदत / कसे वापरावे',
      stat_soon: 'लवकरच एक्सपायर',
      stat_expired: 'एक्सपायर झालेले',
      stat_safe: 'ताजे / सुरक्षित',
      stat_saved: 'वापरलेले / बचत',
      stat_loss: 'एकूण नुकसान',
      btn_scan: '📷 QR / बारकोड स्कॅन',
      btn_add: '➕ वस्तू जोडा',
      btn_export: '📊 एक्सेल शेअर करा',
      btn_clearance: '🏷️ सवलत ऑफर्स',
      btn_analytics: '📅 बचत व कॅलेंडर',
      btn_voice_item: '🎤 बोलून वस्तू व तारीख भरा',
      tab_all: 'सर्व',
      tab_soon: 'लवकरच',
      tab_expired: 'एक्सपायर',
      tab_safe: 'सुरक्षित',
      tab_history: 'इतिहास',
      search_ph: 'वस्तूचे नाव, बारकोड, श्रेणी किंवा बॅच शोधा...',
      search_ph_home: 'वस्तूचे नाव, बारकोड किंवा श्रेणी शोधा...',
      mnav_items: 'वस्तू',
      mnav_soon: 'लवकरच',
      mnav_stickers: 'स्टिकर्स',
      mnav_settings: 'सेटिंग्ज',
      tab_signup: 'नवीन खाते',
      tab_login: 'लॉग इन',
      sec_all: 'सर्व सक्रिय वस्तू',
      sec_soon: 'लवकरच एक्सपायर होणाऱ्या',
      sec_expired: 'एक्सपायर झालेल्या वस्तू',
      sec_safe: 'सुरक्षित वस्तू',
      sec_history: 'पूर्ण झालेला इतिहास',
      items_word: 'वस्तू',
      act_sold: 'विकले',
      act_finished: 'संपले',
      act_offer: '🏷️ ऑफर',
      act_share: 'शेअर',
      act_edit: 'बदला',
      act_sticker: 'स्टिकर',
      act_delete: 'हटवा',
    },
    gu: {
      drawer_items: 'બધી વસ્તુઓ',
      drawer_clearance: 'ડિસ્કાઉન્ટ ઓફર (શેર)',
      drawer_discount_rules: 'ડિસ્કાઉન્ટ નિયમો',
      drawer_analytics: 'બચત અને કેલેન્ડર',
      drawer_sticker: 'QR સ્ટીકર બનાવો',
      drawer_import: 'એક્સેલ / CSV ઇમ્પોર્ટ',
      drawer_export: 'એક્સેલ રિપોર્ટ / શેર',
      drawer_switch: 'ખાતું બદલો',
      drawer_pro: 'જાહેરાત મુક્ત (Pro)',
      drawer_settings: 'ખાતાની સેટિંગ્સ',
      drawer_rate: 'એપને રેટ કરો',
      drawer_share: 'એપ શેર કરો',
      drawer_help: 'કેવી રીતે વાપરવું',
      stat_soon: 'જલ્દી એક્સપાયર',
      stat_expired: 'એક્સપાયર થયેલ',
      stat_safe: 'તાજું / સુરક્ષિત',
      stat_saved: 'વપરાયેલ / બચત',
      stat_loss: 'કુલ નુકસાન',
      btn_scan: '📷 QR / બારકોડ સ્કેન',
      btn_add: '➕ વસ્તુ ઉમેરો',
      btn_export: '📊 એક્સેલ શેર કરો',
      btn_clearance: '🏷️ સેલ ઓફર',
      btn_analytics: '📅 બચત અને કેલેન્ડર',
      btn_voice_item: '🎤 બોલીને વસ્તુ અને તારીખ ઉમેરો',
      tab_all: 'બધી',
      tab_soon: 'જલ્દી એક્સપાયર',
      tab_expired: 'એક્સપાયર',
      tab_safe: 'સુરક્ષિત',
      tab_history: 'ઇતિહાસ',
      search_ph: 'વસ્તુનું નામ, બારકોડ, કેટેગરી કે બેચ શોધો...',
      search_ph_home: 'વસ્તુનું નામ, બારકોડ કે કેટેગરી શોધો...',
      mnav_items: 'વસ્તુઓ',
      mnav_soon: 'જલ્દી',
      mnav_stickers: 'સ્ટીકર',
      mnav_settings: 'સેટિંગ્સ',
      tab_signup: 'નવું ખાતું',
      tab_login: 'લોગ ઇન',
      sec_all: 'બધી સક્રિય વસ્તુઓ',
      sec_soon: 'જલ્દી એક્સપાયર થનાર',
      sec_expired: 'એક્સપાયર થયેલી વસ્તુઓ',
      sec_safe: 'સુરક્ષિત વસ્તુઓ',
      sec_history: 'પૂર્ણ ઇતિહાસ',
      items_word: 'વસ્તુઓ',
      act_sold: 'વેચાયું',
      act_finished: 'પૂરું થયું',
      act_offer: '🏷️ ઓફર',
      act_share: 'શેર',
      act_edit: 'બદલો',
      act_sticker: 'સ્ટીકર',
      act_delete: 'કાઢી નાખો',
    },
    bn: {
      drawer_items: 'সব জিনিস',
      drawer_clearance: 'ডিসকাউন্ট অফার (শেয়ার)',
      drawer_discount_rules: 'ডিসকাউন্ট নিয়ম',
      drawer_analytics: 'সঞ্চয় ও ক্যালেন্ডার',
      drawer_sticker: 'QR স্টিকার তৈরি',
      drawer_import: 'এক্সেল / CSV ইম্পোর্ট',
      drawer_export: 'এক্সেল রিপোর্ট / শেয়ার',
      drawer_switch: 'অ্যাকাউন্ট বদলান',
      drawer_pro: 'বিজ্ঞাপন বন্ধ করুন (Pro)',
      drawer_settings: 'অ্যাকাউন্ট সেটিংস',
      drawer_rate: 'রেটিং দিন',
      drawer_share: 'অ্যাপ শেয়ার করুন',
      drawer_help: 'কীভাবে কাজ করে',
      stat_soon: 'শীঘ্রই মেয়াদ শেষ',
      stat_expired: 'মেয়াদ শেষ',
      stat_safe: 'তাজা / নিরাপদ',
      stat_saved: 'ব্যবহৃত / সঞ্চয়',
      stat_loss: 'মেয়াদোত্তীর্ণ ক্ষতি',
      btn_scan: '📷 QR / বারকোড স্ক্যান',
      btn_add: '➕ নতুন জিনিস',
      btn_export: '📊 এক্সেল শেয়ার করুন',
      btn_clearance: '🏷️ সেল অফার',
      btn_analytics: '📅 সঞ্চয় ও ক্যালেন্ডার',
      btn_voice_item: '🎤 বলে নাম ও তারিখ দিন',
      tab_all: 'সব',
      tab_soon: 'শীঘ্রই শেষ',
      tab_expired: 'মেয়াদ শেষ',
      tab_safe: 'নিরাপদ',
      tab_history: 'ইতিহাস',
      search_ph: 'নাম, বারকোড, বিভাগ বা ব্যাচ খুঁজুন...',
      search_ph_home: 'নাম, বারকোড বা বিভাগ খুঁজুন...',
      mnav_items: 'জিনিস',
      mnav_soon: 'শীঘ্রই',
      mnav_stickers: 'স্টিকার',
      mnav_settings: 'সেটিংস',
      tab_signup: 'নতুন অ্যাকাউন্ট',
      tab_login: 'লগ ইন',
      sec_all: 'সকল সক্রিয় জিনিস',
      sec_soon: 'শীঘ্রই মেয়াদ শেষ হবে',
      sec_expired: 'মেয়াদোত্তীর্ণ জিনিস',
      sec_safe: 'তাজা ও নিরাপদ জিনিস',
      sec_history: 'সম্পন্ন ইতিহাস',
      items_word: 'টি',
      act_sold: 'বিক্রি হয়েছে',
      act_finished: 'শেষ হয়েছে',
      act_offer: '🏷️ অফার',
      act_share: 'শেয়ার',
      act_edit: 'বদলান',
      act_sticker: 'স্টিকার',
      act_delete: 'মুছুন',
    },
    kn: {
      drawer_items: 'ಎಲ್ಲಾ ವಸ್ತುಗಳು',
      drawer_clearance: 'ರಿಯಾಯಿತಿ ಆಫರ್ (ಹಂಚಿಕೊಳ್ಳಿ)',
      drawer_discount_rules: 'ರಿಯಾಯಿತಿ ನಿಯಮಗಳು',
      drawer_analytics: 'ಉಳಿತಾಯ & ಕ್ಯಾಲೆಂಡರ್',
      drawer_sticker: 'QR ಸ್ಟಿಕ್ಕರ್ ರಚಿಸಿ',
      drawer_import: 'ಎಕ್ಸೆಲ್ / CSV ಆಮದು',
      drawer_export: 'ಎಕ್ಸೆಲ್ ವರದಿ / ಹಂಚಿಕೊಳ್ಳಿ',
      drawer_switch: 'ಖಾತೆ ಬದಲಿಸಿ',
      drawer_pro: 'ಜಾಹೀರಾತು ರಹಿತ (Pro)',
      drawer_settings: 'ಖಾತೆ ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
      drawer_rate: 'ಆ್ಯಪ್ ರೇಟ್ ಮಾಡಿ',
      drawer_share: 'ಆ್ಯಪ್ ಹಂಚಿಕೊಳ್ಳಿ',
      drawer_help: 'ಹೇಗೆ ಬಳಸುವುದು',
      stat_soon: 'ಶೀಘ್ರದಲ್ಲೇ ಮುಗಿಯಲಿದೆ',
      stat_expired: 'ಅವಧಿ ಮುಗಿದಿದೆ',
      stat_safe: 'ತಾಜಾ / ಸುರಕ್ಷಿತ',
      stat_saved: 'ಬಳಸಿದ / ಉಳಿತಾಯ',
      stat_loss: 'ಅವಧಿ ಮುಗಿದ ನಷ್ಟ',
      btn_scan: '📷 QR / ಬಾರ್‌ಕೋಡ್ ಸ್ಕ್ಯಾನ್',
      btn_add: '➕ ವಸ್ತು ಸೇರಿಸಿ',
      btn_export: '📊 ಎಕ್ಸೆಲ್ ಹಂಚಿಕೊಳ್ಳಿ',
      btn_clearance: '🏷️ ರಿಯಾಯಿತಿ ಆಫರ್',
      btn_analytics: '📅 ಉಳಿತಾಯ & ಕ್ಯಾಲೆಂಡರ್',
      btn_voice_item: '🎤 ಮಾತನಾಡಿ ವಿವರ ಸೇರಿಸಿ',
      tab_all: 'ಎಲ್ಲಾ',
      tab_soon: 'ಶೀಘ್ರದಲ್ಲೇ',
      tab_expired: 'ಮುಗಿದಿದೆ',
      tab_safe: 'ಸುರಕ್ಷಿತ',
      tab_history: 'ಇತಿಹಾಸ',
      search_ph: 'ವಸ್ತು ಹೆಸರು, ಬಾರ್‌ಕೋಡ್, ವರ್ಗ ಅಥವಾ ಬ್ಯಾಚ್ ಹುಡುಕಿ...',
      search_ph_home: 'ವಸ್ತು ಹೆಸರು, ಬಾರ್‌ಕೋಡ್ ಅಥವಾ ವರ್ಗ ಹುಡುಕಿ...',
      mnav_items: 'ವಸ್ತುಗಳು',
      mnav_soon: 'ಶೀಘ್ರ',
      mnav_stickers: 'ಸ್ಟಿಕ್ಕರ್',
      mnav_settings: 'ಸೆಟ್ಟಿಂಗ್ಸ್',
      tab_signup: 'ಹೊಸ ಖಾತೆ',
      tab_login: 'ಲಾಗಿನ್',
      sec_all: 'ಎಲ್ಲಾ ಸಕ್ರಿಯ ವಸ್ತುಗಳು',
      sec_soon: 'ಶೀಘ್ರದಲ್ಲಿ ಅವಧಿ ಮುಗಿಯುವವು',
      sec_expired: 'ಅವಧಿ ಮುಗಿದ ವಸ್ತುಗಳು',
      sec_safe: 'ಸುರಕ್ಷಿತ ವಸ್ತುಗಳು',
      sec_history: 'ಪೂರ್ಣಗೊಂಡ ಇತಿಹಾಸ',
      items_word: 'ವಸ್ತುಗಳು',
      act_sold: 'ಮಾರಾಟವಾಗಿದೆ',
      act_finished: 'ಮುಗಿದಿದೆ',
      act_offer: '🏷️ ಆಫರ್',
      act_share: 'ಹಂಚು',
      act_edit: 'ತಿದ್ದು',
      act_sticker: 'ಸ್ಟಿಕ್ಕರ್',
      act_delete: 'ಅಳಿಸು',
    },
    ml: {
      drawer_items: 'എല്ലാ സാധനങ്ങളും',
      drawer_clearance: 'ഡിസ്‌കൗണ്ട് ഓഫറുകൾ',
      drawer_discount_rules: 'ഡിസ്‌കൗണ്ട് നിയമങ്ങൾ',
      drawer_analytics: 'സമ്പാദ്യം & കലണ്ടർ',
      drawer_sticker: 'QR സ്റ്റിക്കർ നിർമ്മിക്കുക',
      drawer_import: 'എക്സൽ / CSV ഇമ്പോർട്ട്',
      drawer_export: 'എക്സൽ റിപ്പോർട്ട് / ഷെയർ',
      drawer_switch: 'അക്കൗണ്ട് മാറ്റുക',
      drawer_pro: 'പരസ്യങ്ങൾ നീക്കുക (Pro)',
      drawer_settings: 'അക്കൗണ്ട് സെറ്റിംഗ്സ്',
      drawer_rate: 'റേറ്റ് ചെയ്യുക',
      drawer_share: 'ആപ്പ് ഷെയർ ചെയ്യുക',
      drawer_help: 'സഹായം / ഉപയോഗം',
      stat_soon: 'ഉടൻ കാലാവധി കഴിയും',
      stat_expired: 'കാലാവധി കഴിഞ്ഞവ',
      stat_safe: 'സുരക്ഷിതം',
      stat_saved: 'ഉപയോഗിച്ചത് / ലാഭം',
      stat_loss: 'കാലാവധി നഷ്ടം',
      btn_scan: '📷 QR / ബാർകോഡ് സ്കാൻ',
      btn_add: '➕ സാധനം ചേർക്കുക',
      btn_export: '📊 എക്സൽ ഷെയർ',
      btn_clearance: '🏷️ ഓഫറുകൾ',
      btn_analytics: '📅 സമ്പാദ്യം & കലണ്ടർ',
      btn_voice_item: '🎤 സംസാരിച്ച് ചേർക്കുക',
      tab_all: 'എല്ലാം',
      tab_soon: 'ഉടൻ',
      tab_expired: 'കഴിഞ്ഞവ',
      tab_safe: 'സുരക്ഷിതം',
      tab_history: 'ചരിത്രം',
      search_ph: 'പേര്, ബാർകോഡ്, വിഭാഗം അല്ലെങ്കിൽ ബാച്ച് തിരയുക...',
      search_ph_home: 'പേര്, ബാർകോഡ് അല്ലെങ്കിൽ വിഭാഗം തിരയുക...',
      mnav_items: 'സാധനങ്ങൾ',
      mnav_soon: 'ഉടൻ',
      mnav_stickers: 'സ്റ്റിക്കർ',
      mnav_settings: 'സെറ്റിംഗ്സ്',
      tab_signup: 'പുതിയ അക്കൗണ്ട്',
      tab_login: 'ലോഗിൻ',
      sec_all: 'എല്ലാ സജീവ സാധനങ്ങളും',
      sec_soon: 'ഉടൻ കാലാവധി കഴിയുന്നവ',
      sec_expired: 'കാലാവധി കഴിഞ്ഞവ',
      sec_safe: 'സുരക്ഷിതമായ സാധനങ്ങൾ',
      sec_history: 'പൂർത്തിയായ ചരിത്രം',
      items_word: 'എണ്ണം',
      act_sold: 'വിറ്റു',
      act_finished: 'തീർന്നു',
      act_offer: '🏷️ ഓഫർ',
      act_share: 'ഷെയർ',
      act_edit: 'മാറ്റുക',
      act_sticker: 'സ്റ്റിക്കർ',
      act_delete: 'നീക്കുക',
    },
    pa: {
      drawer_items: 'ਸਾਰੀਆਂ ਚੀਜ਼ਾਂ',
      drawer_clearance: 'ਡਿਸਕਾਊਂਟ ਆਫਰ (ਸ਼ੇਅਰ)',
      drawer_discount_rules: 'ਡਿਸਕਾਊਂਟ ਨਿਯਮ',
      drawer_analytics: 'ਬੱਚਤ ਅਤੇ ਕੈਲੰਡਰ',
      drawer_sticker: 'QR ਸਟਿੱਕਰ ਬਣਾਓ',
      drawer_import: 'ਐਕਸਲ / CSV ਇੰਪੋਰਟ',
      drawer_export: 'ਐਕਸਲ ਰਿਪੋਰਟ / ਸ਼ੇਅਰ',
      drawer_switch: 'ਖਾਤਾ ਬਦਲੋ',
      drawer_pro: 'ਐਡ-ਫ੍ਰੀ (Pro)',
      drawer_settings: 'ਖਾਤਾ ਸੈਟਿੰਗਾਂ',
      drawer_rate: 'ਐਪ ਨੂੰ ਰੇਟ ਕਰੋ',
      drawer_share: 'ਐਪ ਸ਼ੇਅਰ ਕਰੋ',
      drawer_help: 'ਮਦਦ / ਕਿਵੇਂ ਚਲਾਉਣਾ ਹੈ',
      stat_soon: 'ਜਲਦੀ ਐਕਸਪਾਇਰ',
      stat_expired: 'ਐਕਸਪਾਇਰ ਹੋ ਚੁੱਕੇ',
      stat_safe: 'ਤਾਜ਼ਾ / ਸੁਰੱਖਿਅਤ',
      stat_saved: 'ਵਰਤਿਆ / ਬੱਚਤ',
      stat_loss: 'ਕੁੱਲ ਨੁਕਸਾਨ',
      btn_scan: '📷 QR / ਬਾਰਕੋਡ ਸਕੈਨ',
      btn_add: '➕ ਨਵੀਂ ਚੀਜ਼',
      btn_export: '📊 ਐਕਸਲ ਸ਼ੇਅਰ ਕਰੋ',
      btn_clearance: '🏷️ ਸੇਲ ਆਫਰ',
      btn_analytics: '📅 ਬੱਚਤ ਅਤੇ ਕੈਲੰਡਰ',
      btn_voice_item: '🎤 ਬੋਲ ਕੇ ਨਾਮ ਅਤੇ ਤਾਰੀਖ ਪਾਓ',
      tab_all: 'ਸਾਰੇ',
      tab_soon: 'ਜਲਦੀ ਐਕਸਪਾਇਰ',
      tab_expired: 'ਐਕਸਪਾਇਰ',
      tab_safe: 'ਸੁਰੱਖਿਅਤ',
      tab_history: 'ਹਿਸਟਰੀ',
      search_ph: 'ਨਾਮ, ਬਾਰਕੋਡ, ਸ਼੍ਰੇਣੀ ਜਾਂ ਬੈਚ ਲੱਭੋ...',
      search_ph_home: 'ਨਾਮ, ਬਾਰਕੋਡ ਜਾਂ ਸ਼੍ਰੇਣੀ ਲੱਭੋ...',
      mnav_items: 'ਚੀਜ਼ਾਂ',
      mnav_soon: 'ਜਲਦੀ',
      mnav_stickers: 'ਸਟਿੱਕਰ',
      mnav_settings: 'ਸੈਟਿੰਗਾਂ',
      tab_signup: 'ਨਵਾਂ ਖਾਤਾ',
      tab_login: 'ਲੌਗ ਇਨ',
      sec_all: 'ਸਾਰੀਆਂ ਸਰਗਰਮ ਚੀਜ਼ਾਂ',
      sec_soon: 'ਜਲਦੀ ਐਕਸਪਾਇਰ ਹੋਣ ਵਾਲੀਆਂ',
      sec_expired: 'ਐਕਸਪਾਇਰ ਹੋਈਆਂ ਚੀਜ਼ਾਂ',
      sec_safe: 'ਸੁਰੱਖਿਅਤ ਚੀਜ਼ਾਂ',
      sec_history: 'ਪੂਰੀ ਹਿਸਟਰੀ',
      items_word: 'ਚੀਜ਼ਾਂ',
      act_sold: 'ਵਿਕ ਗਿਆ',
      act_finished: 'ਖਤਮ ਹੋਇਆ',
      act_offer: '🏷️ ਆਫਰ',
      act_share: 'ਸ਼ੇਅਰ',
      act_edit: 'ਬਦਲੋ',
      act_sticker: 'ਸਟਿੱਕਰ',
      act_delete: 'ਹਟਾਓ',
    },
  };

  function applyTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'light';
    localStorage.setItem('shelfguard_theme_v1', currentTheme);
    document.documentElement.classList.toggle('theme-dark', currentTheme === 'dark');
    const isDark = currentTheme === 'dark';
    if ($('btnThemeToggle')) $('btnThemeToggle').textContent = isDark ? '☀️' : '🌙';
    if ($('drawerThemeIcon')) $('drawerThemeIcon').textContent = isDark ? '☀️' : '🌙';
    if ($('drawerThemeLabel')) {
      $('drawerThemeLabel').textContent =
        currentLang === 'hi' ? (isDark ? 'लाइट मोड' : 'डार्क मोड') : isDark ? 'Light Mode' : 'Dark Mode';
    }
  }

  function applyLanguage(lang) {
    currentLang = LANG_META[lang] ? lang : 'en';
    localStorage.setItem('shelfguard_lang_v1', currentLang);
    const dict = I18N_UI[currentLang] || I18N_UI.en;
    const meta = LANG_META[currentLang] || LANG_META.en;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.dataset.i18n;
      if (dict[k]) el.textContent = dict[k];
    });
    const setText = (id, key) => { if ($(id) && dict[key]) $(id).textContent = dict[key]; };
    const setSel = (sel, key) => {
      const el = document.querySelector(sel);
      if (el && dict[key]) el.textContent = dict[key];
    };
    setSel('.stat-soon .stat-label', 'stat_soon');
    setSel('.stat-expired .stat-label', 'stat_expired');
    setSel('.stat-safe .stat-label', 'stat_safe');
    setSel('.stat-saved .stat-label', 'stat_saved');
    setSel('.stat-loss .stat-label', 'stat_loss');
    setSel('.tab-btn[data-filter="all"]', 'tab_all');
    setSel('.tab-btn[data-filter="soon"]', 'tab_soon');
    setSel('.tab-btn[data-filter="expired"]', 'tab_expired');
    setSel('.tab-btn[data-filter="safe"]', 'tab_safe');
    setSel('.tab-btn[data-filter="history"]', 'tab_history');
    setSel('#mnavAll span:last-child', 'mnav_items');
    setSel('#mnavSoon span:last-child', 'mnav_soon');
    setSel('#mnavSticker span:last-child', 'mnav_stickers');
    setSel('#mnavSettings span:last-child', 'mnav_settings');
    setText('btnOpenScanner', 'btn_scan');
    setText('btnOpenAdd', 'btn_add');
    setText('btnOpenExport', 'btn_export');
    setText('btnBannerClearance', 'btn_clearance');
    setText('btnOpenAnalytics', 'btn_analytics');
    setText('btnVoiceFillItem', 'btn_voice_item');
    setText('tabSignup', 'tab_signup');
    setText('tabLogin', 'tab_login');
    if ($('searchInput')) {
      $('searchInput').placeholder = isShopAccount()
        ? (dict.search_ph || I18N_UI.en.search_ph)
        : (dict.search_ph_home || dict.search_ph || I18N_UI.en.search_ph_home);
    }
    if ($('langToggleLabel')) $('langToggleLabel').textContent = meta.short;
    if ($('drawerLangLabel')) {
      $('drawerLangLabel').textContent = `Language: ${meta.native} (${meta.label})`;
    }
    document.querySelectorAll('#languageOptionsGrid [data-lang-choice]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.langChoice === currentLang);
    });
    renderHelpModalContent();
    applyTheme(currentTheme);
    render();
  }

  /** Normalize Indian Unicode script digits (0x0966..0x0D6F blocks) to ASCII 0-9. */
  function normalizeIndicDigits(str) {
    const digitScripts = [0x0966, 0x09E6, 0x0A66, 0x0AE6, 0x0B66, 0x0BE6, 0x0C66, 0x0CE6, 0x0D66];
    return String(str || '').replace(/[\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\u0b66-\u0b6f\u0be6-\u0bef\u0c66-\u0c6f\u0ce6-\u0cef\u0d66-\u0d6f]/g, (ch) => {
      const code = ch.charCodeAt(0);
      for (const base of digitScripts) {
        if (code >= base && code <= base + 9) return String(code - base);
      }
      return ch;
    });
  }

  /** Transliterate all 9 Indian Unicode script blocks (Devanagari..Malayalam) into phonetic Latin. */
  function indicToLatin(str) {
    const SCRIPTS = [0x0900, 0x0980, 0x0A00, 0x0A80, 0x0B00, 0x0B80, 0x0C00, 0x0C80, 0x0D00];
    const IND_VOWELS = {
      0x05: 'a', 0x06: 'a', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0A: 'u', 0x0B: 'ri',
      0x0D: 'e', 0x0E: 'e', 0x0F: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au',
    };
    const CONSONANTS = {
      0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'ng',
      0x1A: 'ch', 0x1B: 'chh', 0x1C: 'j', 0x1D: 'jh', 0x1E: 'ny',
      0x1F: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n',
      0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n',
      0x2A: 'p', 0x2B: 'f', 0x2C: 'b', 0x2D: 'bh', 0x2E: 'm',
      0x2F: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'l', 0x35: 'v',
      0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
      0x58: 'q', 0x59: 'kh', 0x5A: 'g', 0x5B: 'z', 0x5C: 'r', 0x5D: 'rh', 0x5E: 'f', 0x5F: 'y',
    };
    const MATRAS = {
      0x3E: 'a', 0x3F: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri', 0x44: 'ri',
      0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4A: 'o', 0x4B: 'o', 0x4C: 'au',
    };
    const NUKTA_MAP = { j: 'z', d: 'r', dh: 'rh', p: 'f', b: 'f' };

    const chars = Array.from(normalizeIndicDigits(str));
    let out = '';
    let pendingSchwa = false;

    const flushSchwa = (keep) => {
      if (pendingSchwa) {
        if (keep) out += 'a';
        pendingSchwa = false;
      }
    };

    for (let i = 0; i < chars.length; i++) {
      const code = chars[i].charCodeAt(0);
      let base = -1;
      for (const b of SCRIPTS) {
        if (code >= b && code <= b + 0x7F) { base = b; break; }
      }
      if (base === -1) {
        flushSchwa(false);
        out += chars[i].toLowerCase();
        continue;
      }
      const off = code - base;
      if (CONSONANTS[off]) {
        flushSchwa(true);
        out += CONSONANTS[off];
        pendingSchwa = true;
      } else if (off === 0x3C) {
        // Nukta modifies preceding consonant without adding schwa
        for (const [k, v] of Object.entries(NUKTA_MAP)) {
          if (out.endsWith(k)) {
            out = out.slice(0, -k.length) + v;
            break;
          }
        }
      } else if (off === 0x4D) {
        pendingSchwa = false; // Virama / halant suppresses inherent vowel
      } else if (MATRAS[off]) {
        pendingSchwa = false;
        out += MATRAS[off];
      } else if (IND_VOWELS[off]) {
        flushSchwa(false);
        out += IND_VOWELS[off];
      } else if (off === 0x01 || off === 0x02 || off === 0x70) {
        flushSchwa(false);
        out += 'n';
      } else if (off === 0x71) {
        pendingSchwa = false; // Gurmukhi addak
      } else if (off === 0x03) {
        flushSchwa(false);
      } else {
        flushSchwa(false);
      }
    }
    flushSchwa(false);
    return out;
  }

  /** Fold common Indian/English phonetic variations into a comparable skeleton. */
  function phoneticSkeleton(word) {
    let w = indicToLatin(word)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    if (!w) return '';
    w = w
      .replace(/ph/g, 'f')
      .replace(/ks|x/g, 'x')
      .replace(/ck|qu|q/g, 'k')
      .replace(/c(?=[aouklrt])/g, 'k')
      .replace(/c(?=[eiy])/g, 's')
      .replace(/v/g, 'w')
      .replace(/z/g, 'j')
      .replace(/sh/g, 's')
      .replace(/bh/g, 'b')
      .replace(/dh/g, 'd')
      .replace(/gh/g, 'g')
      .replace(/kh/g, 'k')
      .replace(/th/g, 't')
      .replace(/([a-z])\1+/g, '$1')
      .replace(/oyal|ayil|oy|oi/g, 'oil')
      .replace(/ea|iya|ia/g, 'ia')
      .replace(/ee|ii|iy/g, 'i')
      .replace(/oo|ou/g, 'u')
      .replace(/ai|ae|ei|ey/g, 'e');
    return w;
  }

  function editDistanceBounded(a, b, maxDist) {
    if (a === b) return 0;
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    let prev = Array.from({ length: lb + 1 }, (_, j) => j);
    for (let i = 1; i <= la; i++) {
      const curr = [i];
      let rowMin = i;
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        curr.push(val);
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
      prev = curr;
    }
    return prev[lb];
  }

  const SEARCH_SYNONYM_GROUPS = [
    ['oil', 'tel', 'तेल', 'నూనె', 'எண்ணெய்', 'तेल', 'તેલ', 'তেল', 'ಎಣ್ಣೆ', 'എണ്ണ', 'ਤੇਲ', 'aayil', 'oilu'],
    ['mustard', 'sarson', 'sarso', 'rai', 'सरसों', 'सरसो', 'राई', 'ఆవాలు', 'கடுகு', 'मोहरी', 'રાઈ', 'সরিষা', 'ಸಾಸಿವೆ', 'കടുക്', 'ਸਰ੍ਹੋਂ'],
    ['coconut', 'nariyal', 'नारियल', 'కొబ్బరి', 'தேங்காய்', 'खोबरे', 'નાળિયેર', 'নারকেল', 'ತೆಂಗಿನಕಾಯಿ', 'തേങ്ങ', 'ਨਾਰੀਅਲ'],
    ['milk', 'doodh', 'dudh', 'दूध', 'పాలు', 'பால்', 'दुध', 'દૂધ', 'দুধ', 'ಹಾಲು', 'പാൽ', 'ਦੁੱਧ', 'paal', 'palu'],
    ['curd', 'dahi', 'yogurt', 'yoghurt', 'दही', 'పెరుగు', 'தயிர்', 'दही', 'દહીં', 'দই', 'ಮೊಸರು', 'തൈര്', 'ਦਹੀਂ'],
    ['ghee', 'tuup', 'ghrita', 'घी', 'నెయ్యి', 'நெய்', 'तूप', 'ઘી', 'ঘি', 'ತುಪ್ಪ', 'നെയ്യ്', 'ਘਿਓ'],
    ['butter', 'makhan', 'makkhan', 'मक्खन', 'माखन', 'వెண்ணெய்', 'வெண்ணெய்', 'लोणी', 'માખણ', 'মাখন', 'ಬೆಣ್ಣೆ', 'വെണ്ണ', 'ਮੱਖਣ'],
    ['paneer', 'panir', 'cheese', 'पनीर', 'పనీర్', 'பன்னீர்', 'पनीर', 'પનીર', 'পনির', 'ಪನೀರ್', 'പനീർ', 'ਪਨੀਰ'],
    ['rice', 'chawal', 'chaval', 'चावल', 'బియ్యం', 'బియ్యము', 'அரிசி', 'तांदूळ', 'चोखा', 'ચોખા', 'চাল', 'ಅಕ್ಕಿ', 'അരി', 'ਚੌਲ', 'chokha'],
    ['flour', 'atta', 'aata', 'maida', 'gehun', 'wheat', 'आटा', 'मैदा', 'गेहूं', 'పిండి', 'గోధుమ', 'மாவு', 'कणीक', 'લોટ', 'আটা', 'ময়দা', 'ಹಿಟ್ಟು', 'മാവ്', 'ਆਟਾ'],
    ['sugar', 'cheeni', 'chini', 'shakkar', 'चीनी', 'शक्कर', 'చక్కెర', 'పంచదార', 'சர்க்கரை', 'साखर', 'ખાંડ', 'চিনি', 'ಸಕ್ಕರೆ', 'പഞ്ചസാര', 'ਖੰਡ'],
    ['salt', 'namak', 'नमक', 'ఉప్పు', 'உப்பு', 'मीठ', 'મીઠું', 'নুন', 'লবণ', 'ಉಪ್ಪು', 'ഉപ്പ്', 'ਨਮਕ'],
    ['bread', 'pav', 'roti', 'ब्रेड', 'पाव', 'రోటీ', 'రొట్టె', 'ரொட்டி', 'पाव', 'બ્રેડ', 'পাউরুটি', 'ಬ್ರೆಡ್', 'ബ്രെഡ്', 'ਬ੍ਰੈੱਡ'],
    ['biscuit', 'biscuits', 'cookie', 'cookies', 'बिस्कुट', 'बिस्किट', 'బిస్కెట్', 'பிஸ்கட்', 'બિસ્કિટ', 'বিস্কুট', 'ಬಿಸ್ಕತ್', 'ബിസ്കറ്റ്', 'ਬਿਸਕੁਟ'],
    ['tea', 'chai', 'चाय', 'టీ', 'தேநீர்', 'चहा', 'ચા', 'চা', 'ಚಹಾ', 'ചായ', 'ਚਾਹ'],
    ['coffee', 'kafi', 'कॉफी', 'కాఫీ', 'காபி', 'कॉफी', 'કોફી', 'কফি', 'ಕಾಫಿ', 'കാപ്പി', 'ਕੌਫੀ'],
    ['dal', 'daal', 'lentil', 'pulses', 'दाल', 'పప్పు', 'பருப்பு', 'डाळ', 'દાળ', 'ডাল', 'ಬೇಳೆ', 'പരിപ്പ്', 'ਦਾਲ'],
    ['spice', 'spices', 'masala', 'मसाला', 'मसाले', 'మసాలా', 'மசாலா', 'मिरची', 'મસાલા', 'মশলা', 'ಮಸಾಲೆ', 'മസാല', 'ਮਸਾਲਾ'],
    ['turmeric', 'haldi', 'हल्दी', 'పసుపు', 'மஞ்சள்', 'हळद', 'હળદર', 'হলুদ', 'ಅರಿಶಿನ', 'മഞ്ഞൾ', 'ਹਲਦੀ'],
    ['chilli', 'mirch', 'mirchi', 'मिर्च', 'मिर्ची', 'మిరప', 'మిర్చి', 'மிளகாய்', 'मिरची', 'મરચું', 'লঙ্কা', 'ಮೆಣಸಿನಕಾಯಿ', 'മുളക്', 'ਮਿਰਚ'],
    ['medicine', 'medicines', 'med', 'tablet', 'tablets', 'pill', 'pills', 'dawai', 'dawa', 'दवाई', 'दवा', 'गोली', 'गोलियां', 'औषध', 'మందు', 'మందులు', 'మాత్ర', 'மருந்து', 'மாத்திரை', 'દવા', 'ગોળી', 'ওষুধ', 'ಔಷಧಿ', 'മരുന്ന്', 'ਦਵਾਈ', 'ਗੋਲੀ'],
    ['syrup', 'tonic', 'सिरप', 'टॉनिक', 'సిరప్', 'சிரப்', 'સિરપ', 'সিরাপ', 'ಸಿರಪ್', 'സിറപ്പ്', 'ਸਿਰਪ'],
    ['soap', 'sabun', 'साबुन', 'సబ్బు', 'சோப்பு', 'साबण', 'સાબુ', 'সাবান', 'ಸಾಬೂನು', 'സോപ്പ്', 'ਸਾਬਣ'],
    ['shampoo', 'शैंपू', 'शैम्पू', 'షాంపూ', 'ஷாம்பு', 'શેમ્પૂ', 'শ্যাম্পু', 'ಶಾಂಪೂ', 'ഷാംപൂ', 'ਸ਼ੈਂਪੂ'],
    ['toothpaste', 'paste', 'manjan', 'टूथपेस्ट', 'मंजन', 'पेस्ट', 'పేస్ట్', 'பற்பசை', 'पेस्ट', 'ટૂથપેસ્ટ', 'টুথপেস্ট', 'ಪೇಸ್ಟ್', 'പേസ്റ്റ്', 'ਟੂਥਪੇਸਟ'],
    ['wax', 'vaiks', 'वैक्स', 'वॅक्स', 'వ్యాక్స్', 'வேக்ஸ்', 'વેક્સ', 'ভ্যাক্স', 'ವ್ಯಾಕ್ಸ್', 'വാക്സ്', 'ਵੈਕਸ'],
    ['water', 'pani', 'paani', 'पानी', 'నీళ్ళు', 'నీరు', 'தண்ணீர்', 'પાણી', 'জল', 'ನೀರು', 'വെള്ളം', 'ਪਾਣੀ'],
    ['juice', 'ras', 'जूस', 'रस', 'జ్యూస్', 'ஜூஸ்', 'જ્યુસ', 'জুস', 'ಜ್ಯೂಸ್', 'ജ്യൂസ്', 'ਜੂਸ'],
    ['onion', 'pyaz', 'pyaaz', 'kanda', 'प्याज', 'कांदा', 'ఉల్లిపాయ', 'வெங்காயம்', 'ડુંગળી', 'পেঁয়াজ', 'ಈರುಳ್ಳಿ', 'ഉള്ളി', 'ਪਿਆਜ਼'],
    ['potato', 'aloo', 'alu', 'batata', 'आलू', 'बटाटा', 'బంగాళాదుంప', 'உருளைக்கிழங்கு', 'બટાકા', 'আলু', 'ಆಲೂಗಡ್ಡೆ', 'ഉരുളക്കിഴങ്ങ്', 'ਆਲੂ'],
    ['tomato', 'tamatar', 'टमाटर', 'టమాటా', 'தக்காளி', 'ટોમેટા', 'টমেটো', 'ಟೊಮೆಟೊ', 'തക്കാളി', 'ਟਮਾਟਰ'],
    ['egg', 'eggs', 'anda', 'ande', 'अंडा', 'अंडे', 'గుడ్డు', 'గుడ్లు', 'முட்டை', 'ઈંડા', 'ডিম', 'ಮೊಟ್ಟೆ', 'മുട്ട', 'ਆਂਡਾ'],
    ['detergent', 'surf', 'washing', 'सर्फ', 'डिटर्जेंट', 'డిటర్జెంట్', 'சர்ப்', 'ડિટર્જન્ટ', 'ডিটারজেন্ট', 'ಡಿಟರ್ಜೆಂಟ್', 'ഡിറ്റർജന്റ്', 'ਸਰਫ਼'],
  ];

  const SEARCH_SYNONYM_INDEX = (() => {
    const idx = new Map();
    SEARCH_SYNONYM_GROUPS.forEach((group, groupId) => {
      for (const word of group) {
        for (const variant of [word.toLowerCase(), phoneticSkeleton(word)]) {
          if (!variant) continue;
          if (!idx.has(variant)) idx.set(variant, new Set());
          idx.get(variant).add(groupId);
        }
      }
    });
    return idx;
  })();

  const SEARCH_STOP_WORDS = new Set([
    'a', 'an', 'the', 'of', 'for', 'and', 'or', 'ka', 'ki', 'ke', 'ko', 'se', 'me', 'wala', 'wali',
    'search', 'find', 'show', 'filter', 'check', 'get', 'list',
    'का', 'की', 'के', 'को', 'से', 'में', 'वाला', 'वाली', 'खोजो', 'दिखाओ', 'ढूंढो', 'बताओ', 'सर्च',
    'వెతకండి', 'చూపించు', 'தேடு', 'காட்டு', 'शोधा', 'दाखवा', 'શોધો', 'બતાવો', 'খুঁজুন', 'দেখান',
    'ಹುಡುಕಿ', 'ತೋರಿಸಿ', 'തിരയുക', 'കാണിക്കുക', 'ਲੱਭੋ', 'ਦਿਖਾਓ',
  ]);

  function cleanVoiceSearchQuery(raw) {
    let text = normalizeIndicDigits(raw)
      .replace(/[₹"'`.,;:!?()[\]{}]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return '';

    // Collapse repeated consecutive words/phrases (e.g., "wax wax" -> "wax", "beard oil beard oil" -> "beard oil")
    for (let pass = 0; pass < 3; pass++) {
      const next = text
        .replace(/\b([^\s]+(?:\s+[^\s]+){0,2})\s+\1\b/gi, '$1')
        .replace(/(\S+(?:\s+\S+){0,2})\s+\1(?=\s|$)/gu, '$1');
      if (next === text) break;
      text = next;
    }

    const parts = text.split(/\s+/).filter(Boolean);
    const filtered = parts.filter((w) => !SEARCH_STOP_WORDS.has(w.toLowerCase()));
    const kept = filtered.length > 0 ? filtered : parts;

    // Deduplicate repeated tokens while keeping spoken word order
    const seen = new Set();
    const unique = [];
    for (const w of kept) {
      const key = w.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(w);
    }
    return unique.join(' ').trim();
  }

  function tokenizeSearchField(text) {
    return normalizeIndicDigits(text)
      .toLowerCase()
      .split(/[\s\-_\/,|.;:()]+/)
      .map((t) => t.trim())
      .filter(Boolean);
  }

  function getSynonymGroupsForToken(rawToken, skeleton) {
    const out = new Set();
    for (const k of [rawToken.toLowerCase(), skeleton]) {
      const hit = SEARCH_SYNONYM_INDEX.get(k);
      if (hit) hit.forEach((id) => out.add(id));
    }
    return out;
  }

  function smartTokenMatchScore(qtRaw, qtSkel, qtSyns, hayEntries, hayNoSpace, isBarcodeQuery) {
    let best = 0;
    const ql = qtRaw.toLowerCase();

    for (const h of hayEntries) {
      if (h.raw === ql) { best = Math.max(best, 100); continue; }
      if (h.raw.startsWith(ql) || (ql.length >= 3 && h.raw.includes(ql))) {
        best = Math.max(best, h.raw.startsWith(ql) ? 85 : 70);
        continue;
      }
      // Cross-language synonym group hit (e.g. तेल / నూనె / oil)
      if (qtSyns.size > 0) {
        for (const id of qtSyns) {
          if (h.syns.has(id)) {
            best = Math.max(best, 80);
            break;
          }
        }
      }
      if (!qtSkel || !h.skel) continue;
      if (h.skel === qtSkel) {
        best = Math.max(best, 78);
        continue;
      }
      if (qtSkel.length >= 3 && (h.skel.startsWith(qtSkel) || qtSkel.startsWith(h.skel) && h.skel.length >= 4)) {
        best = Math.max(best, 65);
        continue;
      }
      if (qtSkel.length >= 3 && h.skel.length >= 3) {
        const sameAnchor = h.skel[0] === qtSkel[0];
        const maxDist = qtSkel.length >= 7 ? 2 : 1;
        const allowShort = qtSkel.length >= 4 || (sameAnchor && h.skel[h.skel.length - 1] === qtSkel[qtSkel.length - 1]);
        if (sameAnchor && allowShort && editDistanceBounded(qtSkel, h.skel, maxDist) <= maxDist) {
          best = Math.max(best, 55);
        }
      }
    }

    if (best === 0 && !isBarcodeQuery && qtSkel.length >= 3 && hayNoSpace.includes(qtSkel)) {
      best = 60;
    }
    return best;
  }

  function smartSearchScore(item, query) {
    const cleaned = cleanVoiceSearchQuery(query);
    if (!cleaned) return 1;

    const hayRaw = `${item.name || ''} ${item.category || ''} ${item.code || ''} ${item.batch || ''} ${item.rack || ''}`.toLowerCase();
    const qLower = cleaned.toLowerCase();

    // Direct phrase match is top tier
    if (String(item.name || '').toLowerCase() === qLower) return 1000;
    if (hayRaw.includes(qLower)) return String(item.name || '').toLowerCase().includes(qLower) ? 900 : 750;

    const qTokens = tokenizeSearchField(cleaned);
    if (qTokens.length === 0) return 0;

    const hayEntries = tokenizeSearchField(hayRaw).map((raw) => {
      const skel = phoneticSkeleton(raw);
      return { raw, skel, syns: getSynonymGroupsForToken(raw, skel) };
    });
    const hayNoSpace = phoneticSkeleton(hayRaw.replace(/\s+/g, ''));

    let matchedCount = 0;
    let totalScore = 0;
    for (const qt of qTokens) {
      const skel = phoneticSkeleton(qt);
      const syns = getSynonymGroupsForToken(qt, skel);
      const isBarcode = /^\d+$/.test(qt);
      const s = smartTokenMatchScore(qt, skel, syns, hayEntries, hayNoSpace, isBarcode);
      if (s > 0) {
        matchedCount++;
        totalScore += s;
      }
    }

    // Require all meaningful query tokens to match cleanly (e.g. "beard oil" -> Beardo Oil, not Mustard Oil)
    if (matchedCount === qTokens.length) {
      return 500 + Math.round(totalScore / qTokens.length);
    }
    return 0;
  }

  function parseVoiceItemSpeech(transcript, refDate = todayLocal()) {
    const raw = String(transcript || '').trim();
    const out = { name: '', expiryDate: '', price: '', qty: '', unit: 'pcs' };
    if (!raw) return out;

    // 0. Normalize ALL Indian Unicode script digits -> 0-9
    let work = normalizeIndicDigits(raw);

    work = work
      .replace(/₹\s*/g, '₹ ')
      .replace(/\/-/g, ' ')
      .replace(/[,;:!?]+/g, ' ')
      .replace(/([^\d])\./g, '$1 ')
      .replace(/(\D)\.(\s|$)/g, '$1 ')
      .replace(/(\d)(?!(?:st|nd|rd|th)(?=\s|$|[.,]))([A-Za-z\u0900-\u0D7F])/gi, '$1 $2')
      .replace(/([A-Za-z\u0900-\u0D7F])(\d)/gi, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();

    // Multilingual token normalization across Hindi, Telugu, Tamil, Marathi, Gujarati, Bengali, Kannada, Malayalam, Punjabi & Romanized
    const tokenMap = [
      // Month names -> English
      ['जनवरी|जानेवारी|జనవరి|జనవరిలో|ஜனவரி|જાન્યુઆરી|জানুয়ারি|জানুয়ারী|ಜನವರಿ|ജനുവരി|ਜਨਵਰੀ|janwari|janvari|janavari', 'january'],
      ['फ़रवरी|फरवरी|फेब्रुवारी|ఫిబ్రవరి|ఫెబ్రవరి|பிப்ரவரி|ફેબ્રુઆરી|ফেব্রুয়ারি|ফেব্রুয়ারী|ಫೆಬ್ರವರಿ|ഫെബ്രുവരി|ਫਰਵਰੀ|farwari|farvari|february|febuary|phibrawari', 'february'],
      ['मार्च|మార్చి|மார்ச்|માર્ચ|মার্চ|ಮಾರ್ಚ್|മാർച്ച്|ਮਾਰਚ|maarch', 'march'],
      ['अप्रैल|एप्रिल|ఏప్రిల్|ஏப்ரல்|એપ્રિલ|এপ্রিল|ಏಪ್ರಿಲ್|ഏപ്രിൽ|ਅਪ੍ਰੈਲ|aprail|april|eprial', 'april'],
      ['मई|मे|మే|மே|મે|মে|ಮೇ|മെയ്|ਮਈ|mai', 'may'],
      ['जून|జూన్|ஜூன்|જૂન|জুন|ಜೂನ್|ജൂൺ|ਜੂਨ|joon', 'june'],
      ['जुलाई|जुलै|జులై|జూలై|ஜூலை|જુલાઈ|জুলাই|ಜುಲೈ|ജൂലൈ|ਜੁਲਾਈ|julai', 'july'],
      ['अगस्त|ऑगस्ट|ఆగస్టు|ஆகஸ்ட்|ઓગસ્ટ|আগস্ট|ಆಗಸ್ಟ್|ഓഗസ്റ്റ്|ਅਗਸਤ|agast', 'august'],
      ['सितंबर|सितम्बर|सप्टेंबर|సెప్టెంబర్|செப்டம்பர்|સપ્ટેમ્બર|সেপ্টেম্বর|ಸೆಪ್ಟೆಂಬರ್|സെപ്റ്റംബർ|ਸਤੰਬਰ|sitambar', 'september'],
      ['अक्टूबर|अक्तूबर|ऑक्टोबर|అక్టోబర్|அக்டோபர்|ઓક્ટોબર|অক্টোবর|ಅಕ್ಟೋಬರ್|ഒക്ടോബർ|ਅਕਤੂਬਰ|aktubar|octubar', 'october'],
      ['नवंबर|नवम्बर|नोव्हेंबर|నవంబర్|நவம்பர்|નવેમ્બર|নভেম্বর|ನವೆಂಬರ್|നവംബർ|ਨਵੰਬਰ|navambar', 'november'],
      ['दिसंबर|दिसम्बर|डिसेंबर|డిసెంబర్|டிசம்பர்|ડિસેમ્બર|ডিসেম্বর|ಡಿಸೆಂಬರ್|ഡിസംബർ|ਦਸੰਬਰ|disambar', 'december'],
      // Time / relative words
      ['दिन|दिनों|दिवस|రోజు|రోజులు|రోజుల్లో|நாள்|நாட்கள்|દિવસ|দিন|ದಿನ|ದಿನಗಳು|ദിവസം|ਦਿਨ|dinon|din|rojulu', 'days'],
      ['महीना|महीने|महिना|महिने|నెల|నెలలు|నెలల్లో|மாதம்|மாதங்கள்|મહિનો|મહિના|মাস|ತಿಂಗಳು|മാസം|ਮਹੀਨਾ|ਮਹੀਨੇ|mahina|mahine|nelalu', 'months'],
      ['साल|वर्ष|సంవత్సరం|సంవత్సరాలు|ஆண்டு|வருடம்|વર્ષ|বছর|ವರ್ಷ|വർഷം|ਸਾਲ|saal|baras', 'years'],
      ['कल|उद्या|రేపు|நாளை|આવતીકાલે|আগামীকাল|ನಾಳೆ|നാളെ|ਭਲਕੇ|kal', 'tomorrow'],
      ['आज|ఈరోజు|இன்று|આજે|আজ|ಇಂದು|ഇന്ന്|ਅੱਜ|aaj', 'today'],
      ['एक्सपायरी|एक्सपायर|तारीख|तारीक|मियाद|गडू|ముగింపు|గడువు|తేదీ|ఎక్స్పైరీ|காலாவதி|தேதி|એક્સપાયરી|તારીખ|মেয়াদ|তারিখ|ಅವಧಿ|ದಿನಾಂಕ|കാലാവധി|തീയതി|ਮਿਆਦ|ਤਾਰੀਖ|tarikh|tareekh|miyad|expiry|expires|exp', 'expiry'],
      // Units
      ['किलोग्राम|किलो|किग्रा|केजी|కిలో|కిలోలు|కేజీ|கிலோ|કિલો|কেজি|কিলো|ಕೆಜಿ|ಕಿಲೋ|കിലോ|ਕਿਲੋ|kilo|kilogram|kilograms|kgs', 'kg'],
      ['ग्राम|గ్రాము|గ్రాములు|గ్రాం|கிராம்|ગ્રામ|গ্রাম|ಗ್ರಾಂ|ഗ്രാം|ਗ੍ਰਾਮ|gm|gms|gram|grams', 'g'],
      ['मिलीलीटर|मिली|మిల్లీ|மில்லி|મિલી|মিলি|ಮಿಲಿ|മില്ലി|ਮਿਲੀ|mls', 'ml'],
      ['लीटर|लिटर|లీటర్|లీటర్లు|லிட்டர்|લિટર|লিটার|ಲೀಟರ್|ലിറ്റർ|ਲੀਟਰ|litre|liter|litres|liters|ltr|ltrs', 'litre'],
      ['पैकेट|पैकट|ప్యాకెట్|ప్యాకెట్లు|பாக்கெட்|પેકેટ|প্যাকেট|ಪ್ಯಾಕೆಟ್|പാക്കറ്റ്|ਪੈਕੇਟ|packet|packets|pack|packs', 'pkt'],
      ['डिब्बा|डिब्बे|बॉक्स|డబ్బా|బాక్స్|பாக்ஸ்|બોક્સ|বাক্স|ಬಾಕ್ಸ್|ബോക്സ്|ਡੱਬਾ|dabba|box|boxes', 'box'],
      ['बोतल|బాటిల్|பாட்டில்|બોટલ|বোতল|ಬಾಟಲಿ|ബോട്ടിൾ|ਬੋਤਲ|bottle|bottles', 'pcs'],
      ['पीस|नग|इकाई|टुकड़े|పీస్|పీసులు|నగ్|பீஸ்|நம்பர்|નંગ|পিছ|পিস|ಪೀಸ್|പീസ്|ਪੀਸ|piece|pieces|unit|units|strips|strip|nag', 'pcs'],
      // Quantity labels
      ['मात्रा|संख्या|तादाद|गिनती|नग|పరిమాణం|సంఖ్య|క్వాంటిటీ|அளவு|எண்ணிக்கை|જથ્થો|સંખ્યા|পরিমাণ|সংখ্যা|ಪರಿಮಾಣ|ಪ್ರಮಾಣ|ಸಂಖ್ಯೆ|അളവ്|എണ്ണം|ਮਾਤਰਾ|ਗਿਣਤੀ|quantity|qty|count|matra|sankhya|tadad|parimanam', 'quantity'],
      // Price / currency labels (including rupye, rupe, rupay)
      ['कीमत|दाम|रेट|भाव|मूल्य|किंमत|ధర|ధరకు|వెల|రేటు|ప్రైస్|விலை|કિંમત|ભાવ|দাম|মূল্য|ಬೆಲೆ|ದರ|വില|ਕੀਮਤ|ਰੇਟ|keemat|kimat|daam|dam|bhav|mulya|dhara|vela|vilai|price|rate|mrp|cost|amount', 'price'],
      ['रुपये|रुपए|रुपया|रूपया|रूपये|రూపాయలు|రూపాయి|ரூபாய்|રૂપિયા|টাকা|রুপি|ರೂಪಾಯಿ|രൂപ|ਰੁਪਏ|rupaye|rupye|rupe|rupay|rupaiya|rupayalu|rupee|rupees', 'rupees'],
    ];
    for (const [pattern, target] of tokenMap) {
      work = work.replace(
        new RegExp(`(^|\\s)(?:${pattern})(?=\\s|$)`, 'gi'),
        `$1${target}`
      );
    }

    // Spoken number words paired with field labels/units/currency/time across EN/HI/TE/TA
    const numWords = {
      zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
      eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
      ek: 1, एक: 1, दो: 2, teen: 3, तीन: 3, char: 4, चार: 4, paanch: 5, पांच: 5, पाँच: 5,
      chhah: 6, छह: 6, saat: 7, सात: 7, aath: 8, आठ: 8, nau: 9, नौ: 9, das: 10, दस: 10,
      bees: 20, बीस: 20, pachas: 50, पचास: 50, sau: 100, सौ: 100,
      ఒక: 1, ఒకటి: 1, రెండు: 2, మూడు: 3, నాలుగు: 4, ఐదు: 5, ఆరు: 6, ఏడు: 7, ఎనిమిది: 8, తొమ్మిది: 9, పది: 10, ఇరవై: 20, యాభై: 50, వంద: 100,
      ஒன்று: 1, இரண்டு: 2, மூன்று: 3, நான்கு: 4, ஐந்து: 5, பத்து: 10, இருபது: 20, ஐம்பது: 50,
    };
    const wordKeys = Object.keys(numWords).join('|');
    work = work.replace(
      new RegExp(`(^|\\s)(quantity|price|rs|₹)\\s+(${wordKeys})(?=\\s|$)`, 'gi'),
      (_, pre, lbl, w) => `${pre}${lbl} ${numWords[w.toLowerCase()] ?? w}`
    );
    work = work.replace(
      new RegExp(`(^|\\s)(${wordKeys})\\s+(kg|g|ml|litre|pkt|box|pcs|rupees|days|months|years|quantity|price)(?=\\s|$)`, 'gi'),
      (_, pre, w, u) => `${pre}${numWords[w.toLowerCase()] ?? w} ${u}`
    );
    work = work.replace(/\s+/g, ' ').trim();

    const MONTHS = {
      jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
      may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
      sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
    };

    const refYear = refDate.getFullYear();
    const refIso = formatDateInput(refDate);

    // 1. Extract Expiry Date FIRST
    if (/(?:^|\s)tomorrow(?=\s|$)/i.test(work)) {
      out.expiryDate = formatDateInput(addDays(refDate, 1));
      work = work.replace(/(?:^|\s)tomorrow(?=\s|$)/i, ' ');
    } else if (/(?:^|\s)today(?=\s|$)/i.test(work)) {
      out.expiryDate = refIso;
      work = work.replace(/(?:^|\s)today(?=\s|$)/i, ' ');
    } else if (/(?:^|\s)next\s+month(?=\s|$)/i.test(work)) {
      out.expiryDate = addMonthsToIsoDate(refIso, 1);
      work = work.replace(/(?:^|\s)next\s+month(?=\s|$)/i, ' ');
    } else {
      const relDur = work.match(/(?:^|\s)(\d{1,3})\s*(days?|months?|years?)(?=\s|$)/i);
      if (relDur) {
        const n = Number(relDur[1]);
        const u = relDur[2].toLowerCase();
        if (u.startsWith('d')) out.expiryDate = formatDateInput(addDays(refDate, n));
        else if (u.startsWith('m')) out.expiryDate = addMonthsToIsoDate(refIso, n);
        else if (u.startsWith('y')) out.expiryDate = addMonthsToIsoDate(refIso, n * 12);
        work = work.replace(relDur[0], ' ');
      }
    }

    if (!out.expiryDate) {
      const numDate = work.match(/(?:^|\s)(\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}|\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2}|\d{1,2}\s+\d{1,2}\s+20\d{2})(?=\s|$)/);
      if (numDate) {
        const candidateStr = numDate[1].replace(/\s+/g, '/');
        let iso = normalizeOcrDateCandidate(candidateStr);
        if (!iso && /^\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}$/.test(candidateStr)) {
          const [p1, p2, p3] = candidateStr.split(/[-\/.]/).map(Number);
          const yr = p3 < 100 ? 2000 + p3 : p3;
          if (p1 >= 1 && p1 <= 12 && p2 >= 1 && p2 <= 31) {
            iso = makeIsoDate(yr, p1, p2);
          }
        }
        if (iso) {
          out.expiryDate = iso;
          work = work.replace(numDate[0], ' ');
        }
      }
    }
    const MONTH_PAT = 'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec';
    const YEAR_PAT = '(?:20\\d{2}|(?:2[4-9]|[3-4]\\d))';
    if (!out.expiryDate) {
      const dMonY = work.match(new RegExp(`(?:^|\\s)((\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PAT})(?:\\s+(${YEAR_PAT})(?=\\s|$))?)(?=\\s|$)`, 'i'));
      if (dMonY && MONTHS[dMonY[3].toLowerCase()]) {
        const mo = MONTHS[dMonY[3].toLowerCase()];
        const day = Number(dMonY[2]);
        let yr = dMonY[4] ? (dMonY[4].length === 2 ? 2000 + Number(dMonY[4]) : Number(dMonY[4])) : refYear;
        let candidate = makeIsoDate(yr, mo, day);
        if (candidate && !dMonY[4] && candidate < refIso) {
          candidate = makeIsoDate(yr + 1, mo, day);
        }
        if (candidate) {
          out.expiryDate = candidate;
          work = work.replace(dMonY[1], ' ');
        }
      }
    }
    if (!out.expiryDate) {
      const monDY = work.match(new RegExp(`(?:^|\\s)((${MONTH_PAT})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(${YEAR_PAT})(?=\\s|$))?)(?=\\s|$)`, 'i'));
      if (monDY && MONTHS[monDY[2].toLowerCase()]) {
        const mo = MONTHS[monDY[2].toLowerCase()];
        const day = Number(monDY[3]);
        let yr = monDY[4] ? (monDY[4].length === 2 ? 2000 + Number(monDY[4]) : Number(monDY[4])) : refYear;
        let candidate = makeIsoDate(yr, mo, day);
        if (candidate && !monDY[4] && candidate < refIso) {
          candidate = makeIsoDate(yr + 1, mo, day);
        }
        if (candidate) {
          out.expiryDate = candidate;
          work = work.replace(monDY[1], ' ');
        }
      }
    }
    if (!out.expiryDate) {
      const monY = work.match(new RegExp(`(?:^|\\s)((${MONTH_PAT})\\s+(20\\d{2}))(?=\\s|$)`, 'i'));
      if (monY && MONTHS[monY[2].toLowerCase()]) {
        const mo = MONTHS[monY[2].toLowerCase()];
        const yr = Number(monY[3]);
        const endDay = new Date(yr, mo, 0).getDate();
        const candidate = makeIsoDate(yr, mo, endDay);
        if (candidate) {
          out.expiryDate = candidate;
          work = work.replace(monY[1], ' ');
        }
      }
    }

    const mapUnitToken = (rawUnit) => {
      const u = String(rawUnit || '').toLowerCase();
      if (!u) return '';
      if (u === 'kg') return 'kg';
      if (u === 'g') return 'g';
      if (u === 'ml') return 'ml';
      if (u === 'l' || u === 'litre') return 'L';
      if (u === 'pkt') return 'pkt';
      if (u === 'box') return 'box';
      return 'pcs';
    };

    // 2. Extract Quantity
    const labeledQty =
      work.match(/(?:^|\s)quantity\s+(\d{1,4}(?:\.\d{1,2})?)(?:\s+(kg|g|ml|l|litre|pkt|box|pcs))?(?=\s|$)/i) ||
      work.match(/(?:^|\s)(\d{1,4}(?:\.\d{1,2})?)\s+(kg|g|ml|l|litre|pkt|box|pcs)?\s*quantity(?=\s|$)/i);
    if (labeledQty) {
      const q = Number(labeledQty[1]);
      if (q > 0) out.qty = q;
      if (labeledQty[2]) out.unit = mapUnitToken(labeledQty[2]);
      work = work.replace(labeledQty[0], ' ');
    } else {
      const unitQty = work.match(/(?:^|\s)(\d{1,4}(?:\.\d{1,2})?)\s*(kg|g|ml|l|litre|pkt|box|pcs)(?=\s|$)/i);
      if (unitQty) {
        const q = Number(unitQty[1]);
        if (q > 0) out.qty = q;
        out.unit = mapUnitToken(unitQty[2]);
        work = work.replace(unitQty[0], ' ');
      }
    }

    // 3. Extract Price
    const labeledPrice =
      work.match(/(?:^|\s)(?:price|₹|rs\.?|inr)\s+(\d{1,6}(?:\.\d{1,2})?)(?:\s+(?:rupees|rs\.?|₹|ka|का))?(?=\s|$)/i) ||
      work.match(/(?:^|\s)(\d{1,6}(?:\.\d{1,2})?)\s+(?:price|rupees|rs\.?|₹|ka|का)(?=\s|$)/i);
    if (labeledPrice) {
      const p = Number(labeledPrice[1]);
      if (Number.isFinite(p) && p > 0 && p < 1000000) out.price = p;
      work = work.replace(labeledPrice[0], ' ');
    }

    // 4. Clean remaining label/filler words while keeping spoken product name in its original language
    work = work
      .replace(/(?:^|\s)(?:expiry|date|price|quantity|rupees|rs\.?|₹|valid\s+till|best\s+before|or|and|aur|या|और|on|of|ko|hai|को|है|पर)(?=\s|$)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (/^[a-z]/.test(work)) {
      work = work.charAt(0).toUpperCase() + work.slice(1);
    }
    out.name = work;
    return out;
  }

  let activeVoiceSession = null;
  let micPermissionPrimed = false;
  async function startVoiceInput({ mode = 'entry', onResult, onInterim, buttonEl, statusEl, fallbackInputEl }) {
    if (activeVoiceSession) {
      activeVoiceSession.finishNow();
      return;
    }

    const isSearchMode = mode === 'search';

    // 1. Prime native browser / WebView Microphone permission once (no lag on repeat taps)
    if (!micPermissionPrimed && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        micPermissionPrimed = true;
      } catch (permErr) {
        const isDenied = permErr?.name === 'NotAllowedError' || permErr?.name === 'PermissionDeniedError';
        const msg = isDenied
          ? (currentLang === 'hi'
              ? 'माइक अनुमति बंद है — ब्राउज़र या फोन App Settings में Microphone Allow करें।'
              : 'Microphone blocked — allow Microphone permission in browser/app settings.')
          : (currentLang === 'hi'
              ? 'माइक चालू नहीं हो पा रहा — फोन कीबोर्ड के 🎤 बटन से बोलकर लिखें।'
              : 'Microphone unavailable — tap the 🎤 mic key on your phone keyboard.');
        if (statusEl) statusEl.textContent = msg;
        if (fallbackInputEl) fallbackInputEl.focus();
        showToast(msg);
        return;
      }
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      const msg =
        currentLang === 'hi'
          ? 'इस ऐप/ब्राउज़र में सीधा Voice उपलब्ध नहीं — नीचे बॉक्स में फोन कीबोर्ड का 🎤 बटन दबाकर बोलें।'
          : 'Direct speech engine unavailable here — tap the 🎤 mic key on your phone keyboard inside the box!';
      if (statusEl) statusEl.textContent = msg;
      if (fallbackInputEl) fallbackInputEl.focus();
      showToast(msg);
      return;
    }

    const origPlaceholder = fallbackInputEl ? fallbackInputEl.placeholder : '';
    try {
      const rec = new SR();
      rec.lang = LANG_META[currentLang]?.locale || 'en-IN';
      rec.continuous = !isSearchMode;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      if (buttonEl) buttonEl.classList.add('is-listening');
      if (isSearchMode && fallbackInputEl) {
        fallbackInputEl.placeholder = currentLang === 'hi' ? '🔴 बोलिए... (ऑटो सर्च होगा)' : '🔴 Listening... speak product name';
      }
      if (statusEl) {
        const langMeta = LANG_META[currentLang] || LANG_META.en;
        statusEl.textContent = currentLang === 'hi'
          ? '🔴 सुन रहा हूँ... बोलिए (पूरा होने पर 2 सेकंड रुकें या दोबारा 🎤 दबाएं)'
          : `🔴 Listening (${langMeta.native})... speak item, date, qty & price`;
      }

      let silenceTimer = null;
      let settled = false;
      let latestFinal = '';
      let latestAny = '';

      const joinDedupSegments = (segs) => {
        const combined = [];
        for (const part of segs) {
          const prev = combined.join(' ');
          if (!prev) {
            combined.push(part);
          } else if (part.toLowerCase().startsWith(prev.toLowerCase())) {
            combined.length = 0;
            combined.push(part);
          } else if (!prev.toLowerCase().endsWith(part.toLowerCase())) {
            combined.push(part);
          }
        }
        return combined.join(' ').trim();
      };

      const cleanup = () => {
        clearTimeout(silenceTimer);
        activeVoiceSession = null;
        if (buttonEl) buttonEl.classList.remove('is-listening');
        if (isSearchMode && fallbackInputEl && origPlaceholder) {
          fallbackInputEl.placeholder = origPlaceholder;
        }
      };

      const finishNow = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try { rec.stop(); } catch {}
        const chosen = (latestFinal || latestAny).trim();
        if (chosen && onResult) {
          onResult(chosen);
        } else if (!chosen) {
          const msg = currentLang === 'hi' ? 'आवाज़ सुनाई नहीं दी — माइक के पास बोलें।' : 'No speech heard — please speak closer to the mic.';
          if (statusEl) statusEl.textContent = msg;
          showToast(msg);
        }
      };

      const cancel = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try { rec.abort ? rec.abort() : rec.stop(); } catch {}
      };

      activeVoiceSession = { finishNow, cancel };

      rec.onspeechend = () => {
        if (!settled && isSearchMode) {
          clearTimeout(silenceTimer);
          silenceTimer = setTimeout(finishNow, 250);
        }
      };

      rec.onresult = (evt) => {
        if (settled) return;
        const finals = [];
        const allSegs = [];
        for (let i = 0; i < (evt.results?.length || 0); i++) {
          const seg = evt.results[i];
          const txt = String(seg?.[0]?.transcript || '').trim();
          if (!txt) continue;
          allSegs.push(txt);
          if (seg.isFinal) finals.push(txt);
        }
        latestFinal = joinDedupSegments(finals);
        latestAny = joinDedupSegments(allSegs);
        if (isSearchMode && onInterim && latestAny) {
          onInterim(latestAny);
        }
        if (statusEl && latestAny) {
          statusEl.textContent = `🔴 "${latestAny}"`;
        }
        clearTimeout(silenceTimer);
        if (isSearchMode) {
          silenceTimer = setTimeout(finishNow, latestFinal ? 250 : 750);
        } else {
          silenceTimer = setTimeout(finishNow, latestFinal ? 1900 : 2600);
        }
      };

      rec.onerror = (err) => {
        if (settled) return;
        if ((err?.error === 'no-speech' || err?.error === 'aborted') && (latestFinal || latestAny)) {
          finishNow();
          return;
        }
        settled = true;
        cleanup();
        let msg;
        if (err?.error === 'not-allowed' || err?.error === 'service-not-allowed') {
          micPermissionPrimed = false;
          msg =
            currentLang === 'hi'
              ? 'वॉइस सेवा अनुमति नहीं मिली — फोन कीबोर्ड के 🎤 बटन से बोलकर लिखें।'
              : 'Speech permission/service blocked — allow Mic or use your keyboard 🎤 button.';
          if (fallbackInputEl) fallbackInputEl.focus();
        } else if (err?.error === 'no-speech') {
          msg = currentLang === 'hi' ? 'आवाज़ सुनाई नहीं दी — माइक के पास बोलें।' : 'No speech heard — please speak closer to the mic.';
        } else {
          msg = currentLang === 'hi' ? 'आवाज़ साफ नहीं आई — दोबारा कोशिश करें।' : 'Could not recognize speech — try again or use keyboard 🎤.';
        }
        if (statusEl) statusEl.textContent = msg;
        showToast(msg);
      };

      rec.onend = () => {
        if (!settled) {
          if (latestFinal || latestAny) {
            finishNow();
          } else {
            cleanup();
          }
        }
      };
      rec.start();
    } catch {
      activeVoiceSession = null;
      if (buttonEl) buttonEl.classList.remove('is-listening');
      if (isSearchMode && fallbackInputEl && origPlaceholder) {
        fallbackInputEl.placeholder = origPlaceholder;
      }
      if (fallbackInputEl) fallbackInputEl.focus();
      showToast('Voice input unavailable — tap the 🎤 mic key on your phone keyboard.');
    }
  }

  let analyticsMonthKey = '';

  function getAnalyticsMonthBounds(acct, refDate = todayLocal()) {
    const currentMonth = formatDateInput(refDate).slice(0, 7);
    const validMonths = [currentMonth];
    const collectYm = (raw) => {
      const m = String(raw || '').match(/^(\d{4})-(\d{2})/);
      if (!m) return;
      const yr = Number(m[1]);
      const mo = Number(m[2]);
      if (yr >= 2000 && yr <= 2099 && mo >= 1 && mo <= 12) {
        validMonths.push(`${m[1]}-${m[2]}`);
      }
    };

    if (acct?.createdAt) collectYm(acct.createdAt);
    for (const item of acct?.items || []) {
      collectYm(item.expiryDate);
      if (typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)) {
        collectYm(formatDateInput(new Date(item.createdAt)));
      }
    }
    for (const h of acct?.history || []) {
      collectYm(h.expiryDate);
      collectYm(h.closedAt);
    }

    validMonths.sort();
    const minMonth = validMonths[0];
    const maxMonth = validMonths[validMonths.length - 1];

    const months = [];
    let [curY, curM] = minMonth.split('-').map(Number);
    const [endY, endM] = maxMonth.split('-').map(Number);
    while ((curY < endY || (curY === endY && curM <= endM)) && months.length < 180) {
      months.push(`${curY}-${String(curM).padStart(2, '0')}`);
      curM++;
      if (curM > 12) {
        curM = 1;
        curY++;
      }
    }
    return { currentMonth, minMonth, maxMonth, months };
  }

  // ---------- Monthly Savings/Wastage & 7-Day Expiry Calendar ----------
  function computeMonthlyAnalytics(acct, targetMonthOrRef = todayLocal(), refDateArg = todayLocal()) {
    let refDate = refDateArg;
    let monthPrefix;
    if (typeof targetMonthOrRef === 'string' && /^\d{4}-\d{2}$/.test(targetMonthOrRef)) {
      monthPrefix = targetMonthOrRef;
    } else if (targetMonthOrRef instanceof Date && !Number.isNaN(targetMonthOrRef.getTime())) {
      refDate = targetMonthOrRef;
      monthPrefix = formatDateInput(refDate).slice(0, 7);
    } else {
      refDate = todayLocal();
      monthPrefix = formatDateInput(refDate).slice(0, 7);
    }
    const currentMonth = formatDateInput(refDate).slice(0, 7);

    let savedValue = 0;
    let savedCount = 0;
    let wastedValue = 0;
    let wastedCount = 0;
    const catTotals = new Map();
    const dateCounts = new Map();

    for (const h of acct?.history || []) {
      const val = Number(h.price || 0) * Number(h.qty || 1);
      const closedYm = String(h.closedAt || '').slice(0, 7);
      const expYm = String(h.expiryDate || '').slice(0, 7);

      if (h.outcome === 'used' && closedYm === monthPrefix) {
        savedValue += val;
        savedCount++;
      } else if (h.outcome === 'removed' && (expYm || closedYm) === monthPrefix) {
        wastedValue += val;
        wastedCount++;
      }

      if (h.expiryDate && expYm === monthPrefix) {
        const prev = dateCounts.get(h.expiryDate) || { count: 0, hasExpired: false, hasActive: false, hasHistory: false };
        prev.count++;
        prev.hasHistory = true;
        if (h.outcome === 'removed') prev.hasExpired = true;
        dateCounts.set(h.expiryDate, prev);
      }
    }

    let activeExpiredVal = 0;
    for (const item of acct?.items || []) {
      const st = getItemStatus(item);
      const val = Number(item.price || 0) * Number(item.qty || 1);
      const expYm = String(item.expiryDate || '').slice(0, 7) || currentMonth;
      if (st.key === 'expired' && expYm === monthPrefix) {
        activeExpiredVal += val;
      }
      const cat = item.category || 'Other';
      catTotals.set(cat, (catTotals.get(cat) || 0) + val);
      if (item.expiryDate) {
        const prev = dateCounts.get(item.expiryDate) || { count: 0, hasExpired: false, hasActive: false, hasHistory: false };
        prev.count++;
        prev.hasActive = true;
        if (st.key === 'expired') prev.hasExpired = true;
        dateCounts.set(item.expiryDate, prev);
      }
    }

    const totalLost = Math.round(wastedValue + activeExpiredVal);
    const totalSaved = Math.round(savedValue);
    const denom = totalSaved + totalLost;
    const saveRate = denom > 0 ? Math.round((totalSaved / denom) * 100) : 100;

    return {
      monthPrefix,
      savedValue: totalSaved,
      savedCount,
      wastedValue: totalLost,
      wastedCount,
      saveRate,
      catTotals,
      dateCounts,
    };
  }

  function toggleCalendarDateFilter(iso, fromModal = false) {
    selectedCalendarDate = selectedCalendarDate === iso ? '' : iso;
    if (selectedCalendarDate) {
      const acct = getActiveAccount();
      const hasActive = (acct?.items || []).some((i) => i.expiryDate === selectedCalendarDate);
      const hasHist = !hasActive && (acct?.history || []).some((h) => h.expiryDate === selectedCalendarDate);
      activeFilter = hasHist ? 'history' : 'all';
      activeCategoryFilter = 'all';
    }
    currentPage = 1;
    if (fromModal) closeModal('analyticsModal');
    render();
    if (selectedCalendarDate) {
      const target = $('listSectionTitle') || $('itemsToolbar');
      if (target && target.scrollIntoView) {
        setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
      }
    }
  }

  function renderWeeklyCalendarAndSummary(acct) {
    const stats = computeMonthlyAnalytics(acct);
    if ($('monthSavedPill')) {
      $('monthSavedPill').textContent = currentLang === 'hi' ? `💰 बचत: ₹${stats.savedValue}` : `💰 Saved: ₹${stats.savedValue}`;
    }
    if ($('monthWastedPill')) {
      $('monthWastedPill').textContent = currentLang === 'hi' ? `📉 नुकसान/एक्सपायर: ₹${stats.wastedValue}` : `📉 Expired/Lost: ₹${stats.wastedValue}`;
    }
    if ($('btnClearCalendarFilter')) {
      $('btnClearCalendarFilter').classList.toggle('hidden', !selectedCalendarDate);
      $('btnClearCalendarFilter').textContent =
        currentLang === 'hi' ? '✕ सभी तारीखें दिखाएं' : '✕ Clear Date Filter';
    }
    if ($('weeklyCalendarSubtitle')) {
      $('weeklyCalendarSubtitle').classList.toggle('hidden', !selectedCalendarDate);
      $('weeklyCalendarSubtitle').textContent = selectedCalendarDate
        ? (currentLang === 'hi'
            ? `📅 चुनी हुई तारीख: ${formatReadableDate(selectedCalendarDate)} (सिर्फ इसी दिन के आइटम दिख रहे हैं)`
            : `📅 Filtered to ${formatReadableDate(selectedCalendarDate)}`)
        : '';
    }

    const grid = $('weeklyCalendarGrid');
    if (!grid) return;
    grid.innerHTML = '';
    const base = todayLocal();
    for (let i = 0; i < 7; i++) {
      const dt = addDays(base, i);
      const iso = formatDateInput(dt);
      const cnt = stats.dateCounts.get(iso)?.count || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cal-day-pill${cnt > 0 ? ' has-expiring' : ' is-zero'}${selectedCalendarDate === iso ? ' active-day' : ''}`;
      const dayLabel =
        i === 0
          ? (currentLang === 'hi' ? 'आज' : 'Today')
          : dt.toLocaleDateString(currentLang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'short' });
      const countLabel =
        cnt > 0
          ? (currentLang === 'hi' ? `${cnt} आइटम` : `${cnt}`)
          : '0';
      btn.innerHTML = `
        <span class="cal-day-name">${escapeHtml(dayLabel)}</span>
        <strong class="cal-day-num">${dt.getDate()}</strong>
        <span class="cal-day-badge">${escapeHtml(countLabel)}</span>
      `;
      btn.addEventListener('click', () => toggleCalendarDateFilter(iso, false));
      grid.appendChild(btn);
    }
  }

  function stepAnalyticsMonth(delta) {
    const acct = getActiveAccount();
    if (!acct) return;
    const { months, currentMonth } = getAnalyticsMonthBounds(acct);
    const cur = analyticsMonthKey || currentMonth;
    const idx = months.indexOf(cur);
    if (idx === -1) return;
    const nextIdx = Math.max(0, Math.min(months.length - 1, idx + delta));
    openAnalyticsModal(months[nextIdx]);
  }

  function openAnalyticsModal(forcedMonthKey = null) {
    const acct = getActiveAccount();
    if (!acct) return;
    const bounds = getAnalyticsMonthBounds(acct);
    analyticsMonthKey =
      forcedMonthKey && bounds.months.includes(forcedMonthKey)
        ? forcedMonthKey
        : bounds.currentMonth;

    const monthSel = $('analyticsMonthSelect');
    if (monthSel) {
      monthSel.innerHTML = '';
      for (const ym of bounds.months) {
        const [y, m] = ym.split('-').map(Number);
        const dt = new Date(y, m - 1, 1);
        const label = dt.toLocaleDateString(currentLang === 'hi' ? 'hi-IN' : 'en-IN', {
          month: 'short',
          year: 'numeric',
        });
        const opt = document.createElement('option');
        opt.value = ym;
        opt.textContent = ym === bounds.currentMonth ? `${label} (${currentLang === 'hi' ? 'चालू माह' : 'Current'})` : label;
        monthSel.appendChild(opt);
      }
      monthSel.value = analyticsMonthKey;
    }

    const curIdx = bounds.months.indexOf(analyticsMonthKey);
    if ($('btnAnalyticsPrevMonth')) $('btnAnalyticsPrevMonth').disabled = curIdx <= 0;
    if ($('btnAnalyticsNextMonth')) $('btnAnalyticsNextMonth').disabled = curIdx >= bounds.months.length - 1;

    const [selYr, selMo] = analyticsMonthKey.split('-').map(Number);
    const selDt = new Date(selYr, selMo - 1, 1);
    const monthTitle = selDt.toLocaleDateString(currentLang === 'hi' ? 'hi-IN' : 'en-IN', {
      month: 'long',
      year: 'numeric',
    });

    const stats = computeMonthlyAnalytics(acct, analyticsMonthKey);
    if ($('analyticsSavedLabel')) {
      $('analyticsSavedLabel').textContent = currentLang === 'hi' ? `बचत (${monthTitle})` : `Saved (${monthTitle})`;
    }
    if ($('analyticsWastedLabel')) {
      $('analyticsWastedLabel').textContent = currentLang === 'hi' ? `एक्सपायर / नुकसान (${monthTitle})` : `Wasted / Expired (${monthTitle})`;
    }
    $('analyticsSavedVal').textContent = `₹${stats.savedValue}`;
    $('analyticsWastedVal').textContent = `₹${stats.wastedValue}`;
    $('analyticsSaveRate').textContent = `${stats.saveRate}%`;

    const maxBar = Math.max(1, stats.savedValue, stats.wastedValue);
    const savedPct = Math.round((stats.savedValue / maxBar) * 100);
    const wastePct = Math.round((stats.wastedValue / maxBar) * 100);
    $('analyticsBarChart').innerHTML = `
      <div class="bar-row">
        <span>💰 ${currentLang === 'hi' ? 'बचाया गया' : 'Saved'}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${savedPct}%;background:var(--ok);"></div></div>
        <strong style="text-align:right;">₹${stats.savedValue}</strong>
      </div>
      <div class="bar-row" style="margin-bottom:0;">
        <span>🚨 ${currentLang === 'hi' ? 'एक्सपायर / नुकसान' : 'Lost / Expired'}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${wastePct}%;background:var(--danger);"></div></div>
        <strong style="text-align:right;">₹${stats.wastedValue}</strong>
      </div>
    `;

    const catEntries = Array.from(stats.catTotals.entries()).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const catMax = Math.max(1, catEntries[0]?.[1] || 1);
    $('analyticsCategoryBars').innerHTML =
      catEntries.length === 0
        ? '<p class="muted-note" style="margin:0;">Add unit prices to active items to view category stock value breakdown.</p>'
        : catEntries
            .map(([cat, val]) => {
              const pct = Math.max(8, Math.round((val / catMax) * 100));
              return `
                <div class="bar-row">
                  <span>${escapeHtml(cat)}</span>
                  <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:var(--primary);"></div></div>
                  <strong style="text-align:right;">₹${Math.round(val)}</strong>
                </div>`;
            })
            .join('');

    const yr = selYr;
    const mo = selMo - 1;
    const daysInMonth = new Date(yr, mo + 1, 0).getDate();
    $('analyticsCalendarTitle').textContent = monthTitle;
    $('btnCalendarClearFilter').classList.toggle('hidden', !selectedCalendarDate);
    if ($('analyticsCalendarHelp')) {
      $('analyticsCalendarHelp').textContent =
        currentLang === 'hi'
          ? '🟡 जल्द एक्सपायर • 🔴 एक्सपायर • 🟢 उपयोग किए गए • तारीख पर टैप करें'
          : '🟡 Expiring • 🔴 Expired • 🟢 Completed • Tap any date to filter.';
    }

    const calGrid = $('analyticsCalendarGrid');
    calGrid.innerHTML = '';
    const firstWeekday = new Date(yr, mo, 1).getDay();
    for (let pad = 0; pad < firstWeekday; pad++) {
      const emptyCell = document.createElement('span');
      emptyCell.className = 'month-cal-empty';
      calGrid.appendChild(emptyCell);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const info = stats.dateCounts.get(iso);
      let stateClass = '';
      if (info) {
        if (info.hasExpired) stateClass = ' has-expired';
        else if (info.hasActive) stateClass = ' has-items';
        else if (info.hasHistory) stateClass = ' has-history';
      }
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `month-cal-cell${stateClass}${selectedCalendarDate === iso ? ' active-day' : ''}`;
      cell.innerHTML = `<span>${day}</span>${info ? `<span class="month-cal-dot">${info.count}</span>` : ''}`;
      cell.addEventListener('click', () => toggleCalendarDateFilter(iso, true));
      calGrid.appendChild(cell);
    }
    openModal('analyticsModal');
  }

  // ---------- Special Store Offer Studio (WhatsApp Status / Customer Offer) ----------
  let returnToClearanceAfterRules = false;

  function readDiscountRulesFromModal() {
    return normalizeDiscountRules({
      minDaysLeft: $('ruleMinDaysLeft')?.value,
      offerCutoffDays: $('ruleOfferCutoffDays')?.value,
      lowQtyMax: $('ruleLowQtyMax')?.value,
      lowMaxDays: $('ruleLowMaxDays')?.value,
      medMaxDays: $('ruleMedMaxDays')?.value,
      highQtyMin: $('ruleHighQtyMin')?.value,
      highMaxDays: $('ruleHighMaxDays')?.value,
    });
  }

  function populateDiscountRulesInputs(rules) {
    if ($('ruleMinDaysLeft')) $('ruleMinDaysLeft').value = String(rules.minDaysLeft);
    if ($('ruleOfferCutoffDays')) $('ruleOfferCutoffDays').value = String(rules.offerCutoffDays);
    if ($('ruleLowQtyMax')) $('ruleLowQtyMax').value = String(rules.lowQtyMax);
    if ($('ruleLowMaxDays')) $('ruleLowMaxDays').value = String(rules.lowMaxDays);
    if ($('ruleMedMaxDays')) $('ruleMedMaxDays').value = String(rules.medMaxDays);
    if ($('ruleHighQtyMin')) $('ruleHighQtyMin').value = String(rules.highQtyMin);
    if ($('ruleHighMaxDays')) $('ruleHighMaxDays').value = String(rules.highMaxDays);
  }

  function updateDiscountRulesPreview() {
    const el = $('discountRulesLivePreview');
    if (!el) return;
    el.textContent = '';
    el.classList.add('hidden');
  }

  function openDiscountRulesModal(fromClearance = false) {
    const acct = getActiveAccount();
    if (!acct) return;
    returnToClearanceAfterRules = Boolean(fromClearance);
    if (fromClearance) closeModal('clearanceModal');

    const hi = currentLang === 'hi';
    if ($('discountRulesTitle')) $('discountRulesTitle').textContent = hi ? '🛠️ दुकान डिस्काउंट ऑफ़र नियम' : '🛠️ Discount Offer Rules (Shop)';
    if ($('discountRulesSubtitle')) {
      $('discountRulesSubtitle').textContent = hi
        ? 'तय करें कि किस स्टॉक पर कब से डिस्काउंट ऑफ़र दिखे। बदलाव न करें तो डिफ़ॉल्ट नियम लागू रहेंगे।'
        : 'Set simple rules for when stock appears in Discount Offers. Leave defaults or change anytime.';
    }
    if ($('ruleGrpHighTitle')) $('ruleGrpHighTitle').textContent = hi ? '📦 ज़्यादा स्टॉक (जब माल ज़्यादा बचा हो)' : '📦 Heavy Stock (Many pieces left)';
    if ($('lblHighQtyMin')) $('lblHighQtyMin').textContent = hi ? 'जब स्टॉक इतने पीस से ज़्यादा हो' : 'When stock is more than (pcs)';
    if ($('lblHighMaxDays')) $('lblHighMaxDays').textContent = hi ? 'एक्सपायरी से कितने दिन पहले ऑफ़र दिखे' : 'Start offer within (days of expiry)';
    if ($('ruleGrpMedTitle')) $('ruleGrpMedTitle').textContent = hi ? '🛒 सामान्य स्टॉक (बीच की मात्रा)' : '🛒 Normal Stock';
    if ($('lblMedMaxDays')) $('lblMedMaxDays').textContent = hi ? 'एक्सपायरी से कितने दिन पहले ऑफ़र दिखे' : 'Start offer within (days of expiry)';
    if ($('ruleGrpLowTitle')) $('ruleGrpLowTitle').textContent = hi ? '🛍️ कम स्टॉक (जब थोड़ा माल बचा हो)' : '🛍️ Small / Remaining Stock';
    if ($('lblLowQtyMax')) $('lblLowQtyMax').textContent = hi ? 'जब स्टॉक इतने पीस से कम बचा हो' : 'When stock left is less than (pcs)';
    if ($('lblLowMaxDays')) $('lblLowMaxDays').textContent = hi ? 'एक्सपायरी से कितने दिन पहले ऑफ़र दिखे' : 'Start offer within (days of expiry)';
    if ($('ruleGrpSafetyTitle')) $('ruleGrpSafetyTitle').textContent = hi ? '⏳ सुरक्षा सीमा और अंतिम तारीख' : '⏳ Safety & Last Offer Date';
    if ($('lblMinDaysLeft')) $('lblMinDaysLeft').textContent = hi ? 'इतने दिन से कम बचे हों तो डिस्काउंट में न दिखाएं' : 'Hide from discount if fewer than (days) left';
    if ($('lblOfferCutoffDays')) $('lblOfferCutoffDays').textContent = hi ? 'असली एक्सपायरी से कितने दिन पहले ऑफ़र बंद हो' : 'Close offer (days) before actual expiry';
    if ($('btnSaveDiscountRules')) $('btnSaveDiscountRules').textContent = hi ? '💾 ऑफ़र नियम सेव करें' : '💾 Save Offer Rules';

    populateDiscountRulesInputs(getDiscountRules(acct));
    updateDiscountRulesPreview();
    openModal('discountRulesModal');
  }

  function normalizeDiscountRules(raw) {
    const numOr = (val, fallback, min, max) => {
      const n = Number(val);
      if (val === '' || val === null || val === undefined || !Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, Math.round(n)));
    };
    const minDaysLeft = numOr(raw?.minDaysLeft, 7, 0, 60);
    const offerCutoffDays = numOr(raw?.offerCutoffDays, 3, 0, 30);
    const lowQtyMax = numOr(raw?.lowQtyMax, 5, 1, 100);
    const highQtyMin = Math.max(lowQtyMax, numOr(raw?.highQtyMin, 20, 2, 500));
    const lowMaxDays = Math.max(minDaysLeft, numOr(raw?.lowMaxDays, 15, 1, 180));
    const medMaxDays = Math.max(minDaysLeft, numOr(raw?.medMaxDays, 30, 1, 180));
    const highMaxDays = Math.max(minDaysLeft, numOr(raw?.highMaxDays, 62, 1, 365));
    return {
      minDaysLeft,
      offerCutoffDays,
      lowQtyMax,
      lowMaxDays,
      medMaxDays,
      highQtyMin,
      highMaxDays,
    };
  }

  function getDiscountRules(acctOrRules = null) {
    if (acctOrRules && typeof acctOrRules.minDaysLeft === 'number') {
      return normalizeDiscountRules(acctOrRules);
    }
    if (acctOrRules?.discountRules) {
      return normalizeDiscountRules(acctOrRules.discountRules);
    }
    if (acctOrRules?.id && typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem(`sg_discount_rules_${acctOrRules.id}`);
        if (stored) return normalizeDiscountRules(JSON.parse(stored));
      } catch {
        // ignore parse errors
      }
    }
    return normalizeDiscountRules(null);
  }

  function getDiscountLastDateIso(expiryDateStr, acctOrRules = null) {
    const dt = parseLocalDate(expiryDateStr);
    if (!dt || Number.isNaN(dt.getTime())) return String(expiryDateStr || '');
    const rules = getDiscountRules(acctOrRules);
    return formatDateInput(addDays(dt, -rules.offerCutoffDays));
  }

  function isItemDiscountEligible(item, st = null, acctOrRules = null) {
    if (!item || !item.expiryDate) return false;
    const status = st || getItemStatus(item);
    const daysLeft = Number(status?.left);
    const qty = Number(item.qty || 1);
    const rules = getDiscountRules(acctOrRules);
    if (!Number.isFinite(daysLeft) || daysLeft < rules.minDaysLeft) return false;
    if (qty > rules.highQtyMin) return daysLeft <= rules.highMaxDays;
    if (qty < rules.lowQtyMax) return daysLeft <= rules.lowMaxDays;
    return daysLeft <= rules.medMaxDays;
  }

  function getDiscountCandidateItems(acct) {
    if (!acct || !Array.isArray(acct.items)) return [];
    const rules = getDiscountRules(acct);
    return acct.items
      .map((item) => ({ item, st: getItemStatus(item) }))
      .filter(({ item, st }) => isItemDiscountEligible(item, st, rules))
      .sort((a, b) => a.st.left - b.st.left)
      .map(({ item }) => item);
  }

  function buildClearanceOfferText(acctName, items, discountPct, lang = 'en', acctOrRules = null) {
    const pct = Math.max(5, Math.min(90, Math.round(Number(discountPct || 20))));
    if (!items || items.length === 0) return '';
    const factor = (100 - pct) / 100;
    const lines = items.map((item) => {
      const mrp = Number(item.price || 0);
      const qty = Number(item.qty || 1);
      const offer = mrp > 0 ? Math.max(1, Math.round(mrp * factor)) : 0;
      const lastOfferIso = getDiscountLastDateIso(item.expiryDate, acctOrRules);
      const validTill = formatReadableDate(lastOfferIso);
      const priceStr =
        mrp > 0
          ? (lang === 'hi' ? `MRP ₹${mrp} → ऑफ़र ₹${offer}` : `MRP ₹${mrp} → Offer ₹${offer}`)
          : `${pct}% OFF`;
      if (lang === 'hi') {
        return `• *${item.name}* — *${priceStr}*\n  मात्रा: ${qty} उपलब्ध | ऑफ़र इस तारीख तक: ${validTill}`;
      }
      return `• *${item.name}* — *${priceStr}*\n  Qty: ${qty} available | Offer valid till: ${validTill}`;
    });

    if (lang === 'hi') {
      return `🔥 *स्पेशल स्टोर ऑफ़र (${pct}% छूट) — ${acctName}*\n\n${lines.join('\n')}\n\n⏳ सीमित स्टॉक! ऑर्डर या बुक करने के लिए अभी मैसेज करें।`;
    }
    return `🔥 *SPECIAL STORE OFFER (${pct}% OFF) — ${acctName}*\n\n${lines.join('\n')}\n\n⏳ Limited stock! Reply on WhatsApp to reserve yours.`;
  }

  function refreshClearancePreview(acct, candidateItems) {
    const selected = candidateItems.filter((it) => clearanceSelectedIds.has(it.id));
    $('clearanceMessageInput').value = buildClearanceOfferText(acct.accountName, selected, clearanceDiscountPct, currentLang, acct);
  }

  function setClearanceDiscount(pct, syncInput = true) {
    clearanceDiscountPct = Math.max(5, Math.min(90, Number(pct || 20)));
    if (syncInput && $('clearanceCustomPct')) $('clearanceCustomPct').value = String(clearanceDiscountPct);
    document.querySelectorAll('#clearanceDiscountPills [data-discount]').forEach((chip) => {
      chip.classList.toggle('active', Number(chip.dataset.discount) === clearanceDiscountPct);
    });
    const acct = getActiveAccount();
    if (acct) renderClearanceItemsList(acct);
  }

  let currentClearanceCandidates = [];

  function renderHelpModalContent() {
    const hi = currentLang === 'hi';
    if ($('helpModalTitle')) {
      $('helpModalTitle').textContent = hi ? '❓ ऐप कैसे इस्तेमाल करें' : '❓ How ExpiryClock Works';
    }
    const body = $('helpModalBody');
    if (!body) return;
    const steps = hi
      ? [
          ['1. 🏠 घर और 🏪 दुकान का अलग हिसाब', 'अपने घर (किचन/दवाइयाँ) और दुकान के सामान के लिए अलग खाते बना सकते हैं। ☰ Menu से कभी भी खाता बदलें या नया जोड़ें — आपका सारा रिकॉर्ड सुरक्षित रहता है।'],
          ['2. ➕ बोलकर या स्कैन से तुरंत सामान जोड़ें', 'Add Item दबाकर बोलकर (🎤) नाम, मात्रा व तारीख भरें, या Scan QR / Barcode से कैमरे या फोटो से QR/बारकोड स्कैन करें।'],
          ['3. 🏷️ अपने QR स्टिकर बनाएं और दोबारा स्कैन करें', '☰ Menu → Create QR Sticker (या किसी आइटम कार्ड) से डिब्बों और शेल्फ के लिए QR स्टिकर बनाएं व लिस्ट में सेव करें। वही QR दोबारा स्कैन करने पर पुरानी एंट्री खुलेगी ताकि आप उसे एडिट कर सकें।'],
          ['4. 📅 एक्सपायरी कैलेंडर और महीने की बचत', 'ऊपर दिए कैलेंडर में किसी भी तारीख पर टैप करके देखें कि उस दिन क्या एक्सपायर होने वाला है, और Savings & Calendar में हर महीने की बचत (₹) देखें।'],
          ['5. 🏷️ दुकान के लिए डिस्काउंट ऑफ़र (WhatsApp)', 'दुकान खाते में Clearance Deals से कम बचे दिनों वाले सामान पर छूट % चुनकर ग्राहकों को भेजने लायक WhatsApp ऑफ़र मैसेज तैयार करें। नियम बदलने के लिए Edit Rules दबाएं।'],
          ['6. ✅ बिक गया / हो गया, रिमाइंडर और रिपोर्ट', 'सामान बिकने या इस्तेमाल होने पर Mark Sold / Finished दबाएं (कन्फर्मेशन के साथ ताकि गलती से न हटे)। रोज़ाना एक्सपायरी अलर्ट पाएं और ज़रूरत पड़ने पर Export / Share से Excel रिपोर्ट निकालें।'],
          ['7. 🔒 आपकी प्राइवेसी और डेटा कंट्रोल', 'आपका PIN और खाता जानकारी सुरक्षित और एन्क्रिप्टेड रहती है। आपका मोबाइल नंबर किसी बाहरी व्यक्ति को पूरा नहीं दिखता और न ही किसी कंपनी को बेचा जाता है। आप कभी भी Excel रिपोर्ट डाउनलोड कर सकते हैं या ☰ Menu → Account Settings → Delete Account से अपना खाता और सारा डेटा हमेशा के लिए हटा सकते हैं।'],
        ]
      : [
          ['1. 🏠 Home & 🏪 Shop Accounts', 'Use separate accounts for your home kitchen/medicines and your shop stock. Switch or add accounts anytime from the ☰ Menu — your list stays saved safely on your account.'],
          ['2. ➕ Add Items Quickly (Voice, Camera, or Manual)', 'Tap Add Item (or use the mic 🎤 to speak name, expiry date, quantity & price), or tap Scan QR / Barcode to scan with your camera or upload a QR/barcode photo.'],
          ['3. 🏷️ QR Stickers & Quick Edit', 'Make your own QR stickers from ☰ Menu → Create QR Sticker for jars, loose items, or shop shelves and save them straight to your list. Scanning that same QR later opens your saved entry so you can edit it easily.'],
          ['4. 📅 Expiry Calendar & Monthly Savings', 'Tap any date at the top or open Savings & Calendar to see what expires on each day and how much money (₹) you saved every month.'],
          ['5. 🏷️ Discount Offers & WhatsApp Share', 'Shop accounts can pick items nearing expiry in Clearance Deals and send a ready-made discount offer message on WhatsApp. Adjust when items appear under Edit Rules.'],
          ['6. ✅ Mark Sold / Finished, Alerts & Reports', 'Tap Mark Sold (or Mark Finished) when an item is sold or used — a quick confirmation prevents mistakes. Turn on reminders for daily alerts and use Export / Share whenever you want an Excel report.'],
          ['7. 🔒 Your Privacy & Data Control', 'Your account PIN and details are kept private and encrypted. Your phone number is never shown in full on admin screens or sold to any third party. You can download an Excel backup or permanently delete your account anytime in ☰ Menu → Account Settings → Delete Account.'],
        ];
    const privacyLabel = hi ? '📜 पूरी Privacy Policy पढ़ें' : '📜 Read Full Privacy Policy & Data Safety';
    body.innerHTML =
      steps
        .map(([title, desc]) => `<div class="help-step"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(desc)}</p></div>`)
        .join('') +
      `<div class="help-step" style="text-align:center;">
        <a href="./privacy.html" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline">${privacyLabel}</a>
      </div>`;
  }

  function renderClearanceItemsList(acct) {
    const list = $('clearanceItemsList');
    if (!list) return;
    list.innerHTML = '';
    const rules = getDiscountRules(acct);
    if ($('clearanceRuleSummary')) {
      $('clearanceRuleSummary').innerHTML = '';
      $('clearanceRuleSummary').classList.add('hidden');
    }
    if (currentClearanceCandidates.length === 0) {
      const box = document.createElement('div');
      box.className = 'clearance-empty-rules';
      box.innerHTML = `
        <p class="muted-note" style="margin:0;">
          ${currentLang === 'hi'
            ? 'अभी इन नियमों के अनुसार कोई आइटम डिस्काउंट के लिए तैयार नहीं है। आप नीचे बटन से अपने दुकान के हिसाब से नियम बदल सकते हैं:'
            : 'No items currently match these discount rules. You can customize the rules for your shop below:'}
        </p>
        <button type="button" class="btn btn-sm btn-primary" id="btnEmptySetDiscountRules">
          ${currentLang === 'hi' ? '⚙️ डिस्काउंट नियम सेट / बदलाव करें' : '⚙️ Set / Modify Discount Rules'}
        </button>
      `;
      box.querySelector('#btnEmptySetDiscountRules').addEventListener('click', () => openDiscountRulesModal(true));
      list.appendChild(box);
      $('clearanceMessageInput').value = '';
      return;
    }
    const factor = (100 - clearanceDiscountPct) / 100;
    for (const item of currentClearanceCandidates) {
      const row = document.createElement('label');
      row.className = 'clearance-row';
      const checked = clearanceSelectedIds.has(item.id);
      const mrp = Number(item.price || 0);
      const offer = mrp > 0 ? Math.max(1, Math.round(mrp * factor)) : 0;
      const st = getItemStatus(item);
      const lastOfferIso = getDiscountLastDateIso(item.expiryDate, rules);
      row.innerHTML = `
        <span class="clearance-row-left">
          <input type="checkbox" ${checked ? 'checked' : ''} />
          <span><strong>${escapeHtml(item.name)}</strong> (${item.qty || 1} qty • Offer till ${formatReadableDate(lastOfferIso)} • Exp ${formatReadableDate(item.expiryDate)}, ${st.left}d left)</span>
        </span>
        <span class="clearance-row-price">${mrp > 0 ? `₹${mrp} → ₹${offer}` : `${clearanceDiscountPct}% OFF`}</span>
      `;
      row.querySelector('input').addEventListener('change', (e) => {
        if (e.target.checked) clearanceSelectedIds.add(item.id);
        else clearanceSelectedIds.delete(item.id);
        refreshClearancePreview(acct, currentClearanceCandidates);
      });
      list.appendChild(row);
    }
    refreshClearancePreview(acct, currentClearanceCandidates);
  }

  function openClearanceModal(preselectItemId = null) {
    const acct = getActiveAccount();
    if (!acct) return;
    currentClearanceCandidates = getDiscountCandidateItems(acct);
    clearanceSelectedIds = new Set(
      preselectItemId && currentClearanceCandidates.some((i) => i.id === preselectItemId)
        ? [preselectItemId]
        : currentClearanceCandidates.slice(0, 8).map((i) => i.id)
    );
    setClearanceDiscount(clearanceDiscountPct);
    renderClearanceItemsList(acct);
    openModal('clearanceModal');
  }

  // ---------- Init ----------
  if ('serviceWorker' in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        if (reg && reg.update) reg.update().catch(() => {});
      })
      .catch(() => {});
  }

  window.addEventListener('appinstalled', async () => {
    store.metrics = { installs: Number(store.metrics?.installs || 0) + 1 };
    saveStore(false);
    if (cloudEnabled()) {
      try {
        await window.ShelfGuardCloud.trackInstall();
      } catch {
        // ignore
      }
    }
    try {
      await fetch(`${apiBase()}/api/metrics/install`, { method: 'POST' });
    } catch {
      // Static hosting tracks local install count
    }
  });

  bindEvents();
  applyTheme(currentTheme);
  applyLanguage(currentLang);
  setSignupType('home');
  setLoginType('home');
  render();
  ensureUserPinHashes()
    .then(() => fetchServerStatusAndHydrate())
    .then(() => runAutoExpiryEngine());
  setInterval(() => runAutoExpiryEngine(), 60 * 1000);

  if (window.Capacitor?.Plugins?.App?.addListener) {
    window.Capacitor.Plugins.App.addListener('backButton', () => {
      const openModals = Array.from(document.querySelectorAll('.modal:not(.hidden)'));
      if (openModals.length > 0) {
        closeModal(openModals[openModals.length - 1].id);
        return;
      }
      const drawer = $('appDrawer');
      if (drawer && !drawer.classList.contains('hidden')) {
        closeDrawer();
        return;
      }
      if (!getActiveAccount() && returnUserIdBeforeSwitch && $('btnBackToAppFromAuth')) {
        $('btnBackToAppFromAuth').click();
        return;
      }
      window.Capacitor.Plugins.App.exitApp();
    });
  }
})();
