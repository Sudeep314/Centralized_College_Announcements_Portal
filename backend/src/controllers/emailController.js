import Announcement from '../models/Announcement.js';
import EmailLog from '../models/EmailLog.js';
import {
  getRecentEmailActivity,
  parseRecipientEmails,
  sendAnnouncementEmail,
} from '../services/emailService.js';

/**
 * @desc    Get recent email dispatch logs and recently used recipient addresses
 * @route   GET /api/emails/recent
 * @access  Protected (Admin only)
 */
export const getRecentEmails = async (req, res, next) => {
  try {
    const limitLogs = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const activity = await getRecentEmailActivity(limitLogs, 20);

    res.status(200).json({
      success: true,
      message: 'Recent email activity retrieved successfully',
      data: activity,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Send an existing announcement via email to specified recipients
 * @route   POST /api/emails/send
 * @access  Protected (Admin only)
 */
export const sendEmailForAnnouncement = async (req, res, next) => {
  try {
    const { announcementId, recipients } = req.body;
    const id = parseInt(announcementId, 10);

    if (!id || id < 1) {
      return res.status(400).json({
        success: false,
        message: 'A valid positive announcementId is required',
      });
    }

    const { validEmails, invalidEmails } = parseRecipientEmails(recipients);
    if (invalidEmails.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Invalid email address(es): ${invalidEmails.join(', ')}`,
      });
    }
    if (validEmails.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'At least one valid recipient email address is required',
      });
    }

    const announcement = await Announcement.findById(id);
    if (!announcement) {
      return res.status(404).json({
        success: false,
        message: `Announcement not found with ID: ${id}`,
      });
    }

    const emailResult = await sendAnnouncementEmail({
      announcement,
      recipients: validEmails,
    });

    if (!emailResult.sent) {
      return res.status(502).json({
        success: false,
        message: `Failed to send email: ${emailResult.error}`,
        data: emailResult,
      });
    }

    res.status(200).json({
      success: true,
      message: `Email sent successfully to ${emailResult.recipients.length} recipient(s)`,
      data: emailResult,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete an email log entry by ID
 * @route   DELETE /api/emails/logs/:id
 * @access  Protected (Admin only)
 */
export const deleteEmailLog = async (req, res, next) => {
  try {
    const deleted = await EmailLog.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Email log entry not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Email log deleted successfully',
    });
  } catch (error) {
    next(error);
  }
};
