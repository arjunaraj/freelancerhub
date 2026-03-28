const express = require('express');
const router = express.Router();
const { db } = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');
const { sendJobNotification, sendStatusUpdate } = require('../services/email');
const { creditWallet } = require('./wallet');

// ─── IMPORTANT: Static sub-routes MUST come before /:id ───

// GET /api/jobs/my/posted - Get client's posted jobs
router.get('/my/posted', authenticate, (req, res) => {
    try {
        const jobs = db.prepare(`
            SELECT j.*, u.full_name as freelancer_name, u.avatar as freelancer_avatar,
                   (SELECT COUNT(*) FROM proposals WHERE job_id = j.id) as proposal_count
            FROM jobs j
            LEFT JOIN users u ON j.freelancer_id = u.id
            WHERE j.client_id = ?
            ORDER BY j.created_at DESC
        `).all(req.user.id);

        res.json({ jobs: jobs.map(j => ({ ...j, skills_required: JSON.parse(j.skills_required || '[]') })) });
    } catch (error) {
        console.error('Get posted jobs error:', error);
        res.status(500).json({ error: 'Failed to fetch jobs' });
    }
});

// GET /api/jobs/my/applied - Get freelancer's applied jobs
router.get('/my/applied', authenticate, (req, res) => {
    try {
        const jobs = db.prepare(`
            SELECT j.*, p.status as proposal_status, p.proposed_amount, p.cover_letter,
                   u.full_name as client_name, u.avatar as client_avatar
            FROM proposals p
            JOIN jobs j ON p.job_id = j.id
            JOIN users u ON j.client_id = u.id
            WHERE p.freelancer_id = ?
            ORDER BY p.created_at DESC
        `).all(req.user.id);

        res.json({ jobs: jobs.map(j => ({ ...j, skills_required: JSON.parse(j.skills_required || '[]') })) });
    } catch (error) {
        console.error('Get applied jobs error:', error);
        res.status(500).json({ error: 'Failed to fetch applied jobs' });
    }
});

// GET /api/jobs - List all jobs with filters
router.get('/', (req, res) => {
    try {
        const { status, category, search, min_budget, max_budget, experience, page, limit: lim } = req.query;

        let query = `
            SELECT j.*, u.full_name as client_name, u.avatar as client_avatar, u.rating as client_rating,
                   (SELECT COUNT(*) FROM proposals WHERE job_id = j.id) as proposal_count
            FROM jobs j
            JOIN users u ON j.client_id = u.id
            WHERE 1=1
        `;
        const params = [];

        if (status && status !== 'all') {
            query += ' AND j.status = ?';
            params.push(status);
        } else {
            query += ' AND j.status != ?';
            params.push('cancelled');
        }

        if (category) {
            query += ' AND j.category = ?';
            params.push(category);
        }

        if (search) {
            query += ' AND (j.title LIKE ? OR j.description LIKE ?)';
            params.push(`%${search}%`, `%${search}%`);
        }

        if (min_budget) {
            query += ' AND j.budget_max >= ?';
            params.push(parseFloat(min_budget));
        }

        if (max_budget) {
            query += ' AND j.budget_min <= ?';
            params.push(parseFloat(max_budget));
        }

        if (experience) {
            query += ' AND j.experience_level = ?';
            params.push(experience);
        }

        query += ' ORDER BY j.created_at DESC';

        const pageNum = parseInt(page) || 1;
        const limitNum = parseInt(lim) || 20;
        const offset = (pageNum - 1) * limitNum;

        query += ' LIMIT ? OFFSET ?';
        params.push(limitNum, offset);

        const jobs = db.prepare(query).all(...params);

        // Parse JSON fields
        const parsedJobs = jobs.map(job => ({
            ...job,
            skills_required: JSON.parse(job.skills_required || '[]'),
            attachments: JSON.parse(job.attachments || '[]')
        }));

        // Get total count
        let countQuery = `SELECT COUNT(*) as total FROM jobs j WHERE 1=1`;
        const countParams = [];
        if (status && status !== 'all') {
            countQuery += ' AND j.status = ?';
            countParams.push(status);
        } else {
            countQuery += ' AND j.status != ?';
            countParams.push('cancelled');
        }
        const { total } = db.prepare(countQuery).get(...countParams);

        res.json({
            jobs: parsedJobs,
            pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
        });
    } catch (error) {
        console.error('List jobs error:', error);
        res.status(500).json({ error: 'Failed to fetch jobs' });
    }
});

// GET /api/jobs/:id - Get job details
router.get('/:id', (req, res) => {
    try {
        const job = db.prepare(`
            SELECT j.*, u.full_name as client_name, u.avatar as client_avatar, u.rating as client_rating, u.email as client_email,
                   f.full_name as freelancer_name, f.avatar as freelancer_avatar, f.rating as freelancer_rating
            FROM jobs j
            JOIN users u ON j.client_id = u.id
            LEFT JOIN users f ON j.freelancer_id = f.id
            WHERE j.id = ?
        `).get(req.params.id);

        if (!job) {
            return res.status(404).json({ error: 'Job not found' });
        }

        // Get proposals for this job
        const proposals = db.prepare(`
            SELECT p.*, u.full_name, u.avatar, u.rating, u.skills, u.bio, u.total_reviews
            FROM proposals p
            JOIN users u ON p.freelancer_id = u.id
            WHERE p.job_id = ?
            ORDER BY p.created_at DESC
        `).all(req.params.id);

        const parsedProposals = proposals.map(p => ({
            ...p,
            skills: JSON.parse(p.skills || '[]')
        }));

        res.json({
            job: {
                ...job,
                skills_required: JSON.parse(job.skills_required || '[]'),
                attachments: JSON.parse(job.attachments || '[]')
            },
            proposals: parsedProposals
        });
    } catch (error) {
        console.error('Get job error:', error);
        res.status(500).json({ error: 'Failed to fetch job details' });
    }
});

// POST /api/jobs - Create a new job
router.post('/', authenticate, authorize('client'), async (req, res) => {
    try {
        const { title, description, category, skills_required, budget_min, budget_max, budget_type, duration, experience_level, deadline } = req.body;

        if (!title || !description || !category) {
            return res.status(400).json({ error: 'Title, description, and category are required' });
        }

        const result = db.prepare(`
            INSERT INTO jobs (client_id, title, description, category, skills_required, budget_min, budget_max, budget_type, duration, experience_level, deadline)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            req.user.id,
            title,
            description,
            category,
            JSON.stringify(skills_required || []),
            budget_min || 0,
            budget_max || 0,
            budget_type || 'fixed',
            duration || '',
            experience_level || 'intermediate',
            deadline || null
        );

        const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(result.lastInsertRowid);

        // Notify relevant freelancers via email
        const freelancers = db.prepare(`
            SELECT email, full_name FROM users 
            WHERE role = 'freelancer' AND is_verified = 1
            LIMIT 50
        `).all();

        const clientUser = db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.user.id);

        for (const fl of freelancers) {
            sendJobNotification(fl.email, fl.full_name, title, clientUser.full_name, `${budget_min || 0} - ${budget_max || 0}`);
        }

        // Create in-app notifications for all freelancers
        for (const fl of db.prepare("SELECT id FROM users WHERE role = 'freelancer'").all()) {
            db.prepare(`
                INSERT INTO notifications (user_id, type, title, message, link)
                VALUES (?, 'new_job', ?, ?, ?)
            `).run(fl.id, `New Job: ${title}`, `${clientUser.full_name} posted a new job`, `/job-detail.html?id=${result.lastInsertRowid}`);
        }

        res.status(201).json({
            message: 'Job posted successfully!',
            job: { ...job, skills_required: JSON.parse(job.skills_required || '[]') }
        });
    } catch (error) {
        console.error('Create job error:', error);
        res.status(500).json({ error: 'Failed to create job' });
    }
});

// POST /api/jobs/:id/apply - Freelancer applies to a job
router.post('/:id/apply', authenticate, authorize('freelancer'), async (req, res) => {
    try {
        const { cover_letter, proposed_amount, estimated_duration } = req.body;
        const jobId = req.params.id;

        const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
        if (!job) return res.status(404).json({ error: 'Job not found' });
        if (job.status !== 'open') return res.status(400).json({ error: 'Job is no longer accepting proposals' });

        // Check if already applied
        const existing = db.prepare('SELECT id FROM proposals WHERE job_id = ? AND freelancer_id = ?').get(jobId, req.user.id);
        if (existing) return res.status(400).json({ error: 'You already applied to this job' });

        if (!cover_letter || !proposed_amount) {
            return res.status(400).json({ error: 'Cover letter and proposed amount are required' });
        }

        db.prepare(`
            INSERT INTO proposals (job_id, freelancer_id, cover_letter, proposed_amount, estimated_duration)
            VALUES (?, ?, ?, ?, ?)
        `).run(jobId, req.user.id, cover_letter, proposed_amount, estimated_duration || '');

        // Notify client
        const client = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(job.client_id);
        const freelancer = db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.user.id);

        db.prepare(`
            INSERT INTO notifications (user_id, type, title, message, link)
            VALUES (?, 'new_proposal', ?, ?, ?)
        `).run(job.client_id, `New proposal on: ${job.title}`, `${freelancer.full_name} submitted a proposal`, `/job-detail.html?id=${jobId}`);

        sendStatusUpdate(client.email, client.full_name, job.title, 'New Proposal', `${freelancer.full_name} has submitted a proposal for your project.`);

        res.status(201).json({ message: 'Proposal submitted successfully!' });
    } catch (error) {
        console.error('Apply error:', error);
        res.status(500).json({ error: 'Failed to submit proposal' });
    }
});

// POST /api/jobs/:id/hire/:freelancerId - Client hires a freelancer
router.post('/:id/hire/:freelancerId', authenticate, authorize('client'), async (req, res) => {
    try {
        const { id: jobId, freelancerId } = req.params;
        const { blockchain_project_id, escrow_tx_hash, escrow_amount } = req.body;

        const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND client_id = ?').get(jobId, req.user.id);
        if (!job) return res.status(404).json({ error: 'Job not found or not yours' });
        if (job.status !== 'open') return res.status(400).json({ error: 'Job is no longer open' });

        const freelancerUser = db.prepare('SELECT id FROM users WHERE id = ? AND role = ?').get(freelancerId, 'freelancer');
        if (!freelancerUser) return res.status(404).json({ error: 'Freelancer not found' });

        // Update job
        db.prepare(`
            UPDATE jobs SET 
                freelancer_id = ?, status = 'in_progress', 
                blockchain_project_id = ?, escrow_tx_hash = ?, escrow_amount = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(parseInt(freelancerId), blockchain_project_id || null, escrow_tx_hash || '', escrow_amount || 0, jobId);

        // Update proposal statuses
        db.prepare("UPDATE proposals SET status = 'accepted' WHERE job_id = ? AND freelancer_id = ?").run(jobId, freelancerId);
        db.prepare("UPDATE proposals SET status = 'rejected' WHERE job_id = ? AND freelancer_id != ?").run(jobId, freelancerId);

        // Create conversation for chat
        const conversationId = `job_${jobId}_${Math.min(req.user.id, parseInt(freelancerId))}_${Math.max(req.user.id, parseInt(freelancerId))}`;
        db.prepare(`
            INSERT OR IGNORE INTO conversations (id, user1_id, user2_id, job_id)
            VALUES (?, ?, ?, ?)
        `).run(conversationId, req.user.id, parseInt(freelancerId), parseInt(jobId));

        // Notify freelancer
        const freelancer = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(freelancerId);
        db.prepare(`
            INSERT INTO notifications (user_id, type, title, message, link)
            VALUES (?, 'hired', ?, ?, ?)
        `).run(parseInt(freelancerId), `You've been hired!`, `You've been hired for: ${job.title}`, `/dashboard.html`);

        sendStatusUpdate(freelancer.email, freelancer.full_name, job.title, 'Hired', 'Congratulations! You have been hired for this project. Funds have been locked in escrow.');

        // Log blockchain transaction
        if (escrow_tx_hash) {
            db.prepare(`
                INSERT INTO transactions (job_id, tx_hash, from_address, amount, tx_type, status)
                VALUES (?, ?, ?, ?, 'escrow_lock', 'confirmed')
            `).run(jobId, escrow_tx_hash, req.user.wallet_address || '', escrow_amount || 0);
        }

        res.json({ message: 'Freelancer hired successfully!', conversationId });
    } catch (error) {
        console.error('Hire error:', error);
        res.status(500).json({ error: 'Failed to hire freelancer' });
    }
});

// POST /api/jobs/:id/submit - Freelancer submits work
router.post('/:id/submit', authenticate, authorize('freelancer'), async (req, res) => {
    try {
        const jobId = req.params.id;
        const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND freelancer_id = ?').get(jobId, req.user.id);
        if (!job) return res.status(404).json({ error: 'Job not found or you are not the assigned freelancer' });
        if (job.status !== 'in_progress') return res.status(400).json({ error: 'Job is not in progress' });

        db.prepare("UPDATE jobs SET status = 'submitted', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(jobId);

        // Notify client
        const client = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(job.client_id);
        db.prepare(`
            INSERT INTO notifications (user_id, type, title, message, link)
            VALUES (?, 'work_submitted', ?, ?, ?)
        `).run(job.client_id, 'Work Submitted', `Freelancer has submitted work for: ${job.title}`, `/job-detail.html?id=${jobId}`);

        sendStatusUpdate(client.email, client.full_name, job.title, 'Work Submitted', 'The freelancer has submitted their work for your review. Please review and approve to release the escrow funds.');

        res.json({ message: 'Work submitted successfully!' });
    } catch (error) {
        console.error('Submit error:', error);
        res.status(500).json({ error: 'Failed to submit work' });
    }
});

// POST /api/jobs/:id/complete - Client approves and releases payment
router.post('/:id/complete', authenticate, authorize('client'), async (req, res) => {
    try {
        const jobId = req.params.id;
        const { tx_hash } = req.body;

        const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND client_id = ?').get(jobId, req.user.id);
        if (!job) return res.status(404).json({ error: 'Job not found or not yours' });
        if (job.status !== 'submitted') return res.status(400).json({ error: 'Work has not been submitted yet' });

        db.prepare("UPDATE jobs SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(jobId);

        // Update earnings/spending
        if (job.escrow_amount > 0) {
            db.prepare('UPDATE users SET total_earnings = total_earnings + ? WHERE id = ?').run(job.escrow_amount, job.freelancer_id);
            db.prepare('UPDATE users SET total_spent = total_spent + ? WHERE id = ?').run(job.escrow_amount, job.client_id);
            // Credit freelancer's wallet
            creditWallet(
                job.freelancer_id,
                job.escrow_amount,
                `Payment for: ${job.title}`,
                parseInt(jobId),
                tx_hash || ''
            );
        }

        // Get freelancer wallet for transaction log
        const freelancer = db.prepare('SELECT email, full_name, wallet_address FROM users WHERE id = ?').get(job.freelancer_id);

        // Log blockchain transaction
        if (tx_hash) {
            db.prepare(`
                INSERT INTO transactions (job_id, tx_hash, from_address, to_address, amount, tx_type, status)
                VALUES (?, ?, ?, ?, ?, 'escrow_release', 'confirmed')
            `).run(jobId, tx_hash, req.user.wallet_address || 'escrow', freelancer.wallet_address || '', job.escrow_amount || 0);
        }

        // Notify freelancer
        db.prepare(`
            INSERT INTO notifications (user_id, type, title, message, link)
            VALUES (?, 'payment_released', ?, ?, ?)
        `).run(job.freelancer_id, 'Payment Released! 🎉', `Payment released for: ${job.title}`, `/dashboard.html`);

        sendStatusUpdate(freelancer.email, freelancer.full_name, job.title, 'Completed & Paid',
            `Congratulations! The client has approved your work and ${job.escrow_amount} ETH has been released to your wallet.`);

        res.json({ message: 'Project completed! Payment released to freelancer.' });
    } catch (error) {
        console.error('Complete error:', error);
        res.status(500).json({ error: 'Failed to complete project' });
    }
});

// POST /api/jobs/:id/dispute - Client raises a dispute
router.post('/:id/dispute', authenticate, authorize('client'), async (req, res) => {
    try {
        const jobId = req.params.id;
        const { reason } = req.body;

        const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND client_id = ?').get(jobId, req.user.id);
        if (!job) return res.status(404).json({ error: 'Job not found or not yours' });
        if (job.status !== 'submitted') return res.status(400).json({ error: 'Can only dispute submitted work' });

        db.prepare("UPDATE jobs SET status = 'disputed', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(jobId);

        // Notify freelancer
        const freelancer = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(job.freelancer_id);
        db.prepare(`
            INSERT INTO notifications (user_id, type, title, message, link)
            VALUES (?, 'dispute', ?, ?, ?)
        `).run(job.freelancer_id, 'Dispute Raised', `Client raised a dispute for: ${job.title}. Reason: ${reason || 'Not specified'}`, `/dashboard.html`);

        sendStatusUpdate(freelancer.email, freelancer.full_name, job.title, 'Disputed',
            `The client has raised a dispute. Reason: ${reason || 'Not specified'}`);

        res.json({ message: 'Dispute raised. Our team will review the case.' });
    } catch (error) {
        console.error('Dispute error:', error);
        res.status(500).json({ error: 'Failed to raise dispute' });
    }
});

module.exports = router;
