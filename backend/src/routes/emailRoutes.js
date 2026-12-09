import express from 'express';
import {
  deleteEmailLog,
  getRecentEmails,
  sendEmailForAnnouncement,
} from '../controllers/emailController.js';
import { requireAdmin } from '../middleware/adminAuth.js';

const router = express.Router();

// All email endpoints require admin authentication
router.use(requireAdmin);

// GET /api/emails/recent - list recent email logs and unique recipient history
router.get('/recent', getRecentEmails);

// POST /api/emails/send - send an existing announcement to specified recipients
router.post('/send', sendEmailForAnnouncement);

// DELETE /api/emails/logs/:id - remove a log entry
router.delete('/logs/:id', deleteEmailLog);

export default router;
