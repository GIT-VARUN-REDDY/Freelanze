'use strict';
const { HttpError } = require('./errors');

const SINGLE_LINE_BAD = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/;
const MULTI_LINE_BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@.]{2,}$/;
const SKILL = /^[\p{L}\p{N} .+#&/-]+$/u;
const COMMON_PASSWORDS = new Set([
  'password12', 'password123', 'password1234', 'passw0rd123', '1234567890', '12345678910', 'qwertyuiop', 'qwerty12345',
  'iloveyou123', 'letmein1234', 'welcome1234', 'admin12345', 'abc1234567', '0123456789',
]);

function bad(field, msg) {
  throw new HttpError(400, 'validation_error', 'Some fields need attention', { [field]: msg });
}

const V = {
  bad,
  obj(b) {
    if (b === null || typeof b !== 'object' || Array.isArray(b)) {
      throw new HttpError(400, 'validation_error', 'Request body must be a JSON object');
    }
    return b;
  },
  str(o, k, { min = 1, max = 200, optional = false, trim = true, multiline = false } = {}) {
    let v = o[k];
    if (v === undefined || v === null) {
      if (optional) return undefined;
      bad(k, 'Required');
    }
    if (typeof v !== 'string') bad(k, 'Must be text');
    v = v.normalize('NFC');
    if (trim) v = v.trim();
    if (v.length < min) bad(k, min <= 1 ? 'Required' : `Use at least ${min} characters`);
    if (v.length > max) bad(k, `Use at most ${max} characters`);
    if ((multiline ? MULTI_LINE_BAD : SINGLE_LINE_BAD).test(v)) bad(k, 'Contains characters that are not allowed');
    return v;
  },
  email(o, k) {
    const v = V.str(o, k, { min: 3, max: 254 }).toLowerCase();
    if (!EMAIL.test(v)) bad(k, 'Enter a valid email address');
    return v;
  },
  password(o, k, { email } = {}) {
    const v = V.str(o, k, { min: 10, max: 128, trim: false });
    const lower = v.toLowerCase();
    if (COMMON_PASSWORDS.has(lower) || /^(.)\1+$/.test(v) || (email && lower === email)) {
      bad(k, 'Choose a less common password');
    }
    return v;
  },
  int(o, k, { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER, optional = false, nullable = false } = {}) {
    const v = o[k];
    if (v === undefined || (v === null && !nullable)) {
      if (optional) return undefined;
      bad(k, 'Required');
    }
    if (v === null) return null;
    if (!Number.isSafeInteger(v)) bad(k, 'Must be a whole number');
    if (v < min || v > max) bad(k, `Must be between ${min} and ${max}`);
    return v;
  },
  bool(o, k, { optional = false } = {}) {
    const v = o[k];
    if (v === undefined) {
      if (optional) return undefined;
      bad(k, 'Required');
    }
    if (typeof v !== 'boolean') bad(k, 'Must be true or false');
    return v;
  },
  oneOf(o, k, list, { optional = false } = {}) {
    const v = o[k];
    if (v === undefined || v === null) {
      if (optional) return undefined;
      bad(k, 'Required');
    }
    if (typeof v !== 'string' || !list.includes(v)) bad(k, 'Choose one of the listed options');
    return v;
  },
  skills(o, k, { max = 10, optional = true } = {}) {
    const v = o[k];
    if (v === undefined) {
      if (optional) return undefined;
      bad(k, 'Required');
    }
    if (!Array.isArray(v) || v.length > max) bad(k, `Provide at most ${max} skills`);
    const seen = new Set();
    const out = [];
    for (const raw of v) {
      if (typeof raw !== 'string') bad(k, 'Each skill must be text');
      const s = raw.normalize('NFC').trim();
      if (s.length < 1 || s.length > 30 || !SKILL.test(s)) bad(k, 'Skills use letters, numbers and . + # & / - only (max 30 characters)');
      const key = s.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(s);
      }
    }
    return out;
  },
};

// Query-string helpers
const Q = {
  int(q, k, { def, min = 0, max = 1e9 } = {}) {
    const v = q[k];
    if (v === undefined || v === '') return def;
    if (!/^\d{1,9}$/.test(v)) bad(k, 'Must be a whole number');
    const n = parseInt(v, 10);
    if (n < min || n > max) bad(k, `Must be between ${min} and ${max}`);
    return n;
  },
  num(q, k, { def, min = 0, max = 1e9 } = {}) {
    const v = q[k];
    if (v === undefined || v === '') return def;
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) bad(k, 'Must be a number');
    const n = parseFloat(v);
    if (n < min || n > max) bad(k, `Must be between ${min} and ${max}`);
    return n;
  },
  str(q, k, max = 100) {
    const v = q[k];
    if (v === undefined) return undefined;
    const s = String(v).trim();
    if (s.length > max) bad(k, `Use at most ${max} characters`);
    if (SINGLE_LINE_BAD.test(s)) bad(k, 'Contains characters that are not allowed');
    return s || undefined;
  },
  oneOf(q, k, list) {
    const v = q[k];
    if (v === undefined || v === '') return undefined;
    if (!list.includes(v)) bad(k, 'Unknown value');
    return v;
  },
};

module.exports = { V, Q, bad, MULTI_LINE_BAD };
