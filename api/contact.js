/**
 * =========================================================================
 * Vercel Serverless Function — POST /api/contact
 * Secure Contact Form Submission Handler
 * =========================================================================
 */

const { setCorsAndSecurityHeaders, checkRateLimit, sendJson, parseBody } = require('../utils/serverless');
const { sendContactEmail } = require('../utils/email');

module.exports = async function handler(req, res) {
  if (setCorsAndSecurityHeaders(req, res)) return;

  if (req.method !== 'POST') {
    return sendJson(res, 405, { success: false, error: 'Method Not Allowed' });
  }

  const contactCheck = checkRateLimit('contact', req, 5, 15 * 60 * 1000);
  if (contactCheck.isExceeded) {
    return sendJson(res, 429, {
      success: false,
      error: 'Too many contact messages submitted. Please wait 15 minutes before submitting again.',
      retryAfterSeconds: contactCheck.retryAfter
    }, { 'Retry-After': String(contactCheck.retryAfter) });
  }

  try {
    const payload = await parseBody(req);
    const rawName = (payload.name || '').trim();
    const email = (payload.email || '').trim();
    const rawTopic = (payload.topic || 'General Support').trim();
    const rawMessage = (payload.message || '').trim();

    const safeName = rawName.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeTopic = rawTopic.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeMessage = rawMessage.replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!rawName || rawName.length < 2) {
      return sendJson(res, 400, { success: false, error: 'Please enter your name.' });
    }

    if (!email || !emailPattern.test(email)) {
      return sendJson(res, 400, { success: false, error: 'Please enter a valid email address.' });
    }

    if (!rawMessage || rawMessage.length < 10) {
      return sendJson(res, 400, { success: false, error: 'Message must be at least 10 characters.' });
    }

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

    await sendContactEmail({
      name: rawName,
      email: email,
      topic: rawTopic,
      message: rawMessage,
      htmlBody: htmlBody
    });

    return sendJson(res, 200, {
      success: true,
      message: `Thank you, ${rawName}! Your [${rawTopic}] message has been received. We will reply to ${email} within 24 hours.`
    });

  } catch (err) {
    console.error('Contact processing error:', err.message);
    return sendJson(res, 500, { success: false, error: 'Failed to process message request: ' + err.message });
  }
};
