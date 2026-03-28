const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, '..', '..', 'data', 'freelancerhub.db');

// Ensure data directory exists
const fs = require('fs');
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(DB_PATH);

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize database tables
function initializeDatabase() {
    db.exec(`
        -- Users table
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('client', 'freelancer', 'admin')),
            avatar TEXT DEFAULT NULL,
            bio TEXT DEFAULT '',
            skills TEXT DEFAULT '[]',
            hourly_rate REAL DEFAULT 0,
            wallet_address TEXT DEFAULT '',
            is_verified INTEGER DEFAULT 0,
            verification_token TEXT DEFAULT NULL,
            verification_expires DATETIME DEFAULT NULL,
            reset_token TEXT DEFAULT NULL,
            reset_expires DATETIME DEFAULT NULL,
            rating REAL DEFAULT 0,
            total_reviews INTEGER DEFAULT 0,
            total_earnings REAL DEFAULT 0,
            total_spent REAL DEFAULT 0,
            is_online INTEGER DEFAULT 0,
            last_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- Jobs / Projects table
        CREATE TABLE IF NOT EXISTS jobs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            category TEXT NOT NULL,
            skills_required TEXT DEFAULT '[]',
            budget_min REAL DEFAULT 0,
            budget_max REAL DEFAULT 0,
            budget_type TEXT DEFAULT 'fixed' CHECK(budget_type IN ('fixed', 'hourly')),
            duration TEXT DEFAULT '',
            experience_level TEXT DEFAULT 'intermediate' CHECK(experience_level IN ('beginner', 'intermediate', 'expert')),
            status TEXT DEFAULT 'open' CHECK(status IN ('open', 'in_progress', 'submitted', 'completed', 'cancelled', 'disputed')),
            blockchain_project_id INTEGER DEFAULT NULL,
            escrow_amount REAL DEFAULT 0,
            escrow_tx_hash TEXT DEFAULT '',
            freelancer_id INTEGER DEFAULT NULL,
            deadline DATETIME DEFAULT NULL,
            attachments TEXT DEFAULT '[]',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (client_id) REFERENCES users(id),
            FOREIGN KEY (freelancer_id) REFERENCES users(id)
        );

        -- Job Applications / Proposals
        CREATE TABLE IF NOT EXISTS proposals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            job_id INTEGER NOT NULL,
            freelancer_id INTEGER NOT NULL,
            cover_letter TEXT NOT NULL,
            proposed_amount REAL NOT NULL,
            estimated_duration TEXT DEFAULT '',
            status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (job_id) REFERENCES jobs(id),
            FOREIGN KEY (freelancer_id) REFERENCES users(id)
        );

        -- Chat Messages
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id TEXT NOT NULL,
            sender_id INTEGER NOT NULL,
            receiver_id INTEGER NOT NULL,
            job_id INTEGER DEFAULT NULL,
            message TEXT NOT NULL,
            message_type TEXT DEFAULT 'text' CHECK(message_type IN ('text', 'file', 'system')),
            file_url TEXT DEFAULT NULL,
            is_read INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (sender_id) REFERENCES users(id),
            FOREIGN KEY (receiver_id) REFERENCES users(id),
            FOREIGN KEY (job_id) REFERENCES jobs(id)
        );

        -- Conversations
        CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY,
            user1_id INTEGER NOT NULL,
            user2_id INTEGER NOT NULL,
            job_id INTEGER DEFAULT NULL,
            last_message TEXT DEFAULT '',
            last_message_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user1_id) REFERENCES users(id),
            FOREIGN KEY (user2_id) REFERENCES users(id),
            FOREIGN KEY (job_id) REFERENCES jobs(id)
        );

        -- Notifications
        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            link TEXT DEFAULT '',
            is_read INTEGER DEFAULT 0,
            email_sent INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        );

        -- Reviews / Ratings
        CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            job_id INTEGER NOT NULL,
            reviewer_id INTEGER NOT NULL,
            reviewee_id INTEGER NOT NULL,
            rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
            comment TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (job_id) REFERENCES jobs(id),
            FOREIGN KEY (reviewer_id) REFERENCES users(id),
            FOREIGN KEY (reviewee_id) REFERENCES users(id)
        );

        -- Blockchain Transactions Log
        CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            job_id INTEGER NOT NULL,
            tx_hash TEXT NOT NULL,
            from_address TEXT NOT NULL,
            to_address TEXT DEFAULT '',
            amount REAL DEFAULT 0,
            tx_type TEXT NOT NULL CHECK(tx_type IN ('escrow_lock', 'escrow_release', 'escrow_refund', 'dispute')),
            status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'confirmed', 'failed')),
            block_number INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (job_id) REFERENCES jobs(id)
        );

        -- Create indexes for performance
        CREATE INDEX IF NOT EXISTS idx_jobs_client ON jobs(client_id);
        CREATE INDEX IF NOT EXISTS idx_jobs_freelancer ON jobs(freelancer_id);
        CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
        CREATE INDEX IF NOT EXISTS idx_proposals_job ON proposals(job_id);
        CREATE INDEX IF NOT EXISTS idx_proposals_freelancer ON proposals(freelancer_id);
        CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
        CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
        CREATE INDEX IF NOT EXISTS idx_transactions_job ON transactions(job_id);
    `);

    console.log('✅ Database tables initialized successfully');
}

module.exports = { db, initializeDatabase };
