const express = require('express');
const router = express.Router();
const { db } = require('../config/database');
const { authenticate } = require('../middleware/auth');

// ─── Ensure wallet_transactions table exists ───
function ensureWalletTable() {
    db.exec(`
        CREATE TABLE IF NOT EXISTS wallet_transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL CHECK(type IN ('credit', 'debit', 'withdrawal', 'deposit')),
            amount REAL NOT NULL,
            description TEXT NOT NULL,
            job_id INTEGER DEFAULT NULL,
            tx_hash TEXT DEFAULT '',
            status TEXT DEFAULT 'completed' CHECK(status IN ('pending', 'completed', 'failed')),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (job_id) REFERENCES jobs(id)
        );
        CREATE INDEX IF NOT EXISTS idx_wallet_user ON wallet_transactions(user_id);
        CREATE INDEX IF NOT EXISTS idx_wallet_type ON wallet_transactions(type);
    `);
}

ensureWalletTable();

// ─── GET /api/wallet ─── Get wallet summary + recent transactions
router.get('/', authenticate, (req, res) => {
    try {
        const userId = req.user.id;

        // Get user financial data
        const user = db.prepare(`
            SELECT id, full_name, role, total_earnings, total_spent, wallet_address
            FROM users WHERE id = ?
        `).get(userId);

        if (!user) return res.status(404).json({ error: 'User not found' });

        // Get wallet transactions
        const transactions = db.prepare(`
            SELECT wt.*, j.title as job_title
            FROM wallet_transactions wt
            LEFT JOIN jobs j ON wt.job_id = j.id
            WHERE wt.user_id = ?
            ORDER BY wt.created_at DESC
            LIMIT 50
        `).all(userId);

        // Calculate balance from transactions
        const balance = transactions.reduce((acc, tx) => {
            if (tx.type === 'credit' || tx.type === 'deposit') return acc + tx.amount;
            if (tx.type === 'debit' || tx.type === 'withdrawal') return acc - tx.amount;
            return acc;
        }, 0);

        // Stats
        const totalCredits = transactions
            .filter(t => t.type === 'credit' || t.type === 'deposit')
            .reduce((s, t) => s + t.amount, 0);

        const totalDebits = transactions
            .filter(t => t.type === 'debit' || t.type === 'withdrawal')
            .reduce((s, t) => s + t.amount, 0);

        const pendingCount = transactions.filter(t => t.status === 'pending').length;

        res.json({
            wallet: {
                balance: Math.max(0, balance),
                total_earned: user.total_earnings || 0,
                total_spent: user.total_spent || 0,
                total_credits: totalCredits,
                total_debits: totalDebits,
                pending_count: pendingCount,
                wallet_address: user.wallet_address || '',
                role: user.role
            },
            transactions
        });
    } catch (error) {
        console.error('Wallet fetch error:', error);
        res.status(500).json({ error: 'Failed to fetch wallet data' });
    }
});

// ─── GET /api/wallet/transactions ─── Paginated transaction history
router.get('/transactions', authenticate, (req, res) => {
    try {
        const userId = req.user.id;
        const { type, page, limit: lim } = req.query;
        const limitNum = parseInt(lim) || 20;
        const pageNum = parseInt(page) || 1;
        const offset = (pageNum - 1) * limitNum;

        let query = `
            SELECT wt.*, j.title as job_title
            FROM wallet_transactions wt
            LEFT JOIN jobs j ON wt.job_id = j.id
            WHERE wt.user_id = ?
        `;
        const params = [userId];

        if (type && type !== 'all') {
            query += ' AND wt.type = ?';
            params.push(type);
        }

        query += ' ORDER BY wt.created_at DESC LIMIT ? OFFSET ?';
        params.push(limitNum, offset);

        const transactions = db.prepare(query).all(...params);

        const countQuery = `SELECT COUNT(*) as total FROM wallet_transactions WHERE user_id = ?${type && type !== 'all' ? ' AND type = ?' : ''}`;
        const countParams = type && type !== 'all' ? [userId, type] : [userId];
        const { total } = db.prepare(countQuery).get(...countParams);

        res.json({
            transactions,
            pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
        });
    } catch (error) {
        console.error('Transactions fetch error:', error);
        res.status(500).json({ error: 'Failed to fetch transactions' });
    }
});

// ─── POST /api/wallet/withdraw ─── Request a withdrawal
router.post('/withdraw', authenticate, (req, res) => {
    try {
        const userId = req.user.id;
        const { amount, wallet_address } = req.body;

        if (!amount || isNaN(amount) || parseFloat(amount) <= 0) {
            return res.status(400).json({ error: 'Invalid withdrawal amount' });
        }

        const withdrawAmount = parseFloat(amount);

        // Calculate current balance
        const txs = db.prepare(`
            SELECT type, amount FROM wallet_transactions WHERE user_id = ? AND status = 'completed'
        `).all(userId);

        const balance = txs.reduce((acc, tx) => {
            if (tx.type === 'credit' || tx.type === 'deposit') return acc + tx.amount;
            if (tx.type === 'debit' || tx.type === 'withdrawal') return acc - tx.amount;
            return acc;
        }, 0);

        if (withdrawAmount > balance) {
            return res.status(400).json({ error: `Insufficient balance. Available: ${balance.toFixed(4)} ETH` });
        }

        // Update wallet address if provided
        if (wallet_address) {
            db.prepare('UPDATE users SET wallet_address = ? WHERE id = ?').run(wallet_address, userId);
        }

        // Record withdrawal transaction
        const result = db.prepare(`
            INSERT INTO wallet_transactions (user_id, type, amount, description, status)
            VALUES (?, 'withdrawal', ?, ?, 'pending')
        `).run(userId, withdrawAmount, `Withdrawal of ${withdrawAmount} ETH to ${wallet_address || 'wallet'}`);

        // Create notification
        db.prepare(`
            INSERT INTO notifications (user_id, type, title, message, link)
            VALUES (?, 'wallet', ?, ?, ?)
        `).run(userId, 'Withdrawal Requested', `Your withdrawal of ${withdrawAmount} ETH is being processed.`, '/wallet.html');

        res.json({
            message: `Withdrawal of ${withdrawAmount} ETH requested successfully!`,
            transaction_id: result.lastInsertRowid
        });
    } catch (error) {
        console.error('Withdrawal error:', error);
        res.status(500).json({ error: 'Failed to process withdrawal' });
    }
});

// ─── POST /api/wallet/deposit ─── Add funds (for clients / testing)
router.post('/deposit', authenticate, (req, res) => {
    try {
        const userId = req.user.id;
        const { amount, tx_hash } = req.body;

        if (!amount || isNaN(amount) || parseFloat(amount) <= 0) {
            return res.status(400).json({ error: 'Invalid deposit amount' });
        }

        const depositAmount = parseFloat(amount);

        const result = db.prepare(`
            INSERT INTO wallet_transactions (user_id, type, amount, description, tx_hash, status)
            VALUES (?, 'deposit', ?, ?, ?, 'completed')
        `).run(userId, depositAmount, `Deposit of ${depositAmount} ETH`, tx_hash || '');

        // Create notification
        db.prepare(`
            INSERT INTO notifications (user_id, type, title, message, link)
            VALUES (?, 'wallet', ?, ?, ?)
        `).run(userId, 'Funds Deposited 💰', `${depositAmount} ETH has been added to your wallet.`, '/wallet.html');

        res.json({
            message: `${depositAmount} ETH deposited successfully!`,
            transaction_id: result.lastInsertRowid
        });
    } catch (error) {
        console.error('Deposit error:', error);
        res.status(500).json({ error: 'Failed to process deposit' });
    }
});

// ─── Internal helper: credit a user's wallet (called from jobs route) ───
function creditWallet(userId, amount, description, jobId = null, txHash = '') {
    try {
        db.prepare(`
            INSERT INTO wallet_transactions (user_id, type, amount, description, job_id, tx_hash, status)
            VALUES (?, 'credit', ?, ?, ?, ?, 'completed')
        `).run(userId, amount, description, jobId, txHash);
    } catch (err) {
        console.error('creditWallet error:', err);
    }
}

module.exports = router;
module.exports.creditWallet = creditWallet;
