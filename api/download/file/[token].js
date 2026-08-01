/**
 * =========================================================================
 * Vercel Serverless Function — GET /api/download/file/:token
 * Decrypts Token & Redirects to Protected CDN Executable
 * =========================================================================
 */

const { setCorsAndSecurityHeaders, sendJson, redirect } = require('../../../utils/serverless');
const { decryptToken } = require('../../../utils/crypto');

module.exports = async function handler(req, res) {
  if (setCorsAndSecurityHeaders(req, res)) return;

  if (req.method !== 'GET') {
    return sendJson(res, 405, { success: false, error: 'Method Not Allowed' });
  }

  let rawToken = req.query.token;

  // Extract from URL if not populated in req.query
  if (!rawToken && req.url) {
    const pathname = req.url.split('?')[0];
    const prefix = '/api/download/file/';
    if (pathname.includes(prefix)) {
      rawToken = pathname.substring(pathname.indexOf(prefix) + prefix.length);
    }
  }

  if (!rawToken) {
    return sendJson(res, 400, { success: false, error: 'Download token is missing.' });
  }

  let token = '';
  try {
    token = decodeURIComponent(rawToken);
  } catch (err) {
    return sendJson(res, 400, { success: false, error: 'Malformed token URL encoding.' });
  }

  const result = decryptToken(token);

  if (!result.success) {
    return sendJson(res, 403, { success: false, error: result.error });
  }

  return redirect(res, result.url);
};
