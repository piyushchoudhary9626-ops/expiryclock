(() => {
  'use strict';

  function getConfig() {
    const cfg = window.SHELFGUARD_CONFIG || {};
    return {
      url: String(cfg.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
      key: String(cfg.SUPABASE_ANON_KEY || '').trim(),
      backendUrl: String(cfg.BACKEND_URL || '').trim().replace(/\/+$/, ''),
    };
  }

  function isConfigured() {
    const { url, key } = getConfig();
    return Boolean(url && key);
  }

  async function sha256Hex(text) {
    const data = new TextEncoder().encode(String(text || ''));
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  async function rpc(fnName, params = {}) {
    const { url, key } = getConfig();
    if (!url || !key) return { ok: false, error: 'NOT_CONFIGURED' };

    const headers = {
      apikey: key,
      'Content-Type': 'application/json',
    };
    if (key.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${key}`;
    }

    const res = await fetch(`${url}/rest/v1/rpc/${fnName}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data?.message || `HTTP_${res.status}` };
    }
    return data;
  }

  window.ShelfGuardCloud = {
    getConfig,
    isConfigured,
    sha256Hex,
    signup: async ({ type, accountName, whatsappNumber, pin, defaultReminderDays, alertTime, notificationsEnabled }) => {
      const cleanWa = String(whatsappNumber || '').replace(/\D/g, '');
      if (!/^[1-9]\d{7,14}$/.test(cleanWa) || /^(\d)\1+$/.test(cleanWa) || (cleanWa.startsWith('91') && !/^91[6-9]\d{9}$/.test(cleanWa))) {
        return { ok: false, error: 'INVALID_PHONE' };
      }
      const pinHash = await sha256Hex(pin);
      return rpc('sg_signup', {
        p_type: type,
        p_name: accountName,
        p_whatsapp: cleanWa,
        p_pin_hash: pinHash,
        p_remind_days: defaultReminderDays,
        p_alert_time: alertTime,
        p_push_enabled: notificationsEnabled,
      });
    },
    login: async ({ type, whatsappNumber, pin }) => {
      const pinHash = await sha256Hex(pin);
      return rpc('sg_login', {
        p_type: type,
        p_whatsapp: whatsappNumber,
        p_pin_hash: pinHash,
      });
    },
    resetPin: async ({ type, whatsappNumber, accountName, newPin }) => {
      const newPinHash = await sha256Hex(newPin);
      return rpc('sg_reset_pin', {
        p_type: type,
        p_whatsapp: whatsappNumber,
        p_name: accountName,
        p_new_pin_hash: newPinHash,
      });
    },
    syncAccount: async (account, pinOrCreds) => {
      const providedHash =
        typeof pinOrCreds === 'object' && pinOrCreds !== null
          ? String(pinOrCreds.pinHash || '')
          : '';
      const providedPin =
        typeof pinOrCreds === 'string'
          ? pinOrCreds
          : String(pinOrCreds?.pin || '');
      const pinHash = providedHash || (providedPin ? await sha256Hex(providedPin) : '');
      if (!account?.id || !pinHash) return { ok: false, error: 'MISSING_CREDS' };
      const cleanAccount = { ...account };
      delete cleanAccount.pin;
      return rpc('sg_sync_account', {
        p_account_id: cleanAccount.id,
        p_pin_hash: pinHash,
        p_account: cleanAccount,
      });
    },
    deleteAccount: async (accountId, { pin = '', pinHash = '', whatsappNumber = '' }) => {
      const finalHash = pinHash || (pin ? await sha256Hex(pin) : '');
      return rpc('sg_delete_account', {
        p_account_id: accountId,
        p_pin_hash: finalHash,
        p_whatsapp: whatsappNumber,
      });
    },
    trackInstall: () => rpc('sg_track_install', {}),
    submitRating: async ({ accountId, accountName, accountType, stars, feedback }) => {
      const entry = {
        id: `rat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        accountId: String(accountId || ''),
        accountName: String(accountName || 'User'),
        accountType: accountType === 'shop' ? 'shop' : 'home',
        stars: Math.max(1, Math.min(5, Number(stars || 5))),
        feedback: String(feedback || '').slice(0, 500),
        createdAt: new Date().toISOString(),
      };

      const res = await rpc('sg_submit_rating', {
        p_account_id: entry.accountId,
        p_account_name: entry.accountName,
        p_account_type: entry.accountType,
        p_stars: entry.stars,
        p_feedback: entry.feedback,
      });
      if (res && res.ok) return res;

      // Cloud Storage fallback so cross-device APK -> Admin ratings work even before SQL migration
      // (shelfguard-reports bucket restricts mime types to .xlsx spreadsheet mime, so store JSON payload with that Content-Type)
      const { url, key } = getConfig();
      if (!url || !key) return res;
      try {
        const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        const metaUrl = `${url}/storage/v1/object/public/shelfguard-reports/_sg_meta/ratings.xlsx?t=${Date.now()}`;
        let list = [];
        const existingRes = await fetch(metaUrl);
        if (existingRes.ok) {
          const txt = await existingRes.text();
          const parsed = JSON.parse(txt);
          if (Array.isArray(parsed)) list = parsed;
        }
        list.unshift(entry);
        const headers = {
          apikey: key,
          'Content-Type': mime,
          'x-upsert': 'true',
        };
        if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
        const bodyBlob = new Blob([JSON.stringify(list.slice(0, 250))], { type: mime });
        const upRes = await fetch(`${url}/storage/v1/object/shelfguard-reports/_sg_meta/ratings.xlsx`, {
          method: 'POST',
          headers,
          body: bodyBlob,
        });
        if (upRes.ok) return { ok: true, via: 'storage' };
        const errBody = await upRes.text().catch(() => '');
        return { ok: false, error: errBody || `HTTP_${upRes.status}` };
      } catch (err) {
        return { ok: false, error: err?.message || 'STORAGE_ERR' };
      }
    },
    adminOverview: async (passcode) => {
      const hash = await sha256Hex(passcode);
      return rpc('sg_admin_overview', { p_passcode_hash: hash });
    },
    adminRatings: async (passcode) => {
      const hash = await sha256Hex(passcode);
      const res = await rpc('sg_admin_ratings', { p_passcode_hash: hash });
      const { url } = getConfig();
      let storageList = [];
      if (url) {
        try {
          const metaRes = await fetch(`${url}/storage/v1/object/public/shelfguard-reports/_sg_meta/ratings.xlsx?t=${Date.now()}`);
          if (metaRes.ok) {
            const txt = await metaRes.text();
            const parsed = JSON.parse(txt);
            if (Array.isArray(parsed)) storageList = parsed;
          }
        } catch {
          // ignore
        }
      }

      const rpcList = res && res.ok && Array.isArray(res.ratings) ? res.ratings : [];
      if (rpcList.length === 0 && storageList.length === 0) return res;

      const mergedMap = new Map();
      for (const r of [...rpcList, ...storageList]) {
        const k = r.id || `${r.createdAt}|${r.accountName}|${r.stars}`;
        if (!mergedMap.has(k)) mergedMap.set(k, r);
      }
      const merged = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      const total = merged.length;
      const avg = total > 0 ? Math.round((merged.reduce((s, r) => s + Number(r.stars || 0), 0) / total) * 10) / 10 : 0;
      return { ok: true, avgRating: avg, totalCount: total, ratings: merged };
    },
    checkProStatus: async (accountId) => {
      if (!accountId) return { ok: false, isPro: false };
      return rpc('sg_check_pro', { p_account_id: String(accountId) });
    },
    adminSetPro: async (passcode, accountId, isPro, plan = 'monthly') => {
      const hash = await sha256Hex(passcode);
      return rpc('sg_admin_set_pro', {
        p_passcode_hash: hash,
        p_account_id: String(accountId || ''),
        p_is_pro: Boolean(isPro),
        p_plan: String(plan || 'monthly'),
      });
    },
    adminSetPasscode: async (oldPasscode, newPasscode) => {
      const oldHash = await sha256Hex(oldPasscode);
      const newHash = await sha256Hex(newPasscode);
      return rpc('sg_admin_set_passcode', { p_old_hash: oldHash, p_new_hash: newHash });
    },
    uploadReportXlsx: async (filename, bytes) => {
      const { url, key } = getConfig();
      if (!url || !key) return { ok: false, error: 'NOT_CONFIGURED' };
      const safeName = `${Date.now()}-${String(filename || 'report.xlsx').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const uploadUrl = `${url}/storage/v1/object/shelfguard-reports/${safeName}`;
      const headers = {
        apikey: key,
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'x-upsert': 'true',
      };
      if (key.startsWith('eyJ')) {
        headers.Authorization = `Bearer ${key}`;
      }
      try {
        const res = await fetch(uploadUrl, {
          method: 'POST',
          headers,
          body: bytes,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data?.message || `HTTP_${res.status}` };
        }
        return {
          ok: true,
          publicUrl: `${url}/storage/v1/object/public/shelfguard-reports/${safeName}`,
          filename: safeName,
        };
      } catch (err) {
        return { ok: false, error: err?.message || 'UPLOAD_FAILED' };
      }
    },
  };
})();
