require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const rateLimit = require('express-rate-limit');

// Import modules
const { initializeDatabase } = require('./server/config/database');
const { initializeEmail } = require('./server/services/email');
const { initializeSocket } = require('./server/socket');

// Import routes
const authRoutes = require('./server/routes/auth');
const jobRoutes = require('./server/routes/jobs');
const chatRoutes = require('./server/routes/chat');
const notificationRoutes = require('./server/routes/notifications');
const blockchainRoutes = require('./server/routes/blockchain');
const walletRoutes = require('./server/routes/wallet');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST']
    }
});

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: { error: 'Too many requests. Please try again later.' }
});
app.use('/api/', limiter);

// Static files
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/jobs', jobRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/blockchain', blockchainRoutes);
app.use('/api/wallet', walletRoutes);

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
    });
});

// Stats endpoint
app.get('/api/stats', (req, res) => {
    try {
        const { db } = require('./server/config/database');
        const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
        const totalJobs = db.prepare('SELECT COUNT(*) as count FROM jobs').get().count;
        const activeJobs = db.prepare("SELECT COUNT(*) as count FROM jobs WHERE status = 'open'").get().count;
        const completedJobs = db.prepare("SELECT COUNT(*) as count FROM jobs WHERE status = 'completed'").get().count;
        const totalFreelancers = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'freelancer'").get().count;

        res.json({ totalUsers, totalJobs, activeJobs, completedJobs, totalFreelancers });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// Catch-all route for SPA
app.get('*', (req, res) => {
    const requestedFile = path.join(__dirname, 'public', req.path);
    if (require('fs').existsSync(requestedFile + '.html')) {
        return res.sendFile(requestedFile + '.html');
    }
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Initialize and start
async function start() {
    try {
        // Initialize database
        initializeDatabase();

        // Initialize email service
        await initializeEmail();

        // Initialize Socket.IO
        initializeSocket(io);

        // Ensure upload directory exists
        const uploadDir = path.join(__dirname, 'uploads');
        if (!require('fs').existsSync(uploadDir)) {
            require('fs').mkdirSync(uploadDir, { recursive: true });
        }

        const PORT = process.env.PORT || 3000;
        server.listen(PORT, () => {
            console.log('');
            console.log('🚀 ═══════════════════════════════════════════════');
            console.log('🚀  FreelancerHub Server Running!');
            console.log('🚀 ═══════════════════════════════════════════════');
            console.log(`🌐  URL: http://localhost:${PORT}`);
            console.log(`📡  API: http://localhost:${PORT}/api`);
            console.log(`⛓️   Ganache: ${process.env.GANACHE_URL || 'http://127.0.0.1:7545'}`);
            console.log('🚀 ═══════════════════════════════════════════════');
            console.log('');
        });
    } catch (error) {
        console.error('❌ Failed to start server:', error);
        process.exit(1);
    }
}

start();
