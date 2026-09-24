require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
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

function anonymizeIp(ip) {
  if (!ip) return 'Unknown';
  if (ip.includes(':')) {
    const parts = ip.split(':');
    return parts.slice(0, 3).join(':') + ':****:****';
  }
  const parts = ip.split('.');
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.${parts[2]}.***`;
  }
  return ip;
}

// Telegram Notification Dispatcher
async function sendTelegramNotification(htmlMessage) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();

  if (!token || !chatId) {
    console.warn('[Telegram Notification] Skipped: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing in environment.');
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

    console.log('[Telegram Notification] Successfully delivered to Telegram chat.');
    return { success: true };
  } catch (err) {
    console.error('[Telegram Notification Error]', `Network/Fetch Error: ${err.message}`);
    return { success: false, error: err.message };
  }
}

// Email Notification Dispatcher
async function sendEmailNotification(subject, textBody, htmlBody) {
  const emailUser = (process.env.EMAIL_USER || 'selfeiudhayan@gmail.com').trim();
  const emailPassRaw = (process.env.EMAIL_PASSWORD || process.env.EMAIL_PASS || '').trim();
  const emailHost = (process.env.EMAIL_HOST || 'smtp.gmail.com').trim();
  const emailPort = parseInt((process.env.EMAIL_PORT || '465').trim(), 10);
  const destEmail = 'selfeiudhayan@gmail.com';

  console.log('[Email Diagnostics] EMAIL_USER present:', !!emailUser, '| EMAIL_PASSWORD present:', !!emailPassRaw, '| SMTP Host:', emailHost, '| Port:', emailPort, '| Secure:', emailPort === 465);

  if (!emailUser || !emailPassRaw) {
    console.warn('[Email Notification] Skipped: EMAIL_PASSWORD / EMAIL_PASS missing in environment.');
    return { success: false, reason: 'Missing EMAIL_PASSWORD' };
  }

  const emailPass = emailPassRaw.replace(/\s+/g, '');

  console.log('[Email Diagnostics] SMTP authentication attempt started...');
  try {
    const isGmail = emailHost.includes('gmail.com');
    const transporter = nodemailer.createTransport(
      isGmail
        ? {
            service: 'gmail',
            auth: {
              user: emailUser,
              pass: emailPass,
            },
          }
        : {
            host: emailHost,
            port: emailPort,
            secure: emailPort === 465,
            auth: {
              user: emailUser,
              pass: emailPass,
            },
          }
    );

    const info = await transporter.sendMail({
      from: `"ARS UDHAYAN SOC Console" <${emailUser}>`,
      to: destEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });

    console.log('[Email Notification] SMTP authentication SUCCESS! Message sent to', destEmail, `(Message ID: ${info.messageId})`);
    return { success: true };
  } catch (err) {
    console.error('[Email Notification Error] SMTP authentication FAILURE:');
    console.error(`  - Message: ${err.message}`);
    if (err.code) console.error(`  - Error Code: ${err.code}`);
    if (err.responseCode) console.error(`  - Response Code: ${err.responseCode}`);
    if (err.command) console.error(`  - Failed Command: ${err.command}`);
    return { success: false, error: err.message, code: err.code, responseCode: err.responseCode };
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
    let { name, userAgent } = req.body || {};
    if (!name || typeof name !== 'string') name = 'Anonymous Visitor';
    name = name.trim().slice(0, 60);
    if (!name) name = 'Anonymous Visitor';

    console.log('[Visitor API] Request received');
    console.log(`[Visitor API] Visitor name received: ${name}`);

    const cleanUserAgent = typeof userAgent === 'string' ? userAgent.slice(0, 150) : (req.headers && req.headers['user-agent'] ? req.headers['user-agent'].slice(0, 150) : 'Unknown');
    const clientIp = (req.headers && req.headers['x-forwarded-for']) || (req.socket && req.socket.remoteAddress) || 'Unknown';
    const safeIp = anonymizeIp(clientIp);

    const timestamp = new Date();
    const visitId = 'soc-' + crypto.randomBytes(4).toString('hex');
    const { date: istDate, time: istTime } = getFormattedISTDateTime(timestamp);

    let totalCount = 1;
    try {
      const dataDir = path.join(process.cwd(), 'data');
      const statsFile = path.join(dataDir, 'stats.json');
      const visitorsFile = path.join(dataDir, 'visitors.json');

      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

      let stats = { totalVisitors: 0, registeredVisitors: 0 };
      if (fs.existsSync(statsFile)) {
        stats = JSON.parse(fs.readFileSync(statsFile, 'utf8'));
      }
      stats.totalVisitors = (stats.totalVisitors || 0) + 1;
      stats.registeredVisitors = (stats.registeredVisitors || 0) + 1;
      stats.lastUpdated = timestamp.toISOString();
      fs.writeFileSync(statsFile, JSON.stringify(stats, null, 2), 'utf8');
      totalCount = stats.totalVisitors;

      let logs = [];
      if (fs.existsSync(visitorsFile)) {
        logs = JSON.parse(fs.readFileSync(visitorsFile, 'utf8'));
      }
      logs.push({
        visitId,
        visitorNumber: totalCount,
        name,
        ip: safeIp,
        userAgent: cleanUserAgent,
        timestamp: timestamp.toISOString(),
        dateIST: istDate,
        timeIST: istTime,
      });
      if (logs.length > 500) logs = logs.slice(-500);
      fs.writeFileSync(visitorsFile, JSON.stringify(logs, null, 2), 'utf8');
    } catch (e) {
      // Ephemeral fallback
    }

    const telegramMsg = [
      `🚨 <b>NEW PORTFOLIO VISITOR</b>`,
      `👤 <b>Name:</b> ${escapeHtml(name)}`,
      `🌐 <b>Portfolio:</b> ARS UDHAYAN`,
      `📅 <b>Date:</b> ${istDate}`,
      `⏰ <b>Time:</b> ${istTime}`,
      `🆔 <b>Visit ID:</b> <code>${escapeHtml(visitId)}</code>`,
      `📊 <b>Total Visitors:</b> ${totalCount}`,
      `🟢 <b>Status:</b> Portfolio Entered`,
    ].join('\n');

    const emailSubject = `🚨 New Portfolio Visitor — ARS UDHAYAN`;
    const emailText = `New visitor entered your portfolio.\n\nVisitor Name: ${name}\nDate: ${istDate}\nTime: ${istTime}\nVisit ID: ${visitId}\nTotal Portfolio Visitors: ${totalCount}\nPortfolio: ARS UDHAYAN Cybersecurity Portfolio\nStatus: New Visit`;
    const emailHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #060b18; color: #f1f5f9; padding: 24px; border-radius: 8px; border: 1px solid #00f0ff; max-width: 580px;">
        <h2 style="color: #00f0ff; margin-top: 0;">🚨 NEW PORTFOLIO VISITOR</h2>
        <p><strong>Visitor Name:</strong> ${escapeHtml(name)}</p>
        <p><strong>Date:</strong> ${istDate}</p>
        <p><strong>Time:</strong> ${istTime}</p>
        <p><strong>Visit ID:</strong> <code>${escapeHtml(visitId)}</code></p>
        <p><strong>Total Visitors:</strong> ${totalCount}</p>
        <p><strong>Status:</strong> 🟢 Portfolio Entered</p>
      </div>
    `;

    const [tgResult, emailResult] = await Promise.all([
      sendTelegramNotification(telegramMsg),
      sendEmailNotification(emailSubject, emailText, emailHtml),
    ]);

    console.log(`[Visitor API] Telegram notification: ${tgResult && tgResult.success ? 'SENT' : 'FAILED'}`);
    console.log(`[Visitor API] Email notification: ${emailResult && emailResult.success ? 'SENT' : 'FAILED'}`);
    console.log(`[Visitor API] Registration response returned for: ${name} (Visitor #${totalCount})`);

    return res.status(200).json({
      success: true,
      visitId,
      visitorNumber: totalCount,
      name,
      notifications: {
        telegram: !!(tgResult && tgResult.success),
        email: !!(emailResult && emailResult.success),
      },
    });
  } catch (err) {
    console.error('[Visitor API Error]', err.message || err);
    return res.status(500).json({ error: 'Internal Error' });
  }
};
