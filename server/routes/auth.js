const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../config/database');
const { authenticate, generateToken } = require('../middleware/auth');
const { sendVerificationEmail } = require('../services/email');

// POST /api/auth/register
router.post('/register', async (req, res) => {
    try {
        const { email, password, full_name, role, skills, hourly_rate, bio } = req.body;

        if (!email || !password || !full_name || !role) {
            return res.status(400).json({ error: 'All fields are required' });
        }

        if (!['client', 'freelancer'].includes(role)) {
            return res.status(400).json({ error: 'Role must be client or freelancer' });
        }

        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }

        // Check if user exists
        const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
        if (existing) {
            return res.status(400).json({ error: 'Email already registered' });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Generate verification token
        const verificationToken = uuidv4();
        const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        // Insert user
        const result = db.prepare(`
            INSERT INTO users (email, password, full_name, role, skills, hourly_rate, bio, verification_token, verification_expires)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            email,
            hashedPassword,
            full_name,
            role,
            JSON.stringify(skills || []),
            hourly_rate || 0,
            bio || '',
            verificationToken,
            verificationExpires
        );

        // Send verification email
        await sendVerificationEmail(email, full_name, verificationToken);

        // Generate token
        const token = generateToken(result.lastInsertRowid);

        const user = db.prepare('SELECT id, email, full_name, role, is_verified, wallet_address, avatar, rating, skills, bio, hourly_rate FROM users WHERE id = ?')
            .get(result.lastInsertRowid);

        res.status(201).json({
            message: 'Registration successful! Please check your email to verify your account.',
            token,
            user: { ...user, skills: JSON.parse(user.skills || '[]') }
        });
    } catch (error) {
        console.error('Register error:', error);
        res.status(500).json({ error: 'Server error during registration' });
    }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!user) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        // Update online status
        db.prepare('UPDATE users SET is_online = 1, last_seen = CURRENT_TIMESTAMP WHERE id = ?').run(user.id);

        const token = generateToken(user.id);

        res.json({
            message: 'Login successful',
            token,
            user: {
                id: user.id,
                email: user.email,
                full_name: user.full_name,
                role: user.role,
                is_verified: user.is_verified,
                wallet_address: user.wallet_address,
                avatar: user.avatar,
                rating: user.rating,
                skills: JSON.parse(user.skills || '[]'),
                bio: user.bio,
                hourly_rate: user.hourly_rate,
                total_earnings: user.total_earnings,
                total_spent: user.total_spent
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Server error during login' });
    }
});

// GET /api/auth/verify/:token
router.get('/verify/:token', (req, res) => {
    try {
        const { token } = req.params;

        const user = db.prepare('SELECT id, verification_expires FROM users WHERE verification_token = ?').get(token);

        if (!user) {
            return res.redirect('/?verified=invalid');
        }

        if (new Date(user.verification_expires) < new Date()) {
            return res.redirect('/?verified=expired');
        }

        db.prepare('UPDATE users SET is_verified = 1, verification_token = NULL, verification_expires = NULL WHERE id = ?').run(user.id);

        res.redirect('/?verified=success');
    } catch (error) {
        console.error('Verify error:', error);
        res.redirect('/?verified=error');
    }
});

// POST /api/auth/resend-verification
router.post('/resend-verification', authenticate, async (req, res) => {
    try {
        if (req.user.is_verified) {
            return res.json({ message: 'Email already verified' });
        }

        const verificationToken = uuidv4();
        const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        db.prepare('UPDATE users SET verification_token = ?, verification_expires = ? WHERE id = ?')
            .run(verificationToken, verificationExpires, req.user.id);

        const user = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(req.user.id);
        await sendVerificationEmail(user.email, user.full_name, verificationToken);

        res.json({ message: 'Verification email sent!' });
    } catch (error) {
        console.error('Resend verification error:', error);
        res.status(500).json({ error: 'Failed to resend verification email' });
    }
});

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
    try {
        const user = db.prepare(`
            SELECT id, email, full_name, role, is_verified, wallet_address, avatar, rating, 
                   total_reviews, skills, bio, hourly_rate, total_earnings, total_spent, created_at
            FROM users WHERE id = ?
        `).get(req.user.id);

        res.json({ user: { ...user, skills: JSON.parse(user.skills || '[]') } });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// PUT /api/auth/profile
router.put('/profile', authenticate, async (req, res) => {
    try {
        const { full_name, bio, skills, hourly_rate, wallet_address } = req.body;

        db.prepare(`
            UPDATE users SET 
                full_name = COALESCE(?, full_name),
                bio = COALESCE(?, bio),
                skills = COALESCE(?, skills),
                hourly_rate = COALESCE(?, hourly_rate),
                wallet_address = COALESCE(?, wallet_address),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(
            full_name || null,
            bio || null,
            skills ? JSON.stringify(skills) : null,
            hourly_rate || null,
            wallet_address || null,
            req.user.id
        );

        const user = db.prepare(`
            SELECT id, email, full_name, role, is_verified, wallet_address, avatar, rating, 
                   skills, bio, hourly_rate, total_earnings, total_spent
            FROM users WHERE id = ?
        `).get(req.user.id);

        res.json({
            message: 'Profile updated successfully',
            user: { ...user, skills: JSON.parse(user.skills || '[]') }
        });
    } catch (error) {
        console.error('Profile update error:', error);
        res.status(500).json({ error: 'Failed to update profile' });
    }
});

// POST /api/auth/logout
router.post('/logout', authenticate, (req, res) => {
    db.prepare('UPDATE users SET is_online = 0, last_seen = CURRENT_TIMESTAMP WHERE id = ?').run(req.user.id);
    res.json({ message: 'Logged out successfully' });
});

// GET /api/auth/users/:id - Get public profile of any user
router.get('/users/:id', (req, res) => {
    try {
        const user = db.prepare(`
            SELECT id, full_name, role, avatar, bio, skills, hourly_rate, rating, 
                   total_reviews, total_earnings, is_online, last_seen, created_at
            FROM users WHERE id = ?
        `).get(req.params.id);

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.json({ user: { ...user, skills: JSON.parse(user.skills || '[]') } });
    } catch (error) {
        console.error('Get user error:', error);
        res.status(500).json({ error: 'Failed to fetch user' });
    }
});

// GET /api/auth/users - Search/list users (freelancers)
router.get('/users', (req, res) => {
    try {
        const { role, search, page, limit: lim } = req.query;
        const limitNum = parseInt(lim) || 20;
        const pageNum = parseInt(page) || 1;
        const offset = (pageNum - 1) * limitNum;

        let query = `
            SELECT id, full_name, role, avatar, bio, skills, hourly_rate, rating, 
                   total_reviews, is_online, created_at
            FROM users WHERE 1=1
        `;
        const params = [];

        if (role) {
            query += ' AND role = ?';
            params.push(role);
        }

        if (search) {
            query += ' AND (full_name LIKE ? OR bio LIKE ? OR skills LIKE ?)';
            params.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }

        query += ' ORDER BY rating DESC, created_at DESC LIMIT ? OFFSET ?';
        params.push(limitNum, offset);

        const users = db.prepare(query).all(...params);

        res.json({
            users: users.map(u => ({ ...u, skills: JSON.parse(u.skills || '[]') }))
        });
    } catch (error) {
        console.error('List users error:', error);
        res.status(500).json({ error: 'Failed to fetch users' });
    }
});

module.exports = router;
