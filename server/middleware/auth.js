const jwt = require('jsonwebtoken');
const { db } = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'freelancer-hub-secret-key-dev-2024';

/**
 * Authentication middleware - verifies JWT token
 */
function authenticate(req, res, next) {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'No token provided. Please login.' });
        }

        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, JWT_SECRET);

        // Get user from database
        const user = db.prepare('SELECT id, email, full_name, role, is_verified, wallet_address, avatar, rating FROM users WHERE id = ?').get(decoded.userId);

        if (!user) {
            return res.status(401).json({ error: 'User not found. Please login again.' });
        }

        req.user = user;
        next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Token expired. Please login again.' });
        }
        return res.status(401).json({ error: 'Invalid token. Please login again.' });
    }
}

/**
 * Optional auth - attaches user if token present, but doesn't block
 */
function optionalAuth(req, res, next) {
    try {
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.split(' ')[1];
            const decoded = jwt.verify(token, JWT_SECRET);
            const user = db.prepare('SELECT id, email, full_name, role, is_verified, wallet_address, avatar, rating FROM users WHERE id = ?').get(decoded.userId);
            if (user) req.user = user;
        }
    } catch (e) {
        // Ignore errors - user just won't be attached
    }
    next();
}

/**
 * Role-based access control
 */
function authorize(...roles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Authentication required' });
        }
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: 'You do not have permission to perform this action' });
        }
        next();
    };
}

/**
 * Generate JWT token
 */
function generateToken(userId) {
    return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '7d' });
}

module.exports = { authenticate, optionalAuth, authorize, generateToken, JWT_SECRET };
