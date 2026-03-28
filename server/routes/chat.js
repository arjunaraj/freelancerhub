const express = require('express');
const router = express.Router();
const { db } = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/chat/conversations - Get all conversations for current user
router.get('/conversations', authenticate, (req, res) => {
    try {
        const conversations = db.prepare(`
            SELECT c.*, 
                   j.title as job_title, j.status as job_status,
                   CASE WHEN c.user1_id = ? THEN u2.full_name ELSE u1.full_name END as other_name,
                   CASE WHEN c.user1_id = ? THEN u2.avatar ELSE u1.avatar END as other_avatar,
                   CASE WHEN c.user1_id = ? THEN u2.id ELSE u1.id END as other_id,
                   CASE WHEN c.user1_id = ? THEN u2.is_online ELSE u1.is_online END as other_online,
                   (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.receiver_id = ? AND m.is_read = 0) as unread_count
            FROM conversations c
            JOIN users u1 ON c.user1_id = u1.id
            JOIN users u2 ON c.user2_id = u2.id
            LEFT JOIN jobs j ON c.job_id = j.id
            WHERE c.user1_id = ? OR c.user2_id = ?
            ORDER BY c.last_message_at DESC
        `).all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);

        res.json({ conversations });
    } catch (error) {
        console.error('Get conversations error:', error);
        res.status(500).json({ error: 'Failed to fetch conversations' });
    }
});

// GET /api/chat/messages/:conversationId - Get messages in a conversation
router.get('/messages/:conversationId', authenticate, (req, res) => {
    try {
        const { conversationId } = req.params;
        const { page, limit: lim } = req.query;

        // Verify user is part of conversation
        const conversation = db.prepare('SELECT * FROM conversations WHERE id = ? AND (user1_id = ? OR user2_id = ?)').get(conversationId, req.user.id, req.user.id);
        if (!conversation) {
            return res.status(403).json({ error: 'Not part of this conversation' });
        }

        const limitNum = parseInt(lim) || 50;
        const pageNum = parseInt(page) || 1;
        const offset = (pageNum - 1) * limitNum;

        const messages = db.prepare(`
            SELECT m.*, u.full_name as sender_name, u.avatar as sender_avatar
            FROM messages m
            JOIN users u ON m.sender_id = u.id
            WHERE m.conversation_id = ?
            ORDER BY m.created_at DESC
            LIMIT ? OFFSET ?
        `).all(conversationId, limitNum, offset);

        // Mark messages as read
        db.prepare('UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND receiver_id = ? AND is_read = 0')
            .run(conversationId, req.user.id);

        res.json({ messages: messages.reverse(), conversation });
    } catch (error) {
        console.error('Get messages error:', error);
        res.status(500).json({ error: 'Failed to fetch messages' });
    }
});

// POST /api/chat/messages - Send a message
router.post('/messages', authenticate, (req, res) => {
    try {
        const { conversation_id, receiver_id, message, message_type, job_id } = req.body;

        if (!message || !receiver_id) {
            return res.status(400).json({ error: 'Message and receiver are required' });
        }

        let convId = conversation_id;

        // Create conversation if doesn't exist
        if (!convId) {
            convId = `direct_${Math.min(req.user.id, receiver_id)}_${Math.max(req.user.id, receiver_id)}`;
            if (job_id) convId = `job_${job_id}_${Math.min(req.user.id, receiver_id)}_${Math.max(req.user.id, receiver_id)}`;

            db.prepare(`
                INSERT OR IGNORE INTO conversations (id, user1_id, user2_id, job_id)
                VALUES (?, ?, ?, ?)
            `).run(convId, req.user.id, receiver_id, job_id || null);
        }

        // Insert message
        const result = db.prepare(`
            INSERT INTO messages (conversation_id, sender_id, receiver_id, job_id, message, message_type)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(convId, req.user.id, receiver_id, job_id || null, message, message_type || 'text');

        // Update conversation
        db.prepare(`
            UPDATE conversations SET last_message = ?, last_message_at = CURRENT_TIMESTAMP WHERE id = ?
        `).run(message.substring(0, 100), convId);

        const savedMessage = db.prepare(`
            SELECT m.*, u.full_name as sender_name, u.avatar as sender_avatar
            FROM messages m
            JOIN users u ON m.sender_id = u.id
            WHERE m.id = ?
        `).get(result.lastInsertRowid);

        res.status(201).json({ message: savedMessage, conversationId: convId });
    } catch (error) {
        console.error('Send message error:', error);
        res.status(500).json({ error: 'Failed to send message' });
    }
});

// GET /api/chat/unread - Get unread message count
router.get('/unread', authenticate, (req, res) => {
    try {
        const { total } = db.prepare('SELECT COUNT(*) as total FROM messages WHERE receiver_id = ? AND is_read = 0').get(req.user.id);
        res.json({ unread: total });
    } catch (error) {
        res.status(500).json({ error: 'Failed to get unread count' });
    }
});

module.exports = router;
