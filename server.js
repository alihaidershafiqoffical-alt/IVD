/**
 * =========================================================================
 * IVD Downloader Manager — server.js
 * Local Development Server & Vercel Serverless Function Dispatcher
 * =========================================================================
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

// -------------------------------------------------------------------------
// 1. ENVIRONMENT VARIABLES LOADER (LOCAL DEV)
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

// Import Vercel Serverless Handlers
const healthHandler = require('./api/health');
const downloadTypeHandler = require('./api/download/[type]');
const downloadFileHandler = require('./api/download/file/[token]');
const contactHandler = require('./api/contact');

// Helper for serving static files in local dev mode
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function serveStaticFile(req, res, reqPath) {
  let safePath = reqPath === '/' ? '/index.html' : reqPath;
  const filePath = path.join(__dirname, safePath);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
    return true;
  }
  return false;
}

// Create HTTP Server for Local Development
const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  // Add query params to req.query for compatibility with Vercel serverless interface
  const queryObj = {};
  urlObj.searchParams.forEach((val, key) => { queryObj[key] = val; });
  req.query = req.query || queryObj;

  try {
    // 1. Health Endpoint
    if (pathname === '/api/health') {
      return await healthHandler(req, res);
    }

    // 2. Download File Decrypt Endpoint (/api/download/file/:token)
    if (pathname.startsWith('/api/download/file/')) {
      const token = pathname.replace('/api/download/file/', '');
      req.query.token = req.query.token || decodeURIComponent(token);
      return await downloadFileHandler(req, res);
    }

    // 3. Download Type Token Generator (/api/download/:type)
    if (pathname.startsWith('/api/download/')) {
      const type = pathname.replace('/api/download/', '');
      req.query.type = req.query.type || type;
      return await downloadTypeHandler(req, res);
    }

    // 4. Contact Form Endpoint (/api/contact)
    if (pathname === '/api/contact') {
      return await contactHandler(req, res);
    }

    // 5. Serve Static Assets locally
    if (req.method === 'GET' && serveStaticFile(req, res, pathname)) {
      return;
    }

    // 404 Fallback
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'Endpoint or file not found.' }));

  } catch (err) {
    console.error('Server execution error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Internal Server Error: ' + err.message }));
    }
  }
});

server.listen(PORT, () => {
  console.log(`===========================================================`);
  console.log(`IVD Local Dev Server & Vercel API Runner active on http://localhost:${PORT}`);
  console.log(`API Routes Mounted:`);
  console.log(`  - GET  /api/health`);
  console.log(`  - GET  /api/download/:type`);
  console.log(`  - GET  /api/download/file/:token`);
  console.log(`  - POST /api/contact`);
  console.log(`===========================================================`);
});
