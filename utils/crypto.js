/**
 * =========================================================================
 * IVD Downloader — utils/crypto.js
 * High-Security AES-256-GCM Encryption & Token Handling Utility
 * =========================================================================
 * 
 * DEVELOPER GUIDE:
 * This module uses Node.js native 'crypto' with AES-256-GCM (Galois/Counter Mode).
 * AES-256-GCM provides BOTH confidentiality (encryption) AND integrity (authentication tag).
 * 
 * HOW IT PROTECTS DOWNLOAD LINKS:
 * 1. The server takes a real file URL (e.g. S3/CDN link stored in .env).
 * 2. It attaches a timestamp & expiration metadata to the payload.
 * 3. It encrypts the payload using AES-256-GCM with a unique 16-byte IV for EVERY request.
 * 4. It produces a URL-safe Base64 token containing: [IV (16 bytes)] + [Auth Tag (16 bytes)] + [Encrypted Data].
 * 5. When the user requests the download, the server decrypts the token, verifies the Auth Tag,
 *    checks if the link is expired (e.g. 5 minutes), and safely streams or redirects to the file.
 * 6. Unauthorized users cannot forge, guess, or modify download tokens.
 * =========================================================================
 */

const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;      // 16 bytes for AES-GCM IV
const AUTH_TAG_LENGTH = 16; // 16 bytes for GCM Auth Tag

/**
 * Validates and retrieves the 32-byte secret key from environment variables.
 * @returns {Buffer} 32-byte key buffer
 */
function getSecretKey() {
  const secretHex = process.env.ENCRYPTION_SECRET;
  if (!secretHex || secretHex.length < 64) {
    throw new Error('SECURITY FATAL: ENCRYPTION_SECRET in .env must be a valid 64-character hex string (32 bytes).');
  }
  return Buffer.from(secretHex.slice(0, 64), 'hex');
}

/**
 * Encrypts a target download URL into a URL-safe tamper-proof token.
 * 
 * @param {string} url - Target file download URL (e.g. S3/CDN)
 * @param {number} expiresInSeconds - Token validity duration (default: 300s / 5 mins)
 * @returns {string} Encrypted URL-safe Base64 token string
 */
function createEncryptedToken(url, expiresInSeconds = 300) {
  const secretKey = getSecretKey();
  const iv = crypto.randomBytes(IV_LENGTH);

  // Payload includes target URL, timestamp, and expiration limit
  const payload = JSON.stringify({
    url: url,
    created: Date.now(),
    expires: Date.now() + (expiresInSeconds * 1000)
  });

  const cipher = crypto.createCipheriv(ALGORITHM, secretKey, iv, { authTagLength: AUTH_TAG_LENGTH });
  let encrypted = cipher.update(payload, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag();

  // Pack IV + AuthTag + Encrypted Data into a single combined buffer
  const combined = Buffer.concat([
    iv,
    authTag,
    Buffer.from(encrypted, 'hex')
  ]);

  // Convert to URL-safe Base64 string
  return combined.toString('base64url');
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
    const combined = Buffer.from(token, 'base64url');

    // Extract IV, Auth Tag, and Encrypted ciphertext
    if (combined.length < IV_LENGTH + AUTH_TAG_LENGTH + 1) {
      return { success: false, error: 'Malformed token structure.' };
    }

    const iv = combined.subarray(0, IV_LENGTH);
    const authTag = combined.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const ciphertext = combined.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

    const decipher = crypto.createDecipheriv(ALGORITHM, secretKey, iv, { authTagLength: AUTH_TAG_LENGTH });
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(ciphertext, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    const data = JSON.parse(decrypted);

    // Expiration check
    if (Date.now() > data.expires) {
      return { success: false, error: 'Download link has expired. Please request a fresh download link.' };
    }

    return { success: true, url: data.url };
  } catch (err) {
    // If Auth Tag validation fails or buffer is tampered, decipher.final() throws an error!
    return { success: false, error: 'Access denied: Token integrity check failed or link has been tampered with.' };
  }
}

module.exports = {
  createEncryptedToken,
  decryptToken
};
