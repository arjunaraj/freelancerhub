const jwt = require('jsonwebtoken');
const { db } = require('./config/database');
const JWT_SECRET = process.env.JWT_SECRET || 'freelancer-hub-secret-key-dev-2024';

function initializeSocket(io) {
    // Track online users
    const onlineUsers = new Map();

    // Authentication middleware for socket
    io.use((socket, next) => {
        const token = socket.handshake.auth.token;
        if (!token) {
            return next(new Error('Authentication required'));
        }
        try {
            const decoded = jwt.verify(token, JWT_SECRET);
            const user = db.prepare('SELECT id, full_name, avatar, role FROM users WHERE id = ?').get(decoded.userId);
            if (!user) return next(new Error('User not found'));
            socket.user = user;
            next();
        } catch (err) {
            next(new Error('Invalid token'));
        }
    });

    io.on('connection', (socket) => {
        const userId = socket.user.id;
        console.log(`🔌 User connected: ${socket.user.full_name} (ID: ${userId})`);

        // Track user as online
        onlineUsers.set(userId, socket.id);
        db.prepare('UPDATE users SET is_online = 1 WHERE id = ?').run(userId);

        // Join user's personal room
        socket.join(`user_${userId}`);

        // Broadcast online status
        io.emit('user_online', { userId, name: socket.user.full_name });

        // Join conversation rooms
        const conversations = db.prepare('SELECT id FROM conversations WHERE user1_id = ? OR user2_id = ?').all(userId, userId);
        conversations.forEach(conv => {
            socket.join(`conv_${conv.id}`);
        });

        // Handle sending messages
        socket.on('send_message', (data) => {
            try {
                const { conversation_id, receiver_id, message, message_type, job_id } = data;

                let convId = conversation_id;

                // Create conversation if needed
                if (!convId) {
                    convId = `direct_${Math.min(userId, receiver_id)}_${Math.max(userId, receiver_id)}`;
                    if (job_id) convId = `job_${job_id}_${Math.min(userId, receiver_id)}_${Math.max(userId, receiver_id)}`;

                    db.prepare(`
                        INSERT OR IGNORE INTO conversations (id, user1_id, user2_id, job_id)
                        VALUES (?, ?, ?, ?)
                    `).run(convId, userId, receiver_id, job_id || null);

                    socket.join(`conv_${convId}`);
                }

                // Save message to DB
                const result = db.prepare(`
                    INSERT INTO messages (conversation_id, sender_id, receiver_id, job_id, message, message_type)
                    VALUES (?, ?, ?, ?, ?, ?)
                `).run(convId, userId, receiver_id, job_id || null, message, message_type || 'text');

                // Update conversation
                db.prepare('UPDATE conversations SET last_message = ?, last_message_at = CURRENT_TIMESTAMP WHERE id = ?')
                    .run(message.substring(0, 100), convId);

                const savedMsg = db.prepare(`
                    SELECT m.*, u.full_name as sender_name, u.avatar as sender_avatar
                    FROM messages m JOIN users u ON m.sender_id = u.id WHERE m.id = ?
                `).get(result.lastInsertRowid);

                // Emit to conversation room
                io.to(`conv_${convId}`).emit('new_message', savedMsg);

                // Send notification to receiver
                io.to(`user_${receiver_id}`).emit('message_notification', {
                    conversationId: convId,
                    senderName: socket.user.full_name,
                    message: message.substring(0, 50)
                });

            } catch (error) {
                console.error('Socket send_message error:', error);
                socket.emit('error', { message: 'Failed to send message' });
            }
        });

        // Handle joining a conversation room
        socket.on('join_conversation', (conversationId) => {
            socket.join(`conv_${conversationId}`);
            // Mark messages as read
            db.prepare('UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND receiver_id = ?')
                .run(conversationId, userId);
        });

        // Handle typing indicator
        socket.on('typing', (data) => {
            io.to(`conv_${data.conversationId}`).emit('user_typing', {
                userId,
                name: socket.user.full_name,
                conversationId: data.conversationId
            });
        });

        socket.on('stop_typing', (data) => {
            io.to(`conv_${data.conversationId}`).emit('user_stop_typing', {
                userId,
                conversationId: data.conversationId
            });
        });

        // Handle disconnect
        socket.on('disconnect', () => {
            console.log(`🔌 User disconnected: ${socket.user.full_name}`);
            onlineUsers.delete(userId);
            db.prepare('UPDATE users SET is_online = 0, last_seen = CURRENT_TIMESTAMP WHERE id = ?').run(userId);
            io.emit('user_offline', { userId });
        });
    });

    return io;
}

module.exports = { initializeSocket };
