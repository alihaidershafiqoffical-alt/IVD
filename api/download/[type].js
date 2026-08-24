/**
 * =========================================================================
 * Vercel Serverless Function — GET /api/download/:type
 * Encrypted Download Link Generator
 * =========================================================================
 */

const { setCorsAndSecurityHeaders, checkRateLimit, sendJson } = require('../../utils/serverless');
const { createEncryptedToken } = require('../../utils/crypto');

const DOWNLOAD_FREE = process.env.DOWNLOAD_URL_FREE || 'https://u.pcloud.link/publink/show?code=XZNjd0JZ1rmOog05xFVXDD14WqjRThD7rYpy';
const DOWNLOAD_PLUS = process.env.DOWNLOAD_URL_PREMIUM || 'https://cdn.your-domain.com/downloads/IVD-Plus-Setup-Win-x64.exe';
const EXPIRATION_SEC = parseInt(process.env.DOWNLOAD_LINK_EXPIRATION_SECONDS || '300', 10);

module.exports = async function handler(req, res) {
  if (setCorsAndSecurityHeaders(req, res)) return;

  if (req.method !== 'GET') {
    return sendJson(res, 405, { success: false, error: 'Method Not Allowed' });
  }

  const dlCheck = checkRateLimit('download', req, 10, 15 * 60 * 1000);
  if (dlCheck.isExceeded) {
    return sendJson(res, 429, {
      success: false,
      error: 'Download limit exceeded for your IP address. Request flooding blocked to protect server stability.',
      retryAfterSeconds: dlCheck.retryAfter
    }, { 'Retry-After': String(dlCheck.retryAfter) });
  }

  // Extract type from req.query.type or request URL
  let rawType = req.query.type;
  if (!rawType && req.url) {
    const urlParts = req.url.split('?')[0].split('/');
    rawType = urlParts[urlParts.length - 1];
  }

  const type = (rawType || '').toLowerCase();
  let target = '';

  if (type === 'free') {
    target = DOWNLOAD_FREE;
  } else if (type === 'plus' || type === 'premium') {
    target = DOWNLOAD_PLUS;
  } else {
    return sendJson(res, 400, { success: false, error: 'Invalid download type.' });
  }

  const token = createEncryptedToken(target, EXPIRATION_SEC);

  return sendJson(res, 200, {
    success: true,
    downloadType: type,
    expiresInSeconds: EXPIRATION_SEC,
    downloadUrl: `/api/download/file/${encodeURIComponent(token)}`
  });
};
