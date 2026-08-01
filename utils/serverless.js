/**
 * =========================================================================
 * IVD Downloader — utils/serverless.js
 * Vercel Serverless Function Helper Utilities (CORS, Rate Limiting, Response Formatting)
 * =========================================================================
 */

const rateStores = {
  global: new Map(),
  download: new Map(),
  contact: new Map(),
  health: new Map()
};

/**
 * Sets Security and CORS Headers on Vercel response object
 * @param {import('http').IncomingMessage} req 
 * @param {import('http').ServerResponse} res 
 * @returns {boolean} Returns true if request was an OPTIONS preflight request (handled)
 */
function setCorsAndSecurityHeaders(req, res) {
  const allowedOrigins = (process.env.CLIENT_ORIGIN || '*').split(',').map(function (o) { return o.trim(); });
  const requestOrigin = req.headers ? req.headers.origin : null;

  if (allowedOrigins.indexOf('*') !== -1 || (requestOrigin && allowedOrigins.indexOf(requestOrigin) !== -1)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin || '*');
  } else {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigins[0] || '*');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' http://localhost:5000 http://127.0.0.1:5000 https:; frame-ancestors 'none'; object-src 'none'; base-uri 'self';");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (req.method === 'OPTIONS') {
    if (typeof res.status === 'function') {
      res.status(204).end();
    } else {
      res.writeHead(204);
      res.end();
    }
    return true;
  }
  return false;
}

/**
 * In-memory rate limiting for serverless endpoints
 * @param {string} storeName - Rate limit store key ('global'|'download'|'contact'|'health')
 * @param {import('http').IncomingMessage} req 
 * @param {number} maxRequests 
 * @param {number} windowMs 
 */
function checkRateLimit(storeName, req, maxRequests, windowMs) {
  const storeMap = rateStores[storeName] || rateStores.global;
  const headers = req.headers || {};
  const rawIp = headers['x-forwarded-for'] || headers['x-real-ip'] || (req.socket && req.socket.remoteAddress) || '127.0.0.1';
  const ipStr = Array.isArray(rawIp) ? rawIp[0] : rawIp;
  const ip = ipStr.split(',')[0].trim();
  const now = Date.now();
  const record = storeMap.get(ip) || { count: 0, resetTime: now + windowMs };

  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count += 1;
  }

  storeMap.set(ip, record);

  const isExceeded = record.count > maxRequests;
  const retryAfter = Math.ceil((record.resetTime - now) / 1000);

  return { isExceeded: isExceeded, retryAfter: retryAfter, current: record.count, max: maxRequests };
}

/**
 * Sends JSON response safely in both Vercel Serverless and Node HTTP contexts
 */
function sendJson(res, statusCode, data, extraHeaders) {
  extraHeaders = extraHeaders || {};
  Object.keys(extraHeaders).forEach(function (key) {
    res.setHeader(key, extraHeaders[key]);
  });

  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(data);
  }

  const headersObj = Object.assign({ 'Content-Type': 'application/json' }, extraHeaders);
  res.writeHead(statusCode, headersObj);
  return res.end(JSON.stringify(data));
}

/**
 * Redirects user safely in both Vercel Serverless and Node HTTP contexts
 */
function redirect(res, targetUrl) {
  if (typeof res.redirect === 'function') {
    return res.redirect(targetUrl);
  }
  res.writeHead(302, { Location: targetUrl });
  return res.end();
}

/**
 * Parses JSON request body asynchronously across all environments
 */
async function parseBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch (e) {
      return {};
    }
  }

  return new Promise(function (resolve) {
    let body = '';
    req.on('data', function (chunk) {
      body += chunk.toString();
      if (body.length > 10240) { req.destroy(); }
    });
    req.on('end', function () {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch (e) {
        resolve({});
      }
    });
    req.on('error', function () { resolve({}); });
  });
}

module.exports = {
  setCorsAndSecurityHeaders: setCorsAndSecurityHeaders,
  checkRateLimit: checkRateLimit,
  sendJson: sendJson,
  redirect: redirect,
  parseBody: parseBody
};
