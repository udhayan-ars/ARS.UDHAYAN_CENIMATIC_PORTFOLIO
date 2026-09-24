require('dotenv').config();
const nodemailer = require('nodemailer');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getFormattedISTDateTime(dateObj = new Date()) {
  try {
    const dateStr = dateObj.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    const timeStr = dateObj.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    });
    return { date: dateStr, time: timeStr + ' IST' };
  } catch (e) {
    return { date: dateObj.toISOString().split('T')[0], time: dateObj.toTimeString().split(' ')[0] + ' UTC' };
  }
}

async function sendTelegramNotification(htmlMessage) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.warn('[Telegram Notification] Skipped: Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID.');
    return { success: false, reason: 'Missing credentials' };
  }

  try {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlMessage,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      console.error('[Telegram Notification Error]', `HTTP Status: ${res.status}`, `Description: ${data.description || 'Unknown error'}`);
      return { success: false, status: res.status, error: data.description };
    }
    console.log('[Telegram Notification] Contact message relayed to Telegram chat.');
    return { success: true };
  } catch (err) {
    console.error('[Telegram Notification Error]', `Network Error: ${err.message}`);
    return { success: false, error: err.message };
  }
}

async function sendEmailNotification(subject, textBody, htmlBody) {
  const emailUser = process.env.EMAIL_USER || 'selfeiudhayan@gmail.com';
  const emailPass = process.env.EMAIL_PASSWORD || process.env.EMAIL_PASS;
  const emailHost = process.env.EMAIL_HOST || 'smtp.gmail.com';
  const emailPort = parseInt(process.env.EMAIL_PORT || '465', 10);
  const destEmail = 'selfeiudhayan@gmail.com';

  if (!emailUser || !emailPass) {
    console.warn('[Email Notification] Skipped: Missing EMAIL_PASSWORD.');
    return { success: false, reason: 'Missing EMAIL_PASSWORD' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: emailHost,
      port: emailPort,
      secure: emailPort === 465,
      auth: { user: emailUser, pass: emailPass },
    });

    const info = await transporter.sendMail({
      from: `"ARS UDHAYAN SOC Console" <${emailUser}>`,
      to: destEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });
    console.log('[Email Notification] Contact message relayed to', destEmail, `(Message ID: ${info.messageId})`);
    return { success: true };
  } catch (err) {
    console.error('[Email Notification Error]', `SMTP Error: ${err.message}`);
    return { success: false, error: err.message };
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    let { name, contact, message } = req.body || {};
    if (!name || typeof name !== 'string') name = 'Anonymous Dispatcher';
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message content is required.' });
    }

    name = name.trim().slice(0, 60);
    contact = typeof contact === 'string' ? contact.trim().slice(0, 100) : 'Not provided';
    message = message.trim().slice(0, 1000);

    const timestamp = new Date();
    const { date: istDate, time: istTime } = getFormattedISTDateTime(timestamp);

    const telegramMsg = [
      `⚡ <b>[SOC DIRECT DISPATCH] Incoming Message</b>`,
      ``,
      `👤 <b>From:</b> ${escapeHtml(name)}`,
      `📞 <b>Contact:</b> ${escapeHtml(contact)}`,
      `📅 <b>Date:</b> ${istDate}`,
      `⏰ <b>Time:</b> ${istTime}`,
      ``,
      `💬 <b>Message:</b>`,
      `<blockquote>${escapeHtml(message)}</blockquote>`,
    ].join('\n');

    const emailSubject = `⚡ [SOC Dispatch] Transmission from ${name}`;
    const emailText = `SOC Direct Dispatch Transmission:\n\nFrom: ${name}\nContact: ${contact}\nDate: ${istDate}\nTime: ${istTime}\n\nMessage:\n${message}`;
    const emailHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #060b18; color: #f1f5f9; padding: 24px; border-radius: 8px; border: 1px solid #f59e0b; max-width: 580px;">
        <h2 style="color: #f59e0b; margin-top: 0; font-size: 18px;">⚡ [SOC DIRECT DISPATCH] Incoming Transmission</h2>
        <p><strong>From:</strong> ${escapeHtml(name)}</p>
        <p><strong>Contact:</strong> ${escapeHtml(contact)}</p>
        <p><strong>Timestamp:</strong> ${istDate} at ${istTime}</p>
        <div style="background: #0f172a; border-left: 4px solid #f59e0b; padding: 14px; margin-top: 14px; border-radius: 4px; white-space: pre-wrap; color: #e2e8f0;">${escapeHtml(message)}</div>
      </div>
    `;

    const [tgResult, emailResult] = await Promise.all([
      sendTelegramNotification(telegramMsg),
      sendEmailNotification(emailSubject, emailText, emailHtml),
    ]);

    return res.status(200).json({
      success: true,
      message: 'Transmission successfully relayed to SOC console.',
      notifications: {
        telegram: !!(tgResult && tgResult.success),
        email: !!(emailResult && emailResult.success),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: 'Internal Error' });
  }
};
