/**
 * =========================================================================
 * Vercel Serverless Function — GET /api/download/file
 * Query Parameter Fallback Handler (?token=...)
 * =========================================================================
 */

const tokenHandler = require('./[token]');

module.exports = async function handler(req, res) {
  return tokenHandler(req, res);
};
