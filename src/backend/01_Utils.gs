/**
 * 01_Utils.gs
 * Core utility functions: ID generation, cryptography, validation, locking, pagination, and escaping.
 */

var Utils = {
  nowIso: function () {
    return new Date().toISOString();
  },

  addHoursIso: function (hours) {
    var d = new Date(Date.now() + hours * 3600 * 1000);
    return d.toISOString();
  },

  addMinutesIso: function (minutes) {
    var d = new Date(Date.now() + minutes * 60 * 1000);
    return d.toISOString();
  },

  generateId: function (prefix) {
    var uuid = Utilities.getUuid().replace(/-/g, '').substring(0, 12).toUpperCase();
    return (prefix ? prefix + '_' : '') + uuid;
  },

  generateRequestId: function () {
    return 'REQ_' + Utilities.getUuid().replace(/-/g, '').substring(0, 16).toUpperCase();
  },

  formatSequenceCode: function (prefix, num, padLen) {
    var s = String(num);
    var pad = padLen || 6;
    while (s.length < pad) s = '0' + s;
    return prefix + '_' + s;
  },

  bytesToHex: function (bytes) {
    var out = [];
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i] & 0xff;
      out.push((b < 16 ? '0' : '') + b.toString(16));
    }
    return out.join('');
  },

  sha256Hex: function (input) {
    var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(input), Utilities.Charset.UTF_8);
    return Utils.bytesToHex(raw);
  },

  sha256BytesHex: function (bytes) {
    var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
    return Utils.bytesToHex(raw);
  },

  constantTimeEqual: function (a, b) {
    a = String(a || '');
    b = String(b || '');
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  },

  escapeHtml: function (str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  cleanString: function (val, maxLen) {
    if (val === null || val === undefined) return '';
    var s = String(val).trim();
    if (maxLen && s.length > maxLen) {
      s = s.substring(0, maxLen);
    }
    return s;
  },

  isValidEmail: function (email) {
    if (!email) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim());
  },

  normalizePhone: function (phone) {
    return String(phone || '').replace(/[^\d+]/g, '');
  },

  phonesMatch: function (a, b) {
    var da = String(a || '').replace(/\D/g, '');
    var db = String(b || '').replace(/\D/g, '');
    if (!da || !db) return false;
    if (da === db) return true;
    if (da.length >= 10 && db.length >= 10) {
      return da.slice(-10) === db.slice(-10);
    }
    return false;
  },

  isValidPhone: function (phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    return digits.length >= 8 && digits.length <= 15;
  },

  isValidGstin: function (gst) {
    if (!gst) return true; // optional
    var clean = String(gst).trim().toUpperCase();
    return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(clean);
  },

  parseJsonSafe: function (str, fallback) {
    if (str === null || str === undefined || str === '') return fallback;
    if (typeof str === 'object') return str;
    try {
      return JSON.parse(str);
    } catch (e) {
      return fallback;
    }
  },

  toNumber: function (val, fallback) {
    var n = Number(val);
    return isNaN(n) ? (fallback !== undefined ? fallback : 0) : n;
  },

  roundMoney: function (val) {
    return Math.round((Utils.toNumber(val, 0) + Number.EPSILON) * 100) / 100;
  },

  paginate: function (items, page, pageSize) {
    var p = Math.max(1, Utils.toNumber(page, 1));
    var ps = Math.min(200, Math.max(1, Utils.toNumber(pageSize, 25)));
    var total = items.length;
    var totalPages = Math.max(1, Math.ceil(total / ps));
    if (p > totalPages) p = totalPages;
    var start = (p - 1) * ps;
    return {
      items: items.slice(start, start + ps),
      page: p,
      pageSize: ps,
      total: total,
      totalPages: totalPages
    };
  },

  _lockDepth: 0,
  withLock: function (fn, timeoutMs) {
    if (Utils._lockDepth > 0) {
      Utils._lockDepth++;
      try {
        return fn();
      } finally {
        Utils._lockDepth--;
      }
    }
    var lock = LockService.getScriptLock();
    var acquired = lock.tryLock(timeoutMs || 25000);
    if (!acquired) {
      throw new Error('SERVER_BUSY: Could not acquire write lock. Please retry.');
    }
    Utils._lockDepth = 1;
    try {
      return fn();
    } finally {
      Utils._lockDepth = 0;
      try {
        lock.releaseLock();
      } catch (e) {
        // Ignore release errors
      }
    }
  },

  logError: function (context, err, requestId) {
    var msg = err && err.message ? err.message : String(err);
    var stack = err && err.stack ? err.stack : '';
    Logger.log(JSON.stringify({
      level: 'ERROR',
      requestId: requestId || '',
      context: context,
      message: msg,
      stack: stack,
      timestamp: Utils.nowIso()
    }));
  },

  logInfo: function (context, data, requestId) {
    Logger.log(JSON.stringify({
      level: 'INFO',
      requestId: requestId || '',
      context: context,
      data: data || {},
      timestamp: Utils.nowIso()
    }));
  }
};
