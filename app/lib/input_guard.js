// app/lib/input_guard.js

/**
 * Parse + validate a positive integer from user input.
 * Returns { ok: true, value } or { ok: false, reason }.
 */
export function parsePositiveInt(raw, { field = 'Value', min = 1, max = 99999 } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: false, reason: `${field} is required` };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return { ok: false, reason: `${field} must be a number` };
  }
  if (!Number.isInteger(n)) {
    return { ok: false, reason: `${field} must be a whole number (no decimals)` };
  }
  if (n < min) {
    return { ok: false, reason: `${field} must be at least ${min}` };
  }
  if (n > max) {
    return { ok: false, reason: `${field} must be at most ${max}` };
  }
  return { ok: true, value: n };
}

/**
 * Parse + validate a positive float (allows decimals).
 */
export function parsePositiveNumber(raw, { field = 'Value', min = 0.01, max = 99999 } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: false, reason: `${field} is required` };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return { ok: false, reason: `${field} must be a number` };
  }
  if (n < min) {
    return { ok: false, reason: `${field} must be at least ${min}` };
  }
  if (n > max) {
    return { ok: false, reason: `${field} must be at most ${max}` };
  }
  return { ok: true, value: n };
}

/**
 * Validate password strength server-side.
 * Returns null if ok, or a string with the reason.
 */
export function validatePasswordStrength(password) {
  if (!password || typeof password !== 'string') return 'Password is required';
  if (password.length < 8) return 'Password must be at least 8 characters';
  if (password.length > 128) return 'Password is too long (max 128 characters)';
  return null;
}