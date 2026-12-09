import nodemailer from 'nodemailer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import EmailLog from '../models/EmailLog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.join(__dirname, '../../uploads');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024; // Keep safely under Gmail's 25MB limit

/**
 * Escapes HTML special characters to prevent markup injection in email templates.
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Parses and validates recipient emails from a string or array.
 */
export function parseRecipientEmails(rawInput) {
  let rawList = [];

  if (Array.isArray(rawInput)) {
    rawList = rawInput.flatMap((item) => String(item || '').split(/[,;\n\r\s]+/));
  } else if (typeof rawInput === 'string') {
    rawList = rawInput.split(/[,;\n\r\s]+/);
  }

  const validSet = new Set();
  const invalidEmails = [];

  for (const entry of rawList) {
    const cleaned = entry.trim().toLowerCase();
    if (!cleaned) continue;
    if (EMAIL_REGEX.test(cleaned)) {
      validSet.add(cleaned);
    } else {
      invalidEmails.push(entry.trim());
    }
  }

  return {
    validEmails: Array.from(validSet),
    invalidEmails,
  };
}

/**
 * Creates a configured Nodemailer transporter using Gmail SMTP & App Password.
 */
function createTransporter() {
  const user = (process.env.EMAIL_USER || '').trim();
  const pass = (process.env.EMAIL_APP_PASSWORD || '').replace(/\s+/g, '');

  if (!user || !pass) {
    throw new Error('Email service is not configured. Missing EMAIL_USER or EMAIL_APP_PASSWORD in backend/.env');
  }

  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user,
      pass,
    },
  });
}

/**
 * Resolves locally uploaded files in backend/uploads to attach directly in the email.
 * Skips oversized batches cleanly so email delivery never fails due to size limits.
 */
function resolveAnnouncementAttachments(announcement) {
  const fileEntries = [];

  if (Array.isArray(announcement.files) && announcement.files.length > 0) {
    fileEntries.push(...announcement.files);
  } else if (announcement.fileUrl) {
    fileEntries.push({
      url: announcement.fileUrl,
      name: announcement.fileUrl.split('/').pop().split('?')[0],
    });
  }

  const attachments = [];
  const skippedRemoteOrLarge = [];
  let runningBytes = 0;

  for (const fileItem of fileEntries) {
    const rawUrl = fileItem?.url || '';
    if (!rawUrl) continue;

    // Extract filename only if served from local /uploads/
    const uploadsMatch = rawUrl.match(/\/uploads\/([^?#]+)/i);
    if (!uploadsMatch) {
      skippedRemoteOrLarge.push({
        name: fileItem.name || rawUrl,
        url: rawUrl,
      });
      continue;
    }

    const safeFilename = path.basename(decodeURIComponent(uploadsMatch[1]));
    const localPath = path.join(uploadsDir, safeFilename);

    if (!fs.existsSync(localPath)) {
      skippedRemoteOrLarge.push({
        name: fileItem.name || safeFilename,
        url: rawUrl,
      });
      continue;
    }

    const stat = fs.statSync(localPath);
    if (runningBytes + stat.size > MAX_TOTAL_ATTACHMENT_BYTES) {
      skippedRemoteOrLarge.push({
        name: fileItem.name || safeFilename,
        url: rawUrl,
      });
      continue;
    }

    runningBytes += stat.size;
    attachments.push({
      filename: fileItem.name || safeFilename,
      path: localPath,
    });
  }

  return { attachments, skippedRemoteOrLarge };
}

/**
 * Collects external document links from an announcement cleanly.
 */
function getAnnouncementLinks(announcement) {
  const links = [];
  if (Array.isArray(announcement.links) && announcement.links.length > 0) {
    for (const l of announcement.links) {
      if (l?.url) {
        links.push({
          label: l.label || l.url,
          url: l.url,
        });
      }
    }
  } else if (announcement.attachmentUrl && /^https?:\/\//i.test(announcement.attachmentUrl) && !announcement.attachmentUrl.includes('/uploads/')) {
    links.push({
      label: 'Attached Document Link',
      url: announcement.attachmentUrl,
    });
  }
  return links;
}

/**
 * Formats a date nicely for email output.
 */
function formatEmailDate(dateVal) {
  if (!dateVal) return null;
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Builds clean HTML body for the announcement email.
 */
function buildAnnouncementEmailHtml(announcement, { attachments, skippedRemoteOrLarge, links }) {
  const title = escapeHtml(announcement.title);
  const category = escapeHtml(announcement.category || 'General');
  const descriptionHtml = escapeHtml(announcement.description).replace(/\n/g, '<br>');
  const publishedStr = formatEmailDate(announcement.publishedAt || announcement.createdAt);
  const deadlineStr = formatEmailDate(announcement.deadline);
  const noticeId = announcement._id || announcement.id;

  const categoryColors = {
    Academics: { bg: '#dbeafe', text: '#1d4ed8' },
    Examinations: { bg: '#fee2e2', text: '#b91c1c' },
    Events: { bg: '#dcfce7', text: '#15803d' },
    General: { bg: '#f1f5f9', text: '#334155' },
  };
  const badgeStyle = categoryColors[announcement.category] || categoryColors.General;

  let linksHtml = '';
  if (links.length > 0 || skippedRemoteOrLarge.length > 0) {
    const items = [
      ...links.map(
        (l) =>
          `<li style="margin-bottom:6px;"><a href="${escapeHtml(l.url)}" style="color:#2563eb;text-decoration:underline;font-weight:500;">${escapeHtml(l.label)}</a> <span style="color:#64748b;font-size:12px;">(${escapeHtml(l.url)})</span></li>`
      ),
      ...skippedRemoteOrLarge.map(
        (f) =>
          `<li style="margin-bottom:6px;"><a href="${escapeHtml(f.url)}" style="color:#2563eb;text-decoration:underline;font-weight:500;">${escapeHtml(f.name)}</a></li>`
      ),
    ].join('');

    linksHtml = `
      <div style="margin-top:20px;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
        <div style="font-size:13px;font-weight:700;color:#0f172a;margin-bottom:8px;">Links &amp; Online Resources</div>
        <ul style="margin:0;padding-left:18px;font-size:14px;">${items}</ul>
      </div>
    `;
  }

  let attachmentsNoteHtml = '';
  if (attachments.length > 0) {
    const names = attachments.map((a) => `<li>${escapeHtml(a.filename)}</li>`).join('');
    attachmentsNoteHtml = `
      <div style="margin-top:16px;padding:12px 16px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;">
        <div style="font-size:13px;font-weight:700;color:#1e40af;margin-bottom:6px;">Attached Files (${attachments.length})</div>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:#1e3a8a;">${names}</ul>
      </div>
    `;
  }

  return `
    <div style="font-family:'Segoe UI',Arial,sans-serif;background-color:#f1f5f9;padding:24px 12px;color:#0f172a;">
      <div style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 12px rgba(15,23,42,0.06);">
        <div style="background:#0f172a;color:#ffffff;padding:18px 24px;">
          <div style="font-size:18px;font-weight:700;letter-spacing:0.2px;">CampusNotice</div>
          <div style="font-size:12px;color:#94a3b8;margin-top:2px;">Centralized College Announcements Portal</div>
        </div>

        <div style="padding:24px;">
          <div style="margin-bottom:12px;">
            <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:${badgeStyle.bg};color:${badgeStyle.text};">
              ${category}
            </span>
            ${
              announcement.pinned
                ? '<span style="display:inline-block;margin-left:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:#fef3c7;color:#b45309;">★ Pinned Notice</span>'
                : ''
            }
          </div>

          <h1 style="margin:0 0 12px 0;font-size:21px;line-height:1.35;color:#0f172a;">${title}</h1>

          <div style="font-size:13px;color:#475569;margin-bottom:16px;">
            ${publishedStr ? `<span><strong>Published:</strong> ${escapeHtml(publishedStr)}</span>` : ''}
            ${
              deadlineStr
                ? `<span style="display:inline-block;margin-left:12px;color:#b91c1c;"><strong>Deadline:</strong> ${escapeHtml(deadlineStr)}</span>`
                : ''
            }
          </div>

          <div style="font-size:15px;line-height:1.65;color:#1e293b;background:#ffffff;border-top:1px solid #e2e8f0;padding-top:16px;">
            ${descriptionHtml}
          </div>

          ${attachmentsNoteHtml}
          ${linksHtml}
        </div>

        <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 24px;font-size:12px;color:#64748b;">
          Sent via CampusNotice Admin Portal${noticeId ? ` • Notice #${escapeHtml(noticeId)}` : ''}
        </div>
      </div>
    </div>
  `;
}

/**
 * Builds plain-text fallback body for email clients that disable HTML.
 */
function buildAnnouncementEmailText(announcement, { attachments, skippedRemoteOrLarge, links }) {
  const lines = [
    `[CampusNotice - ${announcement.category || 'General'}] ${announcement.title}`,
    '',
    announcement.description || '',
    '',
  ];

  const publishedStr = formatEmailDate(announcement.publishedAt || announcement.createdAt);
  const deadlineStr = formatEmailDate(announcement.deadline);
  if (publishedStr) lines.push(`Published: ${publishedStr}`);
  if (deadlineStr) lines.push(`Deadline: ${deadlineStr}`);

  if (attachments.length > 0) {
    lines.push('', `Attached Files (${attachments.length}):`);
    attachments.forEach((a) => lines.push(`- ${a.filename}`));
  }

  if (links.length > 0 || skippedRemoteOrLarge.length > 0) {
    lines.push('', 'Links:');
    links.forEach((l) => lines.push(`- ${l.label}: ${l.url}`));
    skippedRemoteOrLarge.forEach((f) => lines.push(`- ${f.name}: ${f.url}`));
  }

  return lines.join('\n');
}

/**
 * Verifies SMTP login credentials against Gmail.
 */
export async function verifyEmailTransporter() {
  const transporter = createTransporter();
  await transporter.verify();
  return true;
}

/**
 * Sends an announcement email to the provided recipients and records an EmailLog in MongoDB.
 */
export async function sendAnnouncementEmail({ announcement, recipients }) {
  const { validEmails, invalidEmails } = parseRecipientEmails(recipients);

  if (validEmails.length === 0) {
    throw new Error('At least one valid recipient email address is required.');
  }
  if (invalidEmails.length > 0) {
    throw new Error(`Invalid email address(es): ${invalidEmails.join(', ')}`);
  }

  const fromUser = (process.env.EMAIL_USER || '').trim();
  const fromName = (process.env.EMAIL_FROM_NAME || 'CampusNotice Portal').trim();
  const subject = `[CampusNotice - ${announcement.category || 'General'}] ${announcement.title}`;

  const { attachments, skippedRemoteOrLarge } = resolveAnnouncementAttachments(announcement);
  const links = getAnnouncementLinks(announcement);

  const html = buildAnnouncementEmailHtml(announcement, {
    attachments,
    skippedRemoteOrLarge,
    links,
  });
  const text = buildAnnouncementEmailText(announcement, {
    attachments,
    skippedRemoteOrLarge,
    links,
  });

  const baseLog = {
    announcementId: announcement._id || announcement.id || null,
    announcementTitle: announcement.title,
    category: announcement.category || 'General',
    recipients: validEmails,
    subject,
    attachmentCount: attachments.length,
    linkCount: links.length,
    sentAt: new Date(),
  };

  try {
    const transporter = createTransporter();
    const info = await transporter.sendMail({
      from: `"${fromName}" <${fromUser}>`,
      to: validEmails.join(', '),
      subject,
      text,
      html,
      attachments,
    });

    const savedLog = await EmailLog.create({
      ...baseLog,
      status: 'sent',
      messageId: info.messageId || null,
    });

    return {
      sent: true,
      messageId: info.messageId,
      recipients: validEmails,
      attachmentCount: attachments.length,
      log: savedLog,
    };
  } catch (err) {
    const savedLog = await EmailLog.create({
      ...baseLog,
      status: 'failed',
      errorMessage: err.message || 'Email delivery failed',
    });

    return {
      sent: false,
      recipients: validEmails,
      error: err.message || 'Failed to send email',
      log: savedLog,
    };
  }
}

/**
 * Returns recent email logs and a deduplicated list of recently used recipient addresses.
 */
export async function getRecentEmailActivity(limitLogs = 25, limitRecipients = 20) {
  const logs = await EmailLog.find({})
    .sort({ sentAt: -1, _id: -1 })
    .limit(limitLogs)
    .lean();

  const seenRecipients = new Set();
  const recentRecipients = [];

  for (const log of logs) {
    if (!Array.isArray(log.recipients)) continue;
    for (const email of log.recipients) {
      const normalized = String(email || '').trim().toLowerCase();
      if (normalized && !seenRecipients.has(normalized)) {
        seenRecipients.add(normalized);
        recentRecipients.push(normalized);
        if (recentRecipients.length >= limitRecipients) break;
      }
    }
    if (recentRecipients.length >= limitRecipients) break;
  }

  return {
    logs,
    recentRecipients,
  };
}
