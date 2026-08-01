/**
 * =========================================================================
 * Vercel Serverless Function — GET /api/health
 * =========================================================================
 */

const { setCorsAndSecurityHeaders, checkRateLimit, sendJson } = require('../utils/serverless');

module.exports = async function handler(req, res) {
  if (setCorsAndSecurityHeaders(req, res)) return;

  if (req.method !== 'GET') {
    return sendJson(res, 405, { success: false, error: 'Method Not Allowed' });
  }

  const rateCheck = checkRateLimit('health', req, 30, 60 * 1000);
  if (rateCheck.isExceeded) {
    return sendJson(res, 429, {
      success: false,
      error: 'Health check rate limit exceeded.',
      retryAfterSeconds: rateCheck.retryAfter
    }, { 'Retry-After': String(rateCheck.retryAfter) });
  }

  return sendJson(res, 200, {
    status: 'online',
    service: 'IVD High-Security Vercel API',
    timestamp: new Date().toISOString()
  });
};
