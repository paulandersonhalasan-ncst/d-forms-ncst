// app/lib/file_upload_guard.js
import path from 'path';
import { prisma } from '../../prisma/prisma';

// ── Dangerous middle extensions (reject `evil.php.pdf`, `shell.exe.png`) ──
const DANGEROUS_MIDDLE_EXTS = new Set([
  'php', 'phtml', 'phar',
  'exe', 'dll', 'com', 'bat', 'cmd', 'msi', 'scr', 'vbs',
  'sh', 'bash', 'zsh',
  'js', 'mjs', 'cjs', 'jsx', 'tsx',
  'html', 'htm', 'svg', 'xml',
  'asp', 'aspx', 'jsp', 'jspx',
  'py', 'rb', 'pl', 'cgi',
]);

// ── Fallback defaults when DB is unavailable ──
const DEFAULT_CONFIGS = {
  FRF: {
    maxSizeMB: 10,
    maxFiles: 5,
    allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'xls', 'xlsx'],
  },
  FRF_PACKUP: {
    maxSizeMB: 5,
    maxFiles: 10,
    allowedExtensions: ['jpg', 'jpeg', 'png', 'webp'],
  },
  IOM: {
    maxSizeMB: 10,
    maxFiles: 5,
    allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'xls', 'xlsx'],
  },
};

/**
 * Resolve upload config for a form type.
 * formType: 'FRF' | 'FRF_PACKUP' | 'IOM'
 */
export async function getUploadConfig(formType) {
  const defaults = DEFAULT_CONFIGS[formType] || DEFAULT_CONFIGS.FRF;

  let settings = null;
  try {
    settings = await prisma.systemSettings.findUnique({ where: { id: 'single' } });
  } catch {
    return defaults;
  }
  if (!settings) return defaults;

  if (formType === 'FRF') {
    return {
      maxSizeMB: settings.frfMaxFileSizeMB ?? defaults.maxSizeMB,
      maxFiles: settings.frfMaxFilesPerUpload ?? defaults.maxFiles,
      allowedExtensions: settings.frfAllowedExtensions ?? defaults.allowedExtensions,
    };
  }
  if (formType === 'FRF_PACKUP') {
    return {
      maxSizeMB: settings.frfPackupMaxFileSizeMB ?? defaults.maxSizeMB,
      maxFiles: settings.frfPackupMaxFilesPerUpload ?? defaults.maxFiles,
      allowedExtensions: settings.frfPackupAllowedExtensions ?? defaults.allowedExtensions,
    };
  }
  if (formType === 'IOM') {
    return {
      maxSizeMB: settings.iomMaxFileSizeMB ?? defaults.maxSizeMB,
      maxFiles: settings.iomMaxFilesPerUpload ?? defaults.maxFiles,
      allowedExtensions: settings.iomAllowedExtensions ?? defaults.allowedExtensions,
    };
  }
  return defaults;
}

/**
 * Validate a single file. Returns { ok } or { ok: false, reason }.
 */
export function validateFile(file, config) {
  if (!file || typeof file !== 'object') {
    return { ok: false, reason: 'Invalid file object' };
  }
  if (typeof file.size !== 'number' || file.size <= 0) {
    return { ok: false, reason: 'File is empty' };
  }
  if (!file.name || typeof file.name !== 'string') {
    return { ok: false, reason: 'File has no name' };
  }

  const sizeLimit = config.maxSizeMB * 1024 * 1024;
  if (file.size > sizeLimit) {
    const actualMB = (file.size / 1024 / 1024).toFixed(1);
    return {
      ok: false,
      reason: `File too large (${actualMB}MB). Max: ${config.maxSizeMB}MB.`,
    };
  }

  // Reject dangerous middle extensions (e.g., "malware.php.pdf")
  const parts = file.name.toLowerCase().split('.');
  if (parts.length > 2) {
    const middles = parts.slice(1, -1);
    for (const mid of middles) {
      if (DANGEROUS_MIDDLE_EXTS.has(mid)) {
        return { ok: false, reason: 'Suspicious file extension pattern detected' };
      }
    }
  }

  const ext = path.extname(file.name).toLowerCase().replace('.', '');
  if (!ext) {
    return { ok: false, reason: 'File has no extension' };
  }
  if (!config.allowedExtensions.includes(ext)) {
    return {
      ok: false,
      reason: `File type ".${ext}" not allowed. Allowed: ${config.allowedExtensions.join(', ')}.`,
    };
  }

  return { ok: true };
}

/**
 * Validate a batch of files. Returns the valid ones, or throws on first invalid.
 */
export function validateFiles(files, config) {
  const realFiles = (files || []).filter(
    (f) => f && typeof f.size === 'number' && f.size > 0,
  );

  if (realFiles.length === 0) return [];

  if (realFiles.length > config.maxFiles) {
    throw new Error(
      `Too many files (${realFiles.length}). Max per upload: ${config.maxFiles}.`,
    );
  }

  for (let i = 0; i < realFiles.length; i++) {
    const v = validateFile(realFiles[i], config);
    if (!v.ok) {
      throw new Error(`File #${i + 1} (${realFiles[i].name || 'unnamed'}): ${v.reason}`);
    }
  }

  return realFiles;
}