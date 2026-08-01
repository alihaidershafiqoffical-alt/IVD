/**
 * =========================================================================
 * IVD Downloader — utils/email.js
 * SMTP Email Transport Helper using Nodemailer with TLS Fallback
 * Compatible with Serverless Functions
 * =========================================================================
 */

let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (e) {
  // Nodemailer will be installed via package.json / Vercel deployment
}
const tls = require('tls');

/**
 * Sends a contact inquiry email via SMTP
 */
async function sendContactEmail(opts) {
  const name = opts.name;
  const email = opts.email;
  const topic = opts.topic;
  const message = opts.message;
  const htmlBody = opts.htmlBody;

  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const recipient = process.env.CONTACT_RECIPIENT_EMAIL || 'alihaider49357@gmail.com';

  if (!user || !pass || user === 'your_email@gmail.com') {
    console.log('[DEV LOG] Contact Form Submission received from ' + name + ' (' + email + ') -> ' + recipient);
    return { success: true, devMode: true };
  }

  const cleanPass = pass.replace(/\s+/g, '');
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  if (nodemailer) {
    try {
      const transporter = nodemailer.createTransport({
        host: host,
        port: port,
        secure: secure,
        auth: {
          user: user,
          pass: cleanPass
        }
      });

      await transporter.sendMail({
        from: '"IVD Website" <' + user + '>',
        to: recipient,
        replyTo: email,
        subject: '[IVD Contact] ' + topic + ' — from ' + name,
        text: message,
        html: htmlBody
      });

      return { success: true };
    } catch (err) {
      console.error('Nodemailer failed, attempting direct TLS transport:', err.message);
    }
  }

  return new Promise(function (resolve, reject) {
    const client = tls.connect(465, 'smtp.gmail.com', { servername: 'smtp.gmail.com' }, function () {
      let step = 0;
      function sendLine(str) { client.write(str + '\r\n'); }

      client.on('data', function (data) {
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
          sendLine('MAIL FROM:<' + user + '>');
        } else if (step === 5 && response.startsWith('250')) {
          step = 6;
          sendLine('RCPT TO:<' + recipient + '>');
        } else if (step === 6 && response.startsWith('250')) {
          step = 7;
          sendLine('DATA');
        } else if (step === 7 && response.startsWith('354')) {
          step = 8;
          const msg = [
            'From: "IVD Website" <' + user + '>',
            'To: <' + recipient + '>',
            'Reply-To: <' + email + '>',
            'Subject: [IVD Contact] ' + topic + ' — from ' + name,
            'MIME-Version: 1.0',
            'Content-Type: text/html; charset=utf-8',
            '',
            htmlBody,
            '.'
          ].join('\r\n');
          sendLine(msg);
        } else if (step === 8 && response.startsWith('250')) {
          step = 9;
          sendLine('QUIT');
          resolve({ success: true });
        } else if (response.startsWith('5')) {
          reject(new Error('SMTP Server Error: ' + response.trim()));
        }
      });

      client.on('error', function (e) { reject(e); });
    });
  });
}

module.exports = {
  sendContactEmail: sendContactEmail
};
