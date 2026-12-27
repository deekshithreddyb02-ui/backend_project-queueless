const mongoose = require('mongoose');
const Notification = require('../models/Notification');

const ALLOWED_TYPES = ['appointment', 'doctor', 'prescription', 'queue', 'system'];

const getMyNotifications = async (req, res, next) => {
  try {
    const { unreadOnly, limit = 30 } = req.query;
    const filter = { userId: req.user.userId };

    if (String(unreadOnly) === 'true') {
      filter.isRead = false;
    }

    const parsedLimit = Math.max(1, Math.min(parseInt(limit, 10) || 30, 100));
    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(parsedLimit),
      Notification.countDocuments({ userId: req.user.userId, isRead: false }),
    ]);

    return res.status(200).json({ count: notifications.length, unreadCount, notifications });
  } catch (error) {
    return next(error);
  }
};

const createNotification = async (req, res, next) => {
  try {
    const { userId, title, message, type = 'system', relatedId = null } = req.body;

    if (!userId || !title || !message) {
      return res.status(400).json({ message: 'userId, title, and message are required.' });
    }
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Invalid userId.' });
    }
    if (!ALLOWED_TYPES.includes(String(type))) {
      return res.status(400).json({ message: `type must be one of: ${ALLOWED_TYPES.join(', ')}.` });
    }

    const notification = await Notification.create({
      userId,
      title: String(title).trim(),
      message: String(message).trim(),
      type: String(type),
      relatedId: relatedId ? String(relatedId).trim() : null,
    });

    return res.status(201).json({ message: 'Notification created.', notification });
  } catch (error) {
    return next(error);
  }
};

const markNotificationRead = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid notification ID.' });
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: id, userId: req.user.userId },
      { isRead: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ message: 'Notification not found.' });
    }

    return res.status(200).json({ message: 'Notification marked as read.', notification });
  } catch (error) {
    return next(error);
  }
};

const markAllNotificationsRead = async (req, res, next) => {
  try {
    const result = await Notification.updateMany(
      { userId: req.user.userId, isRead: false },
      { $set: { isRead: true } }
    );

    return res.status(200).json({
      message: 'All notifications marked as read.',
      updatedCount: result.modifiedCount || 0,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getMyNotifications,
  createNotification,
  markNotificationRead,
  markAllNotificationsRead,
};
