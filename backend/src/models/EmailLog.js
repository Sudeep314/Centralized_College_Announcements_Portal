import mongoose from 'mongoose';

/**
 * Tracks every email dispatch triggered from CampusNotice
 * and maintains history of recently used recipient email addresses.
 */
const emailLogSchema = new mongoose.Schema(
  {
    announcementId: {
      type: Number,
      ref: 'Announcement',
      default: null,
    },
    announcementTitle: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      default: 'General',
      trim: true,
    },
    recipients: {
      type: [String],
      required: true,
      default: [],
    },
    subject: {
      type: String,
      required: true,
      trim: true,
    },
    attachmentCount: {
      type: Number,
      default: 0,
    },
    linkCount: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['sent', 'failed'],
      default: 'sent',
    },
    errorMessage: {
      type: String,
      default: null,
    },
    messageId: {
      type: String,
      default: null,
    },
    sentAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        ret.id = ret._id;
        return ret;
      },
    },
  }
);

emailLogSchema.index({ sentAt: -1 });
emailLogSchema.index({ status: 1, sentAt: -1 });

const EmailLog = mongoose.model('EmailLog', emailLogSchema);

export default EmailLog;
