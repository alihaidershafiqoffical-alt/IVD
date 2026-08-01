/**
 * =========================================================================
 * IVD Downloader — utils/crypto.js
 * High-Security AES-256-GCM Encryption & Token Handling Utility
 * Compatible with Vercel Serverless Functions & Standard Node.js Runtimes
 * =========================================================================
 */

const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;       // 16 bytes for AES-GCM IV
const AUTH_TAG_LENGTH = 16; // 16 bytes for GCM Auth Tag

const DEFAULT_SECRET = '8f4a2b91c3d5e7f9a1b3c5d7e9f2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8';

function getSecretKey() {
  const secretHex = process.env.ENCRYPTION_SECRET || DEFAULT_SECRET;
  const hex = secretHex.padEnd(64, '0').slice(0, 64);
  return Buffer.from(hex, 'hex');
}

function bufferToBase64Url(buf) {
  try {
    return buf.toString('base64url');
  } catch (e) {
    return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
}

function base64UrlToBuffer(str) {
  try {
    return Buffer.from(str, 'base64url');
  } catch (e) {
    let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    return Buffer.from(base64, 'base64');
  }
}

/**
 * Encrypts a target download URL into a URL-safe tamper-proof token.
 * 
 * @param {string} url - Target file download URL (e.g. S3/CDN)
 * @param {number} expiresInSeconds - Token validity duration (default: 300s / 5 mins)
 * @returns {string} Encrypted URL-safe Base64 token string
 */
function createEncryptedToken(targetUrl, expiresInSeconds = 300) {
  const secretKey = getSecretKey();
  const iv = crypto.randomBytes(IV_LENGTH);

  const payload = JSON.stringify({
    url: targetUrl,
    created: Date.now(),
    expires: Date.now() + (expiresInSeconds * 1000)
  });

  const cipher = crypto.createCipheriv(ALGORITHM, secretKey, iv, { authTagLength: AUTH_TAG_LENGTH });
  let encrypted = cipher.update(payload, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag();

  const combined = Buffer.concat([
    iv,
    authTag,
    Buffer.from(encrypted, 'hex')
  ]);

  return bufferToBase64Url(combined);
}

/**
 * Decrypts and verifies a URL-safe Base64 download token.
 * 
 * @param {string} token - Encrypted token string from request
 * @returns {Object} Result object { success: boolean, url?: string, error?: string }
 */
function decryptToken(token) {
  try {
    if (!token || typeof token !== 'string') {
      return { success: false, error: 'Invalid token payload.' };
    }

    const secretKey = getSecretKey();
    const combined = base64UrlToBuffer(token);

    if (combined.length < IV_LENGTH + AUTH_TAG_LENGTH + 1) {
      return { success: false, error: 'Malformed token structure.' };
    }

    const iv = combined.subarray ? combined.subarray(0, IV_LENGTH) : combined.slice(0, IV_LENGTH);
    const authTag = combined.subarray ? combined.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH) : combined.slice(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const ciphertext = combined.subarray ? combined.subarray(IV_LENGTH + AUTH_TAG_LENGTH) : combined.slice(IV_LENGTH + AUTH_TAG_LENGTH);

    const decipher = crypto.createDecipheriv(ALGORITHM, secretKey, iv, { authTagLength: AUTH_TAG_LENGTH });
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(ciphertext, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    const data = JSON.parse(decrypted);

    if (Date.now() > data.expires) {
      return { success: false, error: 'Download link has expired. Please request a fresh download link.' };
    }

    return { success: true, url: data.url };
  } catch (err) {
    return { success: false, error: 'Access denied: Token integrity check failed or link has been tampered with.' };
  }
}

module.exports = {
  createEncryptedToken,
  decryptToken
};
