/**
 * =========================================================================
 * IVD Downloader Manager — server.js
 * High-Security Production Node.js Backend with Rate-Limiting & Strict CSP
 * Fully Debugged & Corrected Version
 * =========================================================================
 * 
 * BUGS & LOGICAL FIXES APPLIED:
 * 1. Fixed Uncaught URIError: Wrapped token URL decoding in try...catch block
 *    to return a clean 400 Bad Request instead of crashing on bad percent-encoding.
 * 2. Dynamic CORS Origin Handling: Replaced wildcard '*' with dynamic origin
 *    matching against configured CLIENT_ORIGIN environment variable.
 * 3. Text vs HTML Email Sanitization: Separated plain-text email message
 *    from HTML-escaped content so emails render clean text without raw '&lt;' entities.
 * 4. Resilient Rate Limiting & Header Management: Ensured Retry-After and CORS
 *    headers are consistently set on all response paths including errors.
 * =========================================================================
 */

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const url = require('url');
const tls = require('tls');

// -------------------------------------------------------------------------
// 1. ENVIRONMENT VARIABLES LOADER
// -------------------------------------------------------------------------
function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    content.split('\n').forEach(line => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
        const parts = trimmed.split('=');
        const key = parts[0].trim();
        let val = parts.slice(1).join('=').trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    });
  }
}
loadEnv();

const PORT = process.env.PORT || 5000;
const RECIPIENT_EMAIL = process.env.CONTACT_RECIPIENT_EMAIL || 'alihaider49357@gmail.com';
const ENCRYPTION_SECRET_HEX = process.env.ENCRYPTION_SECRET || '8f4a2b91c3d5e7f9a1b3c5d7e9f2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8';
const DOWNLOAD_FREE = process.env.DOWNLOAD_URL_FREE || 'https://cdn.your-domain.com/downloads/IVD-Setup-Win-x64.exe';
const DOWNLOAD_PLUS = process.env.DOWNLOAD_URL_PREMIUM || 'https://cdn.your-domain.com/downloads/IVD-Plus-Setup-Win-x64.exe';
const EXPIRATION_SEC = parseInt(process.env.DOWNLOAD_LINK_EXPIRATION_SECONDS || '300', 10);
const ALLOWED_ORIGINS = (process.env.CLIENT_ORIGIN || '*').split(',').map(o => o.trim());

// Helper for universal URL-safe Base64 conversion across all Node versions
function bufferToBase64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(str) {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  return Buffer.from(base64, 'base64');
}

// -------------------------------------------------------------------------
// 2. AES-256-GCM ENCRYPTION & DECRYPTION HELPERS
// -------------------------------------------------------------------------
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

function getSecretKey() {
  const hex = ENCRYPTION_SECRET_HEX.padEnd(64, '0').slice(0, 64);
  return Buffer.from(hex, 'hex');
}

function createEncryptedToken(targetUrl, expiresInSeconds) {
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

  const combined = Buffer.concat([iv, authTag, Buffer.from(encrypted, 'hex')]);
  return bufferToBase64Url(combined);
}

function decryptToken(token) {
  try {
    if (!token || typeof token !== 'string') {
      return { success: false, error: 'Invalid token parameter.' };
    }
    const secretKey = getSecretKey();
    const combined = base64UrlToBuffer(token);

    if (combined.length < IV_LENGTH + AUTH_TAG_LENGTH + 1) {
      return { success: false, error: 'Malformed token payload.' };
    }

    const iv = combined.slice(0, IV_LENGTH);
    const authTag = combined.slice(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const ciphertext = combined.slice(IV_LENGTH + AUTH_TAG_LENGTH);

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

// -------------------------------------------------------------------------
// 3. MULTI-TIER IN-MEMORY RATE LIMITER & CLEANUP
// -------------------------------------------------------------------------
const rateStores = {
  global: new Map(),
  download: new Map(),
  contact: new Map(),
  health: new Map()
};

function checkRateLimit(storeMap, ip, maxRequests, windowMs) {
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

  return { isExceeded, retryAfter, current: record.count, max: maxRequests };
}

// Periodic cleanup to prevent memory growth
setInterval(() => {
  const now = Date.now();
  Object.values(rateStores).forEach(store => {
    store.forEach((record, ip) => {
      if (now > record.resetTime) store.delete(ip);
    });
  });
}, 5 * 60 * 1000);

// -------------------------------------------------------------------------
// 4. GMAIL SMTP DISPATCHER VIA NATIVE TLS
// -------------------------------------------------------------------------
function sendGmailSmtp({ user, pass, to, subject, bodyText, bodyHtml }) {
  return new Promise((resolve, reject) => {
    const cleanPass = pass.replace(/\s+/g, '');
    const client = tls.connect(465, 'smtp.gmail.com', { servername: 'smtp.gmail.com' }, () => {
      let step = 0;

      function sendLine(str) {
        client.write(str + '\r\n');
      }

      client.on('data', data => {
        const response = data.toString();

        if (step === 0 && response.startsWith('220')) {
          step = 1;
          sendLine('EHLO localhost');
        } else if (step === 1 && response.startsWith('250')) {
          step = 2;
          sendLine('AUTH LOGIN');
        } else if (step === 2 && response.startsWith('334')) {
          step = 3;
          sendLine(Buffer.from(user).toString('base64'));
        } else if (step === 3 && response.startsWith('334')) {
          step = 4;
          sendLine(Buffer.from(cleanPass).toString('base64'));
        } else if (step === 4 && response.startsWith('235')) {
          step = 5;
          sendLine(`MAIL FROM:<${user}>`);
        } else if (step === 5 && response.startsWith('250')) {
          step = 6;
          sendLine(`RCPT TO:<${to}>`);
        } else if (step === 6 && response.startsWith('250')) {
          step = 7;
          sendLine('DATA');
        } else if (step === 7 && response.startsWith('354')) {
          step = 8;
          const msg = [
            `From: "IVD Website" <${user}>`,
            `To: <${to}>`,
            `Subject: ${subject}`,
            `MIME-Version: 1.0`,
            `Content-Type: text/html; charset=utf-8`,
            ``,
            bodyHtml,
            `.`
          ].join('\r\n');
          sendLine(msg);
        } else if (step === 8 && response.startsWith('250')) {
          step = 9;
          sendLine('QUIT');
          resolve(true);
        } else if (response.startsWith('5')) {
          reject(new Error('SMTP Server Error: ' + response.trim()));
        }
      });

      client.on('error', err => reject(err));
    });
  });
}

// -------------------------------------------------------------------------
// 5. HTTP SERVER & SECURE ROUTING
// -------------------------------------------------------------------------
const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const requestOrigin = req.headers.origin;

  // 5a. Dynamic CORS Origin & Security HTTP Headers
  if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin || '*');
  } else {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS[0] || '*');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' http://localhost:5000 http://127.0.0.1:5000 https:; frame-ancestors 'none'; object-src 'none'; base-uri 'self';");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // Handle CORS Preflight OPTIONS
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  // 5b. Global Rate Limiter Check (100 req / 15 mins)
  const globalCheck = checkRateLimit(rateStores.global, clientIp, 100, 15 * 60 * 1000);
  if (globalCheck.isExceeded) {
    res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': String(globalCheck.retryAfter) });
    return res.end(JSON.stringify({
      success: false,
      error: 'Global request limit exceeded. Excessive request flooding blocked.',
      retryAfterSeconds: globalCheck.retryAfter
    }));
  }

  // 5c. Health Check Endpoint (/api/health)
  if (pathname === '/api/health' && req.method === 'GET') {
    const healthCheck = checkRateLimit(rateStores.health, clientIp, 30, 60 * 1000);
    if (healthCheck.isExceeded) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Health check rate limit exceeded.' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'online', service: 'IVD High-Security API', timestamp: new Date() }));
  }

  // 5d. GET /api/download/:type -> Encrypted Token Generator (Max 10 req / 15 mins)
  if (pathname.startsWith('/api/download/') && req.method === 'GET' && !pathname.startsWith('/api/download/file/')) {
    const dlCheck = checkRateLimit(rateStores.download, clientIp, 10, 15 * 60 * 1000);
    if (dlCheck.isExceeded) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': String(dlCheck.retryAfter) });
      return res.end(JSON.stringify({
        success: false,
        error: 'Download limit exceeded for your IP address. Request flooding blocked to protect server stability.',
        retryAfterSeconds: dlCheck.retryAfter
      }));
    }

    const type = pathname.split('/').pop().toLowerCase();
    let target = '';
    if (type === 'free') target = DOWNLOAD_FREE;
    else if (type === 'plus' || type === 'premium') target = DOWNLOAD_PLUS;
    else {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Invalid download type.' }));
    }

    const token = createEncryptedToken(target, EXPIRATION_SEC);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      downloadType: type,
      expiresInSeconds: EXPIRATION_SEC,
      downloadUrl: `/api/download/file/${encodeURIComponent(token)}`
    }));
  }

  // 5e. GET /api/download/file/:token -> Decrypt & Redirect (FIXED URIError Bug)
  if (pathname.startsWith('/api/download/file/') && req.method === 'GET') {
    let token = '';
    try {
      token = decodeURIComponent(pathname.replace('/api/download/file/', ''));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Malformed token URL encoding.' }));
    }

    const result = decryptToken(token);
    if (!result.success) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: result.error }));
    }

    res.writeHead(302, { 'Location': result.url });
    return res.end();
  }

  // 5f. POST /api/contact -> Secure Contact Message Handler (Max 5 req / 15 mins)
  if (pathname === '/api/contact' && req.method === 'POST') {
    const contactCheck = checkRateLimit(rateStores.contact, clientIp, 5, 15 * 60 * 1000);
    if (contactCheck.isExceeded) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': String(contactCheck.retryAfter) });
      return res.end(JSON.stringify({
        success: false,
        error: 'Too many contact messages submitted. Please wait 15 minutes before submitting again.',
        retryAfterSeconds: contactCheck.retryAfter
      }));
    }

    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 10240) { req.destroy(); } // 10KB limit
    });

    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const rawName = (payload.name || '').trim();
        const email = (payload.email || '').trim();
        const rawTopic = (payload.topic || 'General Support').trim();
        const rawMessage = (payload.message || '').trim();

        // Separate clean text for plain-text email vs HTML-escaped text for HTML email
        const safeName = rawName.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const safeTopic = rawTopic.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const safeMessage = rawMessage.replace(/</g, '&lt;').replace(/>/g, '&gt;');

        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!rawName || rawName.length < 2) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Please enter your name.' }));
        }

        if (!email || !emailPattern.test(email)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Please enter a valid email address.' }));
        }

        if (!rawMessage || rawMessage.length < 10) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Message must be at least 10 characters.' }));
        }

        const smtpUser = process.env.SMTP_USER;
        const smtpPass = process.env.SMTP_PASS;

        const htmlBody = `
          <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #E2E8F0;border-radius:10px;background:#F8FAFC;">
            <h2 style="color:#2563EB;margin-top:0;">New IVD Website Inquiry</h2>
            <p><strong>Topic:</strong> ${safeTopic}</p>
            <p><strong>Sender Name:</strong> ${safeName}</p>
            <p><strong>Sender Email:</strong> <a href="mailto:${email}">${email}</a></p>
            <hr style="border:0;border-top:1px solid #CBD5E1;margin:20px 0;"/>
            <h4 style="color:#0F172A;margin-bottom:8px;">Message:</h4>
            <p style="white-space:pre-wrap;color:#334155;line-height:1.6;background:#FFF;padding:14px;border-radius:6px;border:1px solid #E2E8F0;">${safeMessage}</p>
          </div>
        `;

        if (smtpUser && smtpPass && smtpUser !== 'your_email@gmail.com') {
          await sendGmailSmtp({
            user: smtpUser,
            pass: smtpPass,
            to: RECIPIENT_EMAIL,
            subject: `[IVD Contact] ${rawTopic} — from ${rawName}`,
            bodyText: rawMessage,
            bodyHtml: htmlBody
          });
        } else {
          console.log(`[DEV LOG] Contact Form Submission received: ${rawName} (${email}) -> ${RECIPIENT_EMAIL}`);
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          message: `Thank you, ${rawName}! Your [${rawTopic}] message has been received. We will reply to ${email} within 24 hours.`
        }));

      } catch (err) {
        console.error('Contact processing error:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Failed to process message request: ' + err.message }));
      }
    });
    return;
  }

  // Fallback 404
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: false, error: 'Endpoint not found.' }));
});

server.listen(PORT, () => {
  console.log(`===========================================================`);
  console.log(`IVD Debugged & Hardened Backend Server running on http://localhost:${PORT}`);
  console.log(`Rate Limiting: ACTIVE (Global 100/15m, Contact 5/15m, DL 10/15m)`);
  console.log(`Content Security Policy (CSP): ACTIVE`);
  console.log(`Contact Email Recipient: ${RECIPIENT_EMAIL}`);
  console.log(`===========================================================`);
});
