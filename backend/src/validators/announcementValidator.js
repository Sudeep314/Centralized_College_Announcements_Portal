import { body, param, validationResult } from 'express-validator';
import { parseRecipientEmails } from '../services/emailService.js';

const ALLOWED_CATEGORIES = ['Academics', 'Examinations', 'Events', 'General'];

const emailNotificationValidators = [
  body('sendEmail')
    .optional()
    .isBoolean()
    .withMessage('sendEmail must be a boolean value (true or false)')
    .toBoolean(),

  body('emailRecipients')
    .optional({ nullable: true })
    .custom((val, { req }) => {
      const shouldSend = req.body.sendEmail === true || req.body.sendEmail === 'true';
      if (!shouldSend && (!val || (Array.isArray(val) && val.length === 0))) {
        return true;
      }

      const { validEmails, invalidEmails } = parseRecipientEmails(val);
      if (invalidEmails.length > 0) {
        throw new Error(`Invalid email address(es): ${invalidEmails.join(', ')}`);
      }
      if (shouldSend && validEmails.length === 0) {
        throw new Error('At least one valid recipient email is required when sending via email');
      }
      return true;
    }),
];

/**
 * Middleware that inspects express-validator validation results
 * and immediately sends a formatted 400 Bad Request error if validation failed.
 */
export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed: Please check your input fields',
      errors: errors.array().map((err) => ({
        field: err.path || err.param,
        message: err.msg,
      })),
    });
  }
  next();
};

/**
 * Validation rules for creating a new announcement (POST /api/announcements)
 */
export const createAnnouncementValidator = [
  body('title')
    .trim()
    .notEmpty()
    .withMessage('Title is required')
    .isLength({ max: 150 })
    .withMessage('Title must not exceed 150 characters'),

  body('description')
    .trim()
    .notEmpty()
    .withMessage('Description is required')
    .isLength({ max: 3000 })
    .withMessage('Description must not exceed 3000 characters'),

  body('category')
    .trim()
    .notEmpty()
    .withMessage('Category is required')
    .isIn(ALLOWED_CATEGORIES)
    .withMessage(`Category must be one of: ${ALLOWED_CATEGORIES.join(', ')}`),

  body('publishedAt')
    .optional({ checkFalsy: true })
    .isISO8601()
    .toDate()
    .withMessage('publishedAt must be a valid ISO 8601 date string'),

  body('deadline')
    .optional({ nullable: true, checkFalsy: true })
    .isISO8601()
    .toDate()
    .withMessage('deadline must be a valid ISO 8601 date string'),

  body('sourceUrl')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isURL({ protocols: ['http', 'https'], require_protocol: true })
    .withMessage('sourceUrl must be a valid URL starting with http:// or https://'),

  body('attachmentUrl')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .custom((val) => {
      if (!val) return true;
      if (/^(https?:\/\/|data:|(\/)?uploads\/)[^\s]*$/i.test(val)) return true;
      throw new Error('attachmentUrl must be a valid URL, uploaded file path, or file data');
    }),

  body('fileUrl')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .custom((val) => {
      if (!val) return true;
      if (/^(https?:\/\/|data:|(\/)?uploads\/)[^\s]*$/i.test(val)) return true;
      throw new Error('fileUrl must be a valid URL or uploaded file path');
    }),

  body('files')
    .optional({ nullable: true })
    .isArray()
    .withMessage('files must be an array of file objects'),

  body('links')
    .optional({ nullable: true })
    .isArray()
    .withMessage('links must be an array of link objects'),

  body('pinned')
    .optional()
    .isBoolean()
    .withMessage('pinned must be a boolean value (true or false)')
    .toBoolean(),

  ...emailNotificationValidators,

  handleValidationErrors,
];

/**
 * Validation rules for updating an existing announcement (PUT /api/announcements/:id)
 */
export const updateAnnouncementValidator = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Announcement ID must be a positive integer (e.g. 1, 2, 3)')
    .toInt(),

  body('title')
    .optional()
    .trim()
    .notEmpty()
    .withMessage('Title cannot be empty')
    .isLength({ max: 150 })
    .withMessage('Title must not exceed 150 characters'),

  body('description')
    .optional()
    .trim()
    .notEmpty()
    .withMessage('Description cannot be empty')
    .isLength({ max: 3000 })
    .withMessage('Description must not exceed 3000 characters'),

  body('category')
    .optional()
    .trim()
    .isIn(ALLOWED_CATEGORIES)
    .withMessage(`Category must be one of: ${ALLOWED_CATEGORIES.join(', ')}`),

  body('publishedAt')
    .optional({ checkFalsy: true })
    .isISO8601()
    .toDate()
    .withMessage('publishedAt must be a valid ISO 8601 date string'),

  body('deadline')
    .optional({ nullable: true, checkFalsy: true })
    .isISO8601()
    .toDate()
    .withMessage('deadline must be a valid ISO 8601 date string'),

  body('sourceUrl')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isURL({ protocols: ['http', 'https'], require_protocol: true })
    .withMessage('sourceUrl must be a valid URL starting with http:// or https://'),

  body('attachmentUrl')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .custom((val) => {
      if (!val) return true;
      if (/^(https?:\/\/|data:|(\/)?uploads\/)[^\s]*$/i.test(val)) return true;
      throw new Error('attachmentUrl must be a valid URL, uploaded file path, or file data');
    }),

  body('fileUrl')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .custom((val) => {
      if (!val) return true;
      if (/^(https?:\/\/|data:|(\/)?uploads\/)[^\s]*$/i.test(val)) return true;
      throw new Error('fileUrl must be a valid URL or uploaded file path');
    }),

  body('files')
    .optional({ nullable: true })
    .isArray()
    .withMessage('files must be an array of file objects'),

  body('links')
    .optional({ nullable: true })
    .isArray()
    .withMessage('links must be an array of link objects'),

  body('pinned')
    .optional()
    .isBoolean()
    .withMessage('pinned must be a boolean value (true or false)')
    .toBoolean(),

  ...emailNotificationValidators,

  handleValidationErrors,
];

/**
 * Validation rules for routes with :id parameter (GET /api/announcements/:id, DELETE /api/announcements/:id)
 */
export const validateAnnouncementId = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Announcement ID must be a positive integer (e.g. 1, 2, 3)')
    .toInt(),
  handleValidationErrors,
];
