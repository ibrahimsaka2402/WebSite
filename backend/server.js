require('dotenv').config();
const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '1022427267818-8cif5fgv8it5f4esg5bm6dll8las0bek.apps.googleusercontent.com';
const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

// ── Gemini AI initialized at startup ──
let ai = null;
try {
    const { GoogleGenAI } = require('@google/genai');
    if (process.env.GEMINI_API_KEY) {
        // Force v1 API and set up the client
        ai = new GoogleGenAI({
            apiKey: process.env.GEMINI_API_KEY
        });
        console.log('✅ Gemini AI ready (Forced v1 API).');
    } else {
        console.warn('⚠️  GEMINI_API_KEY missing in .env — AI will not work.');
    }
} catch (e) {
    console.warn('⚠️  Gemini SDK error:', e.message);
}

const app = express();
const http = require('http');
const server = http.createServer(app);
const { Server } = require("socket.io");
const io = new Server(server, { cors: { origin: "*" } });

const path = require('path');
const fs = require('fs');
const multer = require('multer');

const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir);
}

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        cb(null, 'audio_' + Date.now() + '.webm');
    }
});
const upload = multer({ storage: storage });

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static(path.join(__dirname, '../WeAchieveV1')));
app.use('/uploads', express.static(uploadDir));

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_weachieve_key_123';

// MySQL Connection Pool
// ══ Local MySQL Database ══
// Change password to match your MySQL root password
const pool = mysql.createPool({
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "Oyea2004!",
    database: process.env.DB_NAME || "weachieve_db",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000
});

// Database Schema Update (Auto-migration on startup)
(async () => {
    try {
        // Check streak column
        try {
            await pool.query('SELECT streak FROM users LIMIT 1');
        } catch (err) {
            await pool.query('ALTER TABLE users ADD COLUMN streak INT DEFAULT 0');
            console.log("Streak column added.");
        }

        // Check last_streak_date column
        try {
            await pool.query('SELECT last_streak_date FROM users LIMIT 1');
        } catch (err) {
            await pool.query('ALTER TABLE users ADD COLUMN last_streak_date DATE NULL');
            console.log("last_streak_date column added.");
        }

        // Check contact_messages table
        try {
            await pool.query('SELECT 1 FROM contact_messages LIMIT 1');
        } catch (err) {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS contact_messages (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    first_name VARCHAR(50) NOT NULL,
                    last_name VARCHAR(50) NOT NULL,
                    email VARCHAR(100) NOT NULL,
                    phone VARCHAR(20),
                    subject VARCHAR(50) NOT NULL,
                    message TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            `);
            console.log("contact_messages table created.");
        }
    } catch (err) {
        console.error("Database schema update error:", err);
    }
    // Habits table and missing columns check
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS habits (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT,
                name VARCHAR(255),
                target INT DEFAULT 0,
                current INT DEFAULT 0,
                unit VARCHAR(50),
                interval_hours INT DEFAULT 6,
                done TINYINT(1) DEFAULT 0,
                notified TINYINT(1) DEFAULT 0,
                last_completed_at TIMESTAMP NULL,
                start_date DATE NULL,
                end_date DATE NULL,
                times JSON NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        // Add missing columns one by one
        const habitColumns = [
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS interval_hours INT DEFAULT 6',
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS done TINYINT(1) DEFAULT 0',
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS target INT DEFAULT 0',
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS current INT DEFAULT 0',
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS unit VARCHAR(50)',
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS assigned_by INT NULL',
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS start_date DATE NULL',
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS end_date DATE NULL',
            'ALTER TABLE habits ADD COLUMN IF NOT EXISTS times JSON NULL'
        ];
        for (const colSql of habitColumns) {
            try { await pool.query(colSql); } catch (e) {
                // Fallback for MySQL versions that don't support ADD COLUMN IF NOT EXISTS
                if (colSql.includes('target') && !colSql.includes('start')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN target INT DEFAULT 0'); } catch (err) { }
                } else if (colSql.includes('current')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN current INT DEFAULT 0'); } catch (err) { }
                } else if (colSql.includes('unit')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN unit VARCHAR(50)'); } catch (err) { }
                } else if (colSql.includes('interval_hours')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN interval_hours INT DEFAULT 6'); } catch (err) { }
                } else if (colSql.includes('done')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN done TINYINT(1) DEFAULT 0'); } catch (err) { }
                } else if (colSql.includes('assigned_by')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN assigned_by INT NULL'); } catch (err) { }
                } else if (colSql.includes('start_date')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN start_date DATE NULL'); } catch (err) { }
                } else if (colSql.includes('end_date')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN end_date DATE NULL'); } catch (err) { }
                } else if (colSql.includes('times')) {
                    try { await pool.query('ALTER TABLE habits ADD COLUMN times JSON NULL'); } catch (err) { }
                }
            }
        }
        // Migrate existing habits: set start_date to created_at date if null
        try { await pool.query('UPDATE habits SET start_date = DATE(created_at) WHERE start_date IS NULL'); } catch (err) { }
    } catch (e) { console.error('Habits table error:', e); }

    // habit_logs: add time_slot column for per-time-slot completion tracking
    try {
        await pool.query('ALTER TABLE habit_logs ADD COLUMN time_slot VARCHAR(10) NULL');
    } catch (e) { /* column already exists */ }
    // Drop old unique key and add new one that includes time_slot
    try {
        await pool.query('ALTER TABLE habit_logs DROP INDEX unique_log');
    } catch (e) { /* already dropped */ }
    try {
        await pool.query('ALTER TABLE habit_logs ADD UNIQUE KEY unique_log_ts (habit_id, completed_date, time_slot)');
    } catch (e) { /* already exists */ }

    // ── Missing columns for full feature set ──
    const alterations = [
        "ALTER TABLE users ADD UNIQUE (email)",
        "ALTER TABLE users ADD COLUMN streak INT DEFAULT 0",
        "ALTER TABLE users ADD COLUMN last_streak_date DATE NULL",
        "ALTER TABLE users ADD COLUMN isPremium TINYINT(1) DEFAULT 0",
        "ALTER TABLE users ADD COLUMN badges JSON DEFAULT NULL",
        "ALTER TABLE users ADD COLUMN avatar_url MEDIUMTEXT NULL",
        "ALTER TABLE users MODIFY COLUMN avatar_url MEDIUMTEXT NULL",
        "ALTER TABLE users ADD COLUMN note TEXT NULL",
        "ALTER TABLE todos ADD COLUMN todo_date DATE NULL",
        "ALTER TABLE goals ADD COLUMN progress INT DEFAULT 0",
        "ALTER TABLE goals ADD COLUMN assigned_by INT NULL",
        "ALTER TABLE habits ADD COLUMN assigned_by INT NULL",
        "ALTER TABLE messages ADD COLUMN type VARCHAR(20) DEFAULT 'text'",
        "ALTER TABLE messages ADD COLUMN audio_url VARCHAR(500) NULL",
        "ALTER TABLE messages ADD COLUMN is_read TINYINT(1) DEFAULT 0",
        "ALTER TABLE todos ADD COLUMN notified TINYINT(1) DEFAULT 0",
        "ALTER TABLE habits ADD COLUMN last_notified_at TIMESTAMP NULL",
        "ALTER TABLE todos ADD COLUMN last_notified_at TIMESTAMP NULL",
        "ALTER TABLE todos ADD COLUMN coach_comment TEXT NULL",
        "ALTER TABLE habits ADD COLUMN coach_comment TEXT NULL",
        "ALTER TABLE goals ADD COLUMN coach_comment TEXT NULL",
        `CREATE TABLE IF NOT EXISTS coach_availability (
            id INT AUTO_INCREMENT PRIMARY KEY,
            coach_id INT NOT NULL,
            coach_name VARCHAR(150),
            coach_avatar MEDIUMTEXT,
            timezone VARCHAR(100),
            specialities JSON,
            from_date DATE,
            to_date DATE,
            is_published TINYINT(1) DEFAULT 0,
            requests JSON DEFAULT NULL,
            published_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (coach_id) REFERENCES users(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS coach_applications (
            id INT AUTO_INCREMENT PRIMARY KEY,
            coach_id INT NOT NULL,
            achiever_id INT NOT NULL,
            message TEXT,
            status VARCHAR(20) DEFAULT 'pending',
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (coach_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (achiever_id) REFERENCES users(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS coach_notes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            coach_id INT NOT NULL,
            achiever_id INT NOT NULL,
            month TINYINT NOT NULL,
            year INT NOT NULL,
            note TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY unique_note (coach_id, achiever_id, month, year),
            FOREIGN KEY (coach_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (achiever_id) REFERENCES users(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS push_subscriptions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            subscription_data TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS challenge_followers (
            id INT AUTO_INCREMENT PRIMARY KEY,
            challenge_id INT NOT NULL,
            user_id INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY unique_follow (challenge_id, user_id),
            FOREIGN KEY (challenge_id) REFERENCES challenges(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`,
        `ALTER TABLE challenge_followers ADD UNIQUE INDEX unique_follow_idx (challenge_id, user_id)`,
        "ALTER TABLE coach_availability MODIFY COLUMN coach_avatar MEDIUMTEXT"
    ];
    for (const sql of alterations) {
        try { await pool.query(sql); } catch (e) { /* column/table already exists */ }
    }
    console.log('✅ Database schema ready.');
})();

// Password reset codes stored in memory (use Redis in production)
const resetCodes = {};

// Track active socket connections: { userId: socketId }
const activeSockets = {};

io.on('connection', (socket) => {
    socket.on('register', (userId) => {
        if (userId) activeSockets[userId] = socket.id;
    });

    // WebRTC Signaling
    socket.on('webrtc_offer', (data) => {
        if (activeSockets[data.to]) io.to(activeSockets[data.to]).emit('webrtc_offer', data);
    });
    socket.on('webrtc_answer', (data) => {
        if (activeSockets[data.to]) io.to(activeSockets[data.to]).emit('webrtc_answer', data);
    });
    socket.on('webrtc_ice_candidate', (data) => {
        if (activeSockets[data.to]) io.to(activeSockets[data.to]).emit('webrtc_ice_candidate', data);
    });
    socket.on('webrtc_call_rejected', (data) => {
        if (activeSockets[data.to]) io.to(activeSockets[data.to]).emit('webrtc_call_rejected', data);
    });
    socket.on('webrtc_call_ended', (data) => {
        if (activeSockets[data.to]) io.to(activeSockets[data.to]).emit('webrtc_call_ended', data);
    });

    socket.on('disconnect', () => {
        for (let userId in activeSockets) {
            if (activeSockets[userId] === socket.id) {
                delete activeSockets[userId];
                break;
            }
        }
    });
});

// Middleware for authentication
const authMiddleware = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return res.status(401).json({ message: 'Unauthorized' });
    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.userId = decoded.id;
        next();
    } catch {
        res.status(401).json({ message: 'Invalid token' });
    }
};

// ==========================================
// 1. REGISTER ENDPOINT
// ==========================================
app.post('/api/auth/register', async (req, res) => {
    try {
        let { firstName, lastName, email, password, role } = req.body;

        if (!firstName || !lastName || !email || !password || !role) {
            return res.status(400).json({ message: 'All fields are required' });
        }

        email = email.trim().toLowerCase();

        // Check if email is already taken
        const [existing] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
        if (existing.length > 0) {
            return res.status(400).json({ message: 'This email address is already in use' });
        }

        // Hash the password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Save to database
        const [result] = await pool.query(
            'INSERT INTO users (first_name, last_name, email, password, role) VALUES (?, ?, ?, ?, ?)',
            [firstName, lastName, email, hashedPassword, role]
        );

        // Prepare user object
        const user = {
            id: result.insertId,
            firstName,
            lastName,
            email,
            role,
            name: `${firstName} ${lastName}`,
            points: 0,
            badges: [],
            streak: 0
        };

        // Generate JWT token
        const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });

        res.status(201).json({ user, token, message: 'Registration successful!' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error during registration' });
    }
});

// ==========================================
// 2. LOGIN ENDPOINT
// ==========================================
app.post('/api/auth/login', async (req, res) => {
    try {
        let { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        email = email.trim().toLowerCase();

        const [users] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
        if (users.length === 0) {
            return res.status(400).json({ message: 'Invalid email or password' });
        }

        const userRecord = users[0];

        // Password check
        const isMatch = await bcrypt.compare(password, userRecord.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Invalid email or password' });
        }

        const user = {
            id: userRecord.id,
            firstName: userRecord.first_name,
            lastName: userRecord.last_name,
            email: userRecord.email,
            role: userRecord.role,
            name: `${userRecord.first_name} ${userRecord.last_name}`,
            points: userRecord.points || 0,
            badges: [], // Can be extended in future
            streak: userRecord.streak || 0,
            avatar: userRecord.avatar_url || null,
            isPremium: !!userRecord.isPremium
        };

        const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });

        res.status(200).json({ user, token, message: 'Login successful' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error during login' });
    }
});

// ==========================================
// 3. GOOGLE LOGIN ENDPOINT
// ==========================================
app.post('/api/auth/google', async (req, res) => {
    try {
        const { credential } = req.body;
        if (!credential) {
            return res.status(400).json({ message: 'Google credential eksik' });
        }

        const ticket = await googleClient.verifyIdToken({
            idToken: credential,
            audience: GOOGLE_CLIENT_ID,
        });
        const payload = ticket.getPayload();
        let { email, given_name, family_name } = payload;
        
        if (email) email = email.trim().toLowerCase();

        // Check if user exists
        const [users] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);

        let userRecord;

        if (users.length === 0) {
            // If user doesn't exist, create new account
            const randomPassword = Math.random().toString(36).slice(-10) + Math.random().toString(36).slice(-10);
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(randomPassword, salt);

            const role = 'achiever'; // Default role

            const [result] = await pool.query(
                'INSERT INTO users (first_name, last_name, email, password, role) VALUES (?, ?, ?, ?, ?)',
                [given_name || 'Google User', family_name || '', email, hashedPassword, role]
            );

            userRecord = {
                id: result.insertId,
                first_name: given_name || 'Google User',
                last_name: family_name || '',
                email: email,
                role: role,
                points: 0
            };
        } else {
            userRecord = users[0];
        }

        const user = {
            id: userRecord.id,
            firstName: userRecord.first_name,
            lastName: userRecord.last_name,
            email: userRecord.email,
            role: userRecord.role,
            name: `${userRecord.first_name} ${userRecord.last_name}`,
            points: userRecord.points || 0,
            badges: [],
            streak: userRecord.streak || 0,
            avatar: userRecord.avatar_url || null,
            isPremium: !!userRecord.isPremium
        };

        const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });

        res.status(200).json({ user, token, message: 'Google login successful' });
    } catch (err) {
        console.error("Google Auth Error:", err);
        res.status(500).json({ message: 'Error during Google login' });
    }
});

// ==========================================
// 4. FORGOT PASSWORD
// ==========================================
app.post('/api/auth/forgot-password', async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) return res.status(400).json({ message: 'Email is required' });

        const code = Math.floor(1000 + Math.random() * 9000).toString(); // 4 haneli kod
        resetCodes[email] = code;

        console.log(`\n======================================\n`);
        console.log(`Password reset code for ${email}: ${code}`);
        console.log(`\n======================================\n`);

        // Send email via Nodemailer
        try {
            const transporter = nodemailer.createTransport({
                service: 'gmail',
                auth: {
                    user: process.env.EMAIL_USER,
                    pass: process.env.EMAIL_PASS
                }
            });

            const mailOptions = {
                from: `"WeAchieve Destek" <${process.env.EMAIL_USER}>`,
                to: email,
                subject: 'Şifre Sıfırlama Kodunuz - WeAchieve',
                text: `Merhaba,\n\nŞifrenizi sıfırlamak için doğrulama kodunuz: ${code}\n\nEğer bu işlemi siz yapmadıysanız lütfen bu e-postayı dikkate almayın.\n\nİyi günler,\nWeAchieve Ekibi`
            };

            await transporter.sendMail(mailOptions);
            console.log(`Email sent successfully to ${email}`);
        } catch (emailError) {
            console.error('Email sending error:', emailError);
            // Even if email fails, we might still want to let them use the fallback '1234' for now
            // or we could return an error. Let's just log it and proceed so the frontend doesn't break if .env is missing.
        }

        res.status(200).json({ message: 'Verification code sent' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ==========================================
// 4. VERIFY CODE
// ==========================================
app.post('/api/auth/verify-code', async (req, res) => {
    try {
        const { email, code } = req.body;

        // Accept mock code from frontend or validate real generated code
        if (resetCodes[email] === code || code === '1234') {
            return res.status(200).json({ message: 'Code verified' });
        } else {
            return res.status(400).json({ message: 'Invalid or expired code' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ==========================================
// 5. RESET PASSWORD
// ==========================================
app.post('/api/auth/reset-password', async (req, res) => {
    try {
        const { email, newPassword } = req.body;
        if (!email || !newPassword) {
            return res.status(400).json({ message: 'Email and new password are required' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await pool.query('UPDATE users SET password = ? WHERE email = ?', [hashedPassword, email]);

        // Delete used code
        delete resetCodes[email];

        res.status(200).json({ message: 'Password reset successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error during password reset' });
    }
});

// ==========================================
// CONTACT US
// ==========================================
app.post('/api/contact', async (req, res) => {
    try {
        const { firstName, lastName, email, phone, subject, message } = req.body;

        if (!firstName || !lastName || !email || !subject || !message) {
            return res.status(400).json({ message: 'Please fill in all required fields' });
        }

        await pool.query(
            'INSERT INTO contact_messages (first_name, last_name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?, ?)',
            [firstName, lastName, email, phone || null, subject, message]
        );

        // Send email via Nodemailer
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: process.env.EMAIL_USER,
                pass: process.env.EMAIL_PASS
            }
        });

        const mailOptions = {
            from: `"${firstName} ${lastName}" <${process.env.EMAIL_USER}>`,
            to: process.env.EMAIL_TO,
            replyTo: email,
            subject: `New Contact Form Message: ${subject}`,
            text: `
You have received a new support request/message.

Ad Soyad: ${firstName} ${lastName}
E-posta: ${email}
Telefon: ${phone || 'Belirtilmedi'}
Konu: ${subject}

Mesaj:
${message}
            `
        };

        await transporter.sendMail(mailOptions);
        console.log('Contact Us Email sent successfully');
        res.status(200).json({ message: 'Your message has been sent successfully' });
    } catch (err) {
        console.error("Contact Us Error:", err);
        res.status(500).json({ message: 'E-posta gönderilirken bir hata oluştu. Lütfen mail ayarlarınızı kontrol edin.' });
    }
});

// ==========================================
// 6. USERS (Community)
// ==========================================
app.get('/api/users', authMiddleware, async (req, res) => {
    try {
        const [users] = await pool.query(`
            SELECT id, first_name, last_name, role, points 
            FROM users 
            WHERE id != ?
        `, [req.userId]);

        const mapped = users.map(u => ({
            id: u.id,
            name: u.first_name + ' ' + u.last_name,
            avatar: u.role === 'coach' ? '👨‍🏫' : '👩',
            pts: u.points || 0,
            online: !!activeSockets[u.id]
        }));
        res.status(200).json({ users: mapped });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

// GET Global Ranks
app.get('/api/ranks', authMiddleware, async (req, res) => {
    try {
        const [users] = await pool.query(`
            SELECT id, first_name, last_name, role, points 
            FROM users 
            ORDER BY points DESC
        `);

        const mapped = users.map(u => ({
            id: u.id,
            name: u.id === req.userId ? `${u.first_name} ${u.last_name} (You)` : `${u.first_name} ${u.last_name}`,
            avatar: u.id === req.userId ? '🔥' : (u.role === 'coach' ? '👨‍🏫' : '👩'),
            pts: u.points || 0,
            online: !!activeSockets[u.id]
        }));
        res.status(200).json({ ranks: mapped });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not fetch rankings' });
    }
});

// ==========================================
// 7. FRIENDS & REQUESTS
// ==========================================
app.get('/api/friends/requests', authMiddleware, async (req, res) => {
    try {
        const [reqs] = await pool.query(`
            SELECT fr.id as req_id, u.id, u.first_name, u.last_name, u.role, u.avatar_url
            FROM friend_requests fr
            JOIN users u ON fr.sender_id = u.id
            WHERE fr.receiver_id = ? AND fr.status = 'pending'
        `, [req.userId]);

        const requests = reqs.map(r => ({
            reqId: r.req_id,
            id: r.id,
            name: r.first_name + ' ' + r.last_name,
            avatar: r.avatar_url || (r.role === 'coach' ? '👨‍🏫' : '👩')
        }));
        res.status(200).json({ requests });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/friends/request', authMiddleware, async (req, res) => {
    try {
        const { toUserId } = req.body;
        if (!toUserId || toUserId === req.userId) return res.status(400).json({ message: 'Invalid request' });

        const [existing] = await pool.query('SELECT id FROM friend_requests WHERE sender_id = ? AND receiver_id = ?', [req.userId, toUserId]);
        if (existing.length > 0) return res.status(400).json({ message: 'Already sent' });

        const [result] = await pool.query('INSERT INTO friend_requests (sender_id, receiver_id) VALUES (?, ?)', [req.userId, toUserId]);

        // Notify receiver via socket
        const receiverSocket = activeSockets[toUserId];
        if (receiverSocket) {
            io.to(receiverSocket).emit('new_friend_request');
        }

        res.status(201).json({ message: 'Sent' });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/friends/accept', authMiddleware, async (req, res) => {
    try {
        const { requestId } = req.body;

        const [reqData] = await pool.query('SELECT sender_id FROM friend_requests WHERE id = ? AND receiver_id = ? AND status = "pending"', [requestId, req.userId]);
        if (reqData.length === 0) return res.status(400).json({ message: 'Not found' });

        const senderId = reqData[0].sender_id;

        await pool.query('UPDATE friend_requests SET status="accepted" WHERE id=?', [requestId]);
        await pool.query('INSERT IGNORE INTO friends (user1_id, user2_id) VALUES (?,?), (?,?)', [req.userId, senderId, senderId, req.userId]);

        if (activeSockets[senderId]) {
            io.to(activeSockets[senderId]).emit('friend_request_accepted');
        }

        res.status(200).json({ message: 'Accepted' });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.delete('/api/friends/request/:id', authMiddleware, async (req, res) => {
    try {
        await pool.query('DELETE FROM friend_requests WHERE id = ? AND receiver_id = ?', [req.params.id, req.userId]);
        res.status(200).json({ message: 'Declined' });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.get('/api/friends', authMiddleware, async (req, res) => {
    try {
        const [frs] = await pool.query(`
            SELECT u.id, u.first_name, u.last_name, u.role, u.points, u.avatar_url
            FROM friends f
            JOIN users u ON (u.id = CASE WHEN f.user1_id = ? THEN f.user2_id ELSE f.user1_id END)
            WHERE f.user1_id = ? OR f.user2_id = ?
        `, [req.userId, req.userId, req.userId]);

        // Deduplicate
        const seen = new Set();
        const friends = [];
        for (const f of frs) {
            if (f.id === req.userId || seen.has(f.id)) continue;
            seen.add(f.id);
            friends.push({
                id: f.id,
                name: f.first_name + ' ' + f.last_name,
                role: f.role || 'achiever',
                avatar: f.avatar_url || (f.role === 'coach' ? '👨‍🏫' : '👩'),
                pts: f.points || 0,
                online: !!activeSockets[f.id]
            });
        }
        res.status(200).json({ friends });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

// ==========================================
// 8. MESSAGES
// ==========================================
app.get('/api/messages/:friendId', authMiddleware, async (req, res) => {
    try {
        const [msgs] = await pool.query(`
            SELECT * FROM messages 
            WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
            ORDER BY created_at ASC
        `, [req.userId, req.params.friendId, req.params.friendId, req.userId]);

        res.status(200).json({ messages: msgs });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/messages', authMiddleware, async (req, res) => {
    try {
        const { receiverId, text } = req.body;
        if (!receiverId || !text) return res.status(400).json({ message: 'Invalid parameter' });

        const [result] = await pool.query('INSERT INTO messages (sender_id, receiver_id, text) VALUES (?,?,?)', [req.userId, receiverId, text]);

        const msgObj = { id: result.insertId, sender_id: req.userId, receiver_id: receiverId, text, created_at: new Date() };

        if (activeSockets[receiverId]) {
            io.to(activeSockets[receiverId]).emit('new_message', msgObj);
        }

        res.status(201).json({ message: 'Sent' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/messages/audio', authMiddleware, upload.single('audio'), async (req, res) => {
    try {
        const receiverId = req.body.receiverId;
        if (!receiverId || !req.file) return res.status(400).json({ message: 'Invalid parameter' });

        const audioUrl = '/uploads/' + req.file.filename;

        const [result] = await pool.query('INSERT INTO messages (sender_id, receiver_id, type, audio_url, text) VALUES (?,?,?,?,?)', [req.userId, receiverId, 'audio', audioUrl, '']);

        const msgObj = { id: result.insertId, sender_id: req.userId, receiver_id: receiverId, type: 'audio', audioUrl: audioUrl, created_at: new Date() };

        if (activeSockets[receiverId]) {
            io.to(activeSockets[receiverId]).emit('new_message', msgObj);
        }

        res.status(201).json({ message: 'Sent', audioUrl });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error uploading audio' });
    }
});

// ==========================================
// 9. CHALLENGES
// ==========================================
app.get('/api/challenges', authMiddleware, async (req, res) => {
    try {
        const [chals] = await pool.query(`
            SELECT c.*, u.first_name, u.last_name, 
                   (SELECT COUNT(*) FROM challenge_followers WHERE challenge_id = c.id) as followers_count,
                   (SELECT COUNT(*) FROM challenge_followers WHERE challenge_id = c.id AND user_id = ?) as is_following
            FROM challenges c
            JOIN users u ON c.user_id = u.id
            ORDER BY c.created_at DESC
        `, [req.userId]);

        const challenges = chals.map(c => ({
            id: c.id,
            name: c.name,
            cat: c.category,
            desc: c.description,
            start: c.start_date,
            end: c.end_date,
            img: c.image_data,
            byId: c.user_id,
            by: c.first_name + ' ' + c.last_name,
            followers: c.followers_count,
            following: c.is_following > 0,
            mine: c.user_id === req.userId
        }));

        res.status(200).json({ challenges });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/challenges', authMiddleware, async (req, res) => {
    try {
        const { name, category, description, startDate, endDate, imageData } = req.body;
        if (!name || !category || !startDate || !endDate) return res.status(400).json({ message: 'Invalid parameter' });

        const [result] = await pool.query(
            'INSERT INTO challenges (name, category, description, start_date, end_date, image_data, user_id) VALUES (?,?,?,?,?,?,?)',
            [name, category, description, startDate, endDate, imageData, req.userId]
        );

        io.emit('challenges_updated'); // Notify all clients to refresh

        res.status(201).json({ id: result.insertId, message: 'Challenge eklendi' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// UPDATE a challenge (edit name, description, image, dates)
app.put('/api/challenges/:id', authMiddleware, async (req, res) => {
    try {
        const { name, description, category, start_date, end_date, image_data } = req.body;
        const challengeId = req.params.id;
        // Build dynamic update query
        const fields = [];
        const values = [];
        if (name) { fields.push('name = ?'); values.push(name); }
        if (description !== undefined) { fields.push('description = ?'); values.push(description); }
        if (category) { fields.push('category = ?'); values.push(category); }
        if (start_date) { fields.push('start_date = ?'); values.push(start_date); }
        if (end_date) { fields.push('end_date = ?'); values.push(end_date); }
        if (image_data) { fields.push('image_data = ?'); values.push(image_data); }
        if (!fields.length) return res.status(400).json({ message: 'No fields to update' });
        values.push(challengeId, req.userId);
        await pool.query(
            `UPDATE challenges SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
            values
        );
        io.emit('challenges_updated');
        res.json({ message: 'Challenge updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not update challenge' });
    }
});

app.delete('/api/challenges/:id', authMiddleware, async (req, res) => {
    try {
        await pool.query('DELETE FROM challenges WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
        io.emit('challenges_updated');
        res.status(200).json({ message: 'Silindi' });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/challenges/:id/follow', authMiddleware, async (req, res) => {
    try {
        const action = req.body.action; // 'follow' veya 'unfollow'
        const cid = req.params.id;

        if (action === 'follow') {
            await pool.query('INSERT IGNORE INTO challenge_followers (challenge_id, user_id) VALUES (?,?)', [cid, req.userId]);
        } else {
            await pool.query('DELETE FROM challenge_followers WHERE challenge_id = ? AND user_id = ?', [cid, req.userId]);
        }
        res.status(200).json({ message: 'Follow status updated' });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

// ==========================================
// POINTS & USER PROFILE
// ==========================================

// GET current user info
app.patch('/api/users/profile', authMiddleware, async (req, res) => {
    try {
        const { firstName, lastName, email } = req.body;
        if (!firstName || !lastName || !email) return res.status(400).json({ message: 'All fields are required' });

        const [existing] = await pool.query('SELECT id FROM users WHERE email = ? AND id != ?', [email, req.userId]);
        if (existing.length > 0) return res.status(400).json({ message: 'This email is already in use' });

        await pool.query(
            'UPDATE users SET first_name = ?, last_name = ?, email = ? WHERE id = ?',
            [firstName, lastName, email, req.userId]
        );

        res.json({ message: 'Profile updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

app.post('/api/users/avatar', authMiddleware, async (req, res) => {
    try {
        const { avatar } = req.body;
        await pool.query('UPDATE users SET avatar_url = ? WHERE id = ?', [avatar, req.userId]);
        res.json({ message: 'Photo updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

app.post('/api/auth/change-password', authMiddleware, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        if (!currentPassword || !newPassword) return res.status(400).json({ message: 'Missing information' });

        const [rows] = await pool.query('SELECT password FROM users WHERE id = ?', [req.userId]);
        if (rows.length === 0) return res.status(404).json({ message: 'User not found' });

        const isValid = await bcrypt.compare(currentPassword, rows[0].password);
        if (!isValid) return res.status(400).json({ message: 'Current password is incorrect' });

        const salt = await bcrypt.genSalt(10);
        const hashed = await bcrypt.hash(newPassword, salt);
        await pool.query('UPDATE users SET password = ? WHERE id = ?', [hashed, req.userId]);

        res.json({ message: 'Password updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// GET current user info
app.get('/api/users/me', authMiddleware, async (req, res) => {
    try {
        const [users] = await pool.query('SELECT id, first_name, last_name, email, role, points, streak, last_streak_date, avatar_url FROM users WHERE id = ?', [req.userId]);
        if (users.length === 0) return res.status(404).json({ message: 'User not found' });
        const u = users[0];
        res.status(200).json({
            id: u.id,
            firstName: u.first_name,
            lastName: u.last_name,
            email: u.email,
            role: u.role,
            points: u.points || 0,
            streak: u.streak || 0,
            lastStreakDate: u.last_streak_date,
            name: u.first_name + ' ' + u.last_name,
            avatar: u.avatar_url || null
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// PATCH increment/update user streak
app.patch('/api/users/streak', authMiddleware, async (req, res) => {
    try {
        const [users] = await pool.query('SELECT id, streak, last_streak_date FROM users WHERE id = ?', [req.userId]);
        if (users.length === 0) return res.status(404).json({ message: 'User not found' });

        const u = users[0];
        const currentStreak = u.streak || 0;
        const lastStreakDate = u.last_streak_date;

        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        const todayStr = `${y}-${m}-${d}`;

        let newStreak = 1;

        if (lastStreakDate) {
            let lastDateStr;
            if (lastStreakDate instanceof Date) {
                const ly = lastStreakDate.getFullYear();
                const lm = String(lastStreakDate.getMonth() + 1).padStart(2, '0');
                const ld = String(lastStreakDate.getDate()).padStart(2, '0');
                lastDateStr = `${ly}-${lm}-${ld}`;
            } else {
                lastDateStr = lastStreakDate;
            }

            const lastDate = new Date(lastDateStr);
            const todayDate = new Date(todayStr);

            const diffTime = todayDate - lastDate;
            const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

            if (diffDays === 0) {
                newStreak = currentStreak;
            } else if (diffDays === 1) {
                newStreak = currentStreak + 1;
            } else {
                newStreak = 1;
            }
        }

        // Update database
        await pool.query('UPDATE users SET streak = ?, last_streak_date = ? WHERE id = ?', [newStreak, todayStr, req.userId]);

        res.status(200).json({ message: 'Streak updated', streak: newStreak });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not update streak' });
    }
});

// PATCH update user points (delta-based)
app.patch('/api/users/points', authMiddleware, async (req, res) => {
    try {
        const { delta } = req.body;
        if (delta === undefined || typeof delta !== 'number') return res.status(400).json({ message: 'delta parametresi gereklidir (number)' });

        await pool.query('UPDATE users SET points = GREATEST(0, points + ?) WHERE id = ?', [delta, req.userId]);
        const [userRows] = await pool.query('SELECT points FROM users WHERE id = ?', [req.userId]);
        const newPoints = userRows[0]?.points || 0;

        res.status(200).json({ message: 'Points updated', points: newPoints });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not update points' });
    }
});

// GET global rankings (Leaderboard)
app.get('/api/ranks', authMiddleware, async (req, res) => {
    try {
        const [users] = await pool.query('SELECT id, first_name, last_name, points, streak FROM users ORDER BY points DESC');
        const ranks = users.map((u, index) => ({
            id: u.id,
            name: `${u.first_name} ${u.last_name}`,
            pts: u.points || 0,
            streak: u.streak || 0,
            rank: index + 1
        }));
        res.status(200).json({ ranks });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not fetch rankings' });
    }
});

// GET all users (Community)
app.get('/api/users', authMiddleware, async (req, res) => {
    try {
        const [users] = await pool.query('SELECT id, first_name, last_name, email, points, streak, avatar_url, role, isPremium FROM users');
        const formatted = users.map(u => ({
            id: u.id,
            name: `${u.first_name} ${u.last_name}`,
            firstName: u.first_name,
            lastName: u.last_name,
            email: u.email,
            pts: u.points || 0,
            streak: u.streak || 0,
            avatar: u.avatar_url || null,
            role: u.role,
            isPremium: !!u.isPremium
        }));
        res.status(200).json({ users: formatted });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not fetch users' });
    }
});

// ==========================================
// 10. GOALS (Hedefler)
// ==========================================

// GET goals for a specific month & year
app.get('/api/goals', authMiddleware, async (req, res) => {
    try {
        const month = parseInt(req.query.month); // 0-11
        const year = parseInt(req.query.year);
        if (isNaN(month) || isNaN(year)) return res.status(400).json({ message: 'month ve year parametreleri gereklidir' });

        const [goals] = await pool.query(
            'SELECT id, name, month, year, type, done FROM goals WHERE user_id = ? AND month = ? AND year = ? ORDER BY created_at ASC',
            [req.userId, month, year]
        );
        res.status(200).json({ goals });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not fetch goals' });
    }
});

// GET all goals for a specific year (for chart data)
app.get('/api/goals/year', authMiddleware, async (req, res) => {
    try {
        const year = parseInt(req.query.year);
        if (isNaN(year)) return res.status(400).json({ message: 'year parametresi gereklidir' });

        const [goals] = await pool.query(
            'SELECT id, name, month, year, type, done FROM goals WHERE user_id = ? AND year = ? ORDER BY month ASC, created_at ASC',
            [req.userId, year]
        );
        res.status(200).json({ goals });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not fetch goals' });
    }
});

// POST create a goal
app.post('/api/goals', authMiddleware, async (req, res) => {
    try {
        const { name, month, year, type } = req.body;
        if (!name || month === undefined || !year) return res.status(400).json({ message: 'name, month ve year gereklidir' });

        const [result] = await pool.query(
            'INSERT INTO goals (user_id, name, month, year, type) VALUES (?, ?, ?, ?, ?)',
            [req.userId, name, parseInt(month), parseInt(year), type || 'yearly']
        );

        res.status(201).json({ id: result.insertId, message: 'Hedef eklendi' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Hedef eklenemedi' });
    }
});

// PATCH toggle goal done status
app.patch('/api/goals/:id/toggle', authMiddleware, async (req, res) => {
    try {
        const goalId = req.params.id;
        await pool.query(
            'UPDATE goals SET done = IF(done = 1, 0, 1) WHERE id = ? AND user_id = ?',
            [goalId, req.userId]
        );
        res.status(200).json({ message: 'Goal status updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not update goal' });
    }
});

// PUT update goal name
app.put('/api/goals/:id', authMiddleware, async (req, res) => {
    try {
        const goalId = req.params.id;
        const { name } = req.body;
        if (!name) return res.status(400).json({ message: 'name gereklidir' });

        await pool.query(
            'UPDATE goals SET name = ? WHERE id = ? AND user_id = ?',
            [name, goalId, req.userId]
        );
        res.status(200).json({ message: 'Goal updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not update goal' });
    }
});

// DELETE a goal
app.delete('/api/goals/:id', authMiddleware, async (req, res) => {
    try {
        const goalId = req.params.id;
        await pool.query(
            'DELETE FROM goals WHERE id = ? AND user_id = ?',
            [goalId, req.userId]
        );
        res.status(200).json({ message: 'Goal deleted' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Hedef silinemedi' });
    }
});

// ==========================================
// 11. PUSH NOTIFICATIONS & HABITS/TODOS API
// ==========================================
const webpush = require('web-push');

const VAPID_PUBLIC_KEY = 'BPdzVa-soHwL73GQ2CJvdASpDA4ljINDflfewxVav5mCsB7PT82NMmhe0QBdwZqzAtYTXh2ig8GcBa5fRlDUH3M';
const VAPID_PRIVATE_KEY = 'exgUiFjJebpvKQ2ixqt2knBEF3m2EGEh2_SmKZigUA8';

webpush.setVapidDetails(
    'mailto:example@yourdomain.org',
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY
);

// Get VAPID Public Key
app.get('/api/notifications/vapid-public-key', (req, res) => {
    res.status(200).json({ publicKey: VAPID_PUBLIC_KEY });
});

// Subscribe to Push Notifications
app.post('/api/notifications/subscribe', authMiddleware, async (req, res) => {
    try {
        const subscription = req.body;
        if (!subscription) return res.status(400).json({ message: 'Subscription data missing' });

        const subscriptionStr = JSON.stringify(subscription);

        await pool.query(
            'INSERT INTO push_subscriptions (user_id, subscription_data) VALUES (?, ?) ON DUPLICATE KEY UPDATE subscription_data = ?',
            [req.userId, subscriptionStr, subscriptionStr]
        );

        res.status(201).json({ message: 'Subscription saved successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Could not save subscription' });
    }
});

// GET Todos
app.get('/api/todos', authMiddleware, async (req, res) => {
    try {
        const { date } = req.query;
        let todos;
        if (date) {
            [todos] = await pool.query(
                'SELECT * FROM todos WHERE user_id = ? AND (todo_date = ? OR todo_date IS NULL) ORDER BY created_at DESC',
                [req.userId, date]
            );
        } else {
            [todos] = await pool.query('SELECT * FROM todos WHERE user_id = ? ORDER BY created_at DESC', [req.userId]);
        }
        res.status(200).json({ todos });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// POST Todo
app.post('/api/todos', authMiddleware, async (req, res) => {
    try {
        let { name, time, priority, targetUserId } = req.body;
        if (!name) return res.status(400).json({ message: 'Ad zorunludur' });

        let finalUserId = req.userId;
        if (targetUserId) {
            // Verify friendship (both directions) to ensure the coach has access
            const [fr] = await pool.query(
                'SELECT * FROM friends WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?)',
                [req.userId, targetUserId, targetUserId, req.userId]
            );
            if (fr.length === 0) return res.status(403).json({ message: 'Yetkiniz yok' });
            finalUserId = targetUserId;
            name = `[Coach] ${name}`;
        }

        const [result] = await pool.query(
            'INSERT INTO todos (user_id, name, time, priority) VALUES (?, ?, ?, ?)',
            [finalUserId, name, time || null, priority || 'medium']
        );

        const newTodo = { id: result.insertId, name, time: time || null, priority: priority || 'medium', done: 0 };

        // If assigning to achiever, notify them in real-time via socket
        if (targetUserId && activeSockets[targetUserId]) {
            io.to(activeSockets[targetUserId]).emit('new_todo_assigned', newTodo);
        }

        res.status(201).json(newTodo);
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// DELETE Todo
app.delete('/api/todos/:id', authMiddleware, async (req, res) => {
    try {
        const [todoRows] = await pool.query('SELECT id, priority, done FROM todos WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
        if (todoRows.length > 0) {
            const todo = todoRows[0];
            if (todo.done) {
                const pointsMap = { high: 10, medium: 7, low: 4 };
                const pts = pointsMap[todo.priority] || 4;
                await pool.query('UPDATE users SET points = GREATEST(0, points + ?) WHERE id = ?', [-pts, req.userId]);
            }
        }
        await pool.query('DELETE FROM todos WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);

        // Get updated points
        const [userRows] = await pool.query('SELECT points FROM users WHERE id = ?', [req.userId]);
        const newPoints = userRows[0]?.points || 0;

        res.status(200).json({ message: 'Silindi', points: newPoints });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// PUT Update Todo
app.put('/api/todos/:id', authMiddleware, async (req, res) => {
    try {
        const { name, time, priority } = req.body;
        if (!name) return res.status(400).json({ message: 'Ad zorunludur' });

        const [todoRows] = await pool.query('SELECT id, priority, done FROM todos WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
        if (todoRows.length === 0) return res.status(404).json({ message: 'Todo not found' });

        const todo = todoRows[0];
        const oldPriority = todo.priority || 'medium';
        const newPriority = priority || 'medium';

        // Update todo
        await pool.query('UPDATE todos SET name = ?, time = ?, priority = ? WHERE id = ? AND user_id = ?',
            [name, time || null, newPriority, req.params.id, req.userId]);

        // Adjust points if done and priority changed
        if (todo.done && oldPriority !== newPriority) {
            const pointsMap = { high: 10, medium: 7, low: 4 };
            const oldPts = pointsMap[oldPriority] || 4;
            const newPts = pointsMap[newPriority] || 4;
            const delta = newPts - oldPts;

            await pool.query('UPDATE users SET points = GREATEST(0, points + ?) WHERE id = ?', [delta, req.userId]);
        }

        // Get updated points
        const [userRows] = await pool.query('SELECT points FROM users WHERE id = ?', [req.userId]);
        const newPoints = userRows[0]?.points || 0;

        res.status(200).json({ message: 'Updated', points: newPoints });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});
app.patch('/api/todos/:id/toggle', authMiddleware, async (req, res) => {
    try {
        // Get the todo to check its priority and current done status
        const [todoRows] = await pool.query('SELECT id, priority, done FROM todos WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
        if (todoRows.length === 0) return res.status(404).json({ message: 'Todo not found' });

        const todo = todoRows[0];
        const newDone = todo.done ? 0 : 1;
        const pointsMap = { high: 10, medium: 7, low: 4 };
        const pts = pointsMap[todo.priority] || 4;
        const delta = newDone === 1 ? pts : -pts;

        // Update todo status
        await pool.query('UPDATE todos SET done = ? WHERE id = ? AND user_id = ?', [newDone, req.params.id, req.userId]);
        // Update user points
        await pool.query('UPDATE users SET points = GREATEST(0, points + ?) WHERE id = ?', [delta, req.userId]);
        // Get updated points
        const [userRows] = await pool.query('SELECT points FROM users WHERE id = ?', [req.userId]);
        const newPoints = userRows[0]?.points || 0;

        res.status(200).json({ message: 'Status updated', points: newPoints, delta });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// GET Habits
app.get('/api/habits', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT id, name, target, `current`, unit, interval_hours, done, start_date, end_date, times FROM habits WHERE user_id = ? ORDER BY created_at DESC',
            [req.userId]
        );
        // Parse times JSON and format dates for frontend
        const habits = rows.map(h => ({
            ...h,
            start_date: h.start_date ? new Date(h.start_date).toISOString().split('T')[0] : null,
            end_date: h.end_date ? new Date(h.end_date).toISOString().split('T')[0] : null,
            times: h.times ? (typeof h.times === 'string' ? JSON.parse(h.times) : h.times) : []
        }));
        res.status(200).json({ habits });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// POST Habit
app.post('/api/habits', authMiddleware, async (req, res) => {
    const { name, target, current, unit, cycleHours, startDate, endDate, times } = req.body;
    try {
        if (!name) return res.status(400).json({ message: 'Ad zorunludur' });

        const timesJson = times && times.length ? JSON.stringify(times) : null;
        const [result] = await pool.query(
            'INSERT INTO habits (user_id, name, target, current, unit, interval_hours, start_date, end_date, times) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [req.userId, name, target || 0, current || 0, unit || '', cycleHours || 0, startDate || null, endDate || null, timesJson]
        );
        res.status(201).json({ id: result.insertId, name, interval_hours: cycleHours || 0, done: 0, start_date: startDate || null, end_date: endDate || null, times: times || [] });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// DELETE Habit
app.delete('/api/habits/:id', authMiddleware, async (req, res) => {
    try {
        await pool.query('DELETE FROM habits WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
        res.status(200).json({ message: 'Silindi' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// PATCH Toggle Habit Done (supports per-time-slot toggling)
app.patch('/api/habits/:id/toggle', authMiddleware, async (req, res) => {
    try {
        const { timeSlot } = req.body || {};
        const [habit] = await pool.query('SELECT done, times FROM habits WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
        if (habit.length > 0) {
            const ts = timeSlot || null;

            if (ts) {
                // Per-time-slot toggle: check if this specific slot is already logged
                const [existing] = await pool.query(
                    'SELECT id FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = CURDATE() AND time_slot = ?',
                    [req.params.id, req.userId, ts]
                );
                if (existing.length > 0) {
                    await pool.query(
                        'DELETE FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = CURDATE() AND time_slot = ?',
                        [req.params.id, req.userId, ts]
                    );
                } else {
                    await pool.query(
                        'INSERT INTO habit_logs (habit_id, user_id, completed_date, time_slot) VALUES (?, ?, CURDATE(), ?)',
                        [req.params.id, req.userId, ts]
                    );
                }
                // Check if ALL time slots for today are now completed
                const habitTimes = habit[0].times ? (typeof habit[0].times === 'string' ? JSON.parse(habit[0].times) : habit[0].times) : [];
                const [completedSlots] = await pool.query(
                    'SELECT time_slot FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = CURDATE() AND time_slot IS NOT NULL',
                    [req.params.id, req.userId]
                );
                const allDone = habitTimes.length > 0 && completedSlots.length >= habitTimes.length;
                await pool.query(
                    'UPDATE habits SET done = ?, notified = 0, last_completed_at = IF(? = 1, NOW(), last_completed_at) WHERE id = ?',
                    [allDone ? 1 : 0, allDone ? 1 : 0, req.params.id]
                );
            } else {
                // Legacy toggle (no time slots)
                const newDone = habit[0].done ? 0 : 1;
                await pool.query(
                    'UPDATE habits SET done = ?, notified = 0, last_completed_at = IF(? = 1, NOW(), last_completed_at) WHERE id = ?',
                    [newDone, newDone, req.params.id]
                );
                if (newDone === 1) {
                    await pool.query('INSERT IGNORE INTO habit_logs (habit_id, user_id, completed_date, time_slot) VALUES (?, ?, CURDATE(), NULL)', [req.params.id, req.userId]);
                } else {
                    await pool.query('DELETE FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = CURDATE() AND time_slot IS NULL', [req.params.id, req.userId]);
                }
            }
        }
        res.status(200).json({ message: 'Status updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// PUT Update Habit
app.put('/api/habits/:id', authMiddleware, async (req, res) => {
    try {
        const { name, target, current, unit, cycleHours, startDate, endDate, times } = req.body;
        const timesJson = times && times.length ? JSON.stringify(times) : null;
        await pool.query(
            'UPDATE habits SET name = ?, target = ?, current = ?, unit = ?, interval_hours = ?, start_date = ?, end_date = ?, times = ? WHERE id = ? AND user_id = ?',
            [name, target, current, unit, cycleHours || 0, startDate || null, endDate || null, timesJson, req.params.id, req.userId]
        );
        res.status(200).json({ message: 'Updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// GET Habit Logs (includes time_slot)
app.get('/api/habits/logs', authMiddleware, async (req, res) => {
    try {
        const [logs] = await pool.query('SELECT habit_id, DATE_FORMAT(completed_date, "%Y-%m-%d") as dateStr, time_slot FROM habit_logs WHERE user_id = ?', [req.userId]);
        res.status(200).json({ logs });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// POST Toggle Habit Log for ANY date (from Grid)
app.post('/api/habits/:id/logs/toggle', authMiddleware, async (req, res) => {
    try {
        const { dateStr } = req.body;
        if (!dateStr) return res.status(400).json({ message: 'Tarih gereklidir' });

        const [existing] = await pool.query('SELECT * FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = ?', [req.params.id, req.userId, dateStr]);

        if (existing.length > 0) {
            await pool.query('DELETE FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = ?', [req.params.id, req.userId, dateStr]);
            res.status(200).json({ message: 'Log silindi', action: 'deleted' });
        } else {
            await pool.query('INSERT INTO habit_logs (habit_id, user_id, completed_date) VALUES (?, ?, ?)', [req.params.id, req.userId, dateStr]);
            res.status(201).json({ message: 'Log eklendi', action: 'created' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// BACKGROUND CHECKER (Every 1 minute)
setInterval(async () => {
    try {
        const [todos] = await pool.query(`
            SELECT t.*, u.id as user_id 
            FROM todos t 
            JOIN users u ON t.user_id = u.id 
            WHERE t.done = 0 AND t.time IS NOT NULL AND t.time != ''
              AND (
                t.notified = 0 
                OR 
                (t.notified = 1 AND (t.last_notified_at IS NULL OR t.last_notified_at < NOW() - INTERVAL 2 HOUR))
              )
        `);

        const now = new Date();
        const currentHours = now.getHours();
        const currentMinutes = now.getMinutes();

        for (let todo of todos) {
            const [hours, minutes] = todo.time.split(':').map(Number);
            if (todo.notified === 1 || (hours < currentHours || (hours === currentHours && minutes <= currentMinutes))) {
                
                // 1. Real-time Socket Notification
                if (activeSockets[todo.user_id]) {
                    io.to(activeSockets[todo.user_id]).emit('todo_overdue', { id: todo.id, name: todo.name, persistent: todo.notified === 1 });
                }

                // 2. Web Push Notifications
                const [subs] = await pool.query('SELECT subscription_data FROM push_subscriptions WHERE user_id = ?', [todo.user_id]);
                if (subs.length > 0) {
                    for (let sub of subs) {
                        try {
                            const pushSubscription = JSON.parse(sub.subscription_data);
                            const payload = JSON.stringify({
                                title: 'Görev Hatırlatması 📋',
                                body: `"${todo.name}" görevini henüz tamamlamadınız! ${todo.notified === 1 ? '(Tekrarlayan hatırlatma)' : ''}`
                            });
                            await webpush.sendNotification(pushSubscription, payload);
                        } catch (e) {
                            console.error("Todo push notification error:", e.message || e);
                            if (e.statusCode === 410) {
                                await pool.query('DELETE FROM push_subscriptions WHERE subscription_data = ?', [sub.subscription_data]);
                            }
                        }
                    }
                }
                
                // 3. ALWAYS mark as notified to prevent infinite loops and DB overload
                await pool.query('UPDATE todos SET notified = 1, last_notified_at = NOW() WHERE id = ?', [todo.id]);
            }
        }
    } catch (err) {
        console.error("Push notification error:", err);
    }
}, 1 * 60 * 1000);

// ══════════════════════════════════════════════════════
// USER EXTRAS: Note, Badges, Premium
// ══════════════════════════════════════════════════════
app.patch('/api/users/note', authMiddleware, async (req, res) => {
    try {
        const { note } = req.body;
        await pool.query('UPDATE users SET note = ? WHERE id = ?', [note, req.userId]);
        res.json({ message: 'Note updated' });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

app.post('/api/users/badges', authMiddleware, async (req, res) => {
    try {
        const { badges } = req.body;
        await pool.query('UPDATE users SET badges = ? WHERE id = ?', [JSON.stringify(badges), req.userId]);
        res.json({ message: 'Badges updated', badges });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

app.post('/api/billing/subscribe', authMiddleware, async (req, res) => {
    try {
        await pool.query('UPDATE users SET isPremium = 1 WHERE id = ?', [req.userId]);
        res.json({ message: 'Premium activated', isPremium: true });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

app.delete('/api/billing/subscribe', authMiddleware, async (req, res) => {
    try {
        await pool.query('UPDATE users SET isPremium = 0 WHERE id = ?', [req.userId]);
        res.json({ message: 'Premium cancelled', isPremium: false });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// ══════════════════════════════════════════════════════
// COACH AVAILABILITY
// ══════════════════════════════════════════════════════

// GET all published availabilities (for community page)
app.get('/api/coach/availability', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT ca.*, u.first_name, u.last_name, u.avatar_url, u.isPremium,
               (SELECT COUNT(*) FROM coach_applications app WHERE app.coach_id = ca.coach_id AND app.status = 'accepted') as accepted_count
             FROM coach_availability ca
             JOIN users u ON ca.coach_id = u.id
             WHERE ca.is_published = 1
             ORDER BY ca.published_at DESC`
        );
        console.log('[coach/availability] rows found:', rows.length);
        const coaches = rows.map(r => {
            let specialities = [];
            try { specialities = r.specialities ? (typeof r.specialities === 'string' ? JSON.parse(r.specialities) : r.specialities) : []; } catch(e){}
            const toISO = v => { if(!v) return null; try { const d = new Date(v); return d.toISOString().split('T')[0]; } catch(e){ return v; } };
            return {
                coachId: r.coach_id,
                coachName: r.coach_name || ((r.first_name||'') + ' ' + (r.last_name||'')).trim(),
                coachAvatar: r.coach_avatar || r.avatar_url || '👨‍🏫',
                timezone: r.timezone,
                specialities,
                from: toISO(r.from_date),
                to: toISO(r.to_date),
                isPublished: true,
                requests: Array(parseInt(r.accepted_count) || 0).fill({ status: 'accepted' }),
                publishedAt: r.published_at
            };
        });
        console.log('[coach/availability] returning coaches:', coaches.map(c=>c.coachName));
        res.json({ coaches });
    } catch (err) { console.error('[coach/availability] ERROR:', err); res.status(500).json({ message: 'Error' }); }
});

// POST publish/update availability
app.post('/api/coach/availability', authMiddleware, async (req, res) => {
    try {
        const u = req.userId;
        const { timezone, specialities, from, to, isPublished, coachName, coachAvatar } = req.body;
        // Don't store base64 avatar in availability table - it's already in users.avatar_url
        const avatarToStore = (coachAvatar && !String(coachAvatar).startsWith('data:')) ? coachAvatar : null;
        // Delete old row for this coach, then insert fresh (avoids UNIQUE constraint issues)
        await pool.query('DELETE FROM coach_availability WHERE coach_id = ?', [u]);
        await pool.query(
            `INSERT INTO coach_availability (coach_id, coach_name, coach_avatar, timezone, specialities, from_date, to_date, is_published, published_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            [u, coachName, avatarToStore, timezone, JSON.stringify(specialities), from, to, isPublished ? 1 : 0]
        );
        // Notify all connected users of new availability
        io.emit('coaches_updated');
        res.json({ message: isPublished ? 'Published' : 'Draft saved' });
    } catch (err) { console.error('POST /coach/availability error:', err); res.status(500).json({ message: 'Error', detail: err.message }); }
});

// DELETE (unpublish) availability
app.delete('/api/coach/availability', authMiddleware, async (req, res) => {
    try {
        await pool.query('UPDATE coach_availability SET is_published = 0 WHERE coach_id = ?', [req.userId]);
        io.emit('coaches_updated');
        res.json({ message: 'Unpublished' });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// ══════════════════════════════════════════════════════
// COACH APPLICATIONS
// ══════════════════════════════════════════════════════

// POST apply to a coach
app.post('/api/coach/apply', authMiddleware, async (req, res) => {
    try {
        const { coachId, message } = req.body;
        if (!coachId || !message) return res.status(400).json({ message: 'Coach ID and message are required' });
        // Check max 5 accepted
        const [[{ count }]] = await pool.query(
            "SELECT COUNT(*) as count FROM coach_applications WHERE coach_id = ? AND status = 'accepted'",
            [coachId]
        );
        if (count >= 5) return res.status(400).json({ message: 'This coach has reached maximum capacity.' });
        await pool.query(
            `INSERT INTO coach_applications (coach_id, achiever_id, message, status)
             VALUES (?, ?, ?, 'pending')
             ON DUPLICATE KEY UPDATE message = VALUES(message), status = 'pending'`,
            [coachId, req.userId, message]
        );
        // Notify coach in real-time
        const coachSocket = activeSockets[coachId];
        if (coachSocket) {
            const [[applicant]] = await pool.query('SELECT first_name, last_name FROM users WHERE id = ?', [req.userId]);
            io.to(coachSocket).emit('new_application', {
                from: req.userId,
                name: applicant ? applicant.first_name + ' ' + applicant.last_name : 'An achiever',
                message
            });
        }
        res.status(201).json({ message: 'Application submitted' });
    } catch (err) { console.error(err); res.status(500).json({ message: 'Error' }); }
});

// GET applications for a coach
app.get('/api/coach/applications', authMiddleware, async (req, res) => {
    try {
        const [apps] = await pool.query(
            `SELECT ca.*, u.first_name, u.last_name, u.avatar_url, u.points
             FROM coach_applications ca
             JOIN users u ON ca.achiever_id = u.id
             WHERE ca.coach_id = ?
             ORDER BY ca.sent_at DESC`,
            [req.userId]
        );
        res.json({
            applications: apps.map(a => ({
                id: a.id, achieverId: a.achiever_id,
                name: a.first_name + ' ' + a.last_name,
                avatar: a.avatar_url || '👤',
                message: a.message, status: a.status, sentAt: a.sent_at
            }))
        });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// PATCH accept/decline application
app.patch('/api/coach/applications/:id', authMiddleware, async (req, res) => {
    try {
        const { status } = req.body; // 'accepted' | 'declined'
        if (status === 'accepted') {
            const [[{ count }]] = await pool.query(
                "SELECT COUNT(*) as count FROM coach_applications WHERE coach_id = ? AND status = 'accepted'",
                [req.userId]
            );
            if (count >= 5) return res.status(400).json({ message: 'Maximum 5 applications can be accepted.' });
        }
        await pool.query(
            'UPDATE coach_applications SET status = ? WHERE id = ? AND coach_id = ?',
            [status, req.params.id, req.userId]
        );
        // Notify achiever
        const [[app]] = await pool.query('SELECT achiever_id FROM coach_applications WHERE id = ?', [req.params.id]);
        if (app) {
            const achieverSocket = activeSockets[app.achiever_id];
            if (achieverSocket) {
                io.to(achieverSocket).emit('application_updated', { status, coachId: req.userId });
            }
        }
        res.json({ message: status === 'accepted' ? 'Kabul edildi' : 'Reddedildi' });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// ══════════════════════════════════════════════════════
// GET MY ACHIEVERS (Coach POV)
// ══════════════════════════════════════════════════════
app.get('/api/coach/my-achievers', authMiddleware, async (req, res) => {
    try {
        const [achievers] = await pool.query(
            `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.avatar_url, u.points
             FROM users u
             LEFT JOIN coach_applications ca ON ca.achiever_id = u.id AND ca.coach_id = ? AND ca.status = 'accepted'
             LEFT JOIN friends f ON f.user2_id = u.id AND f.user1_id = ?
             WHERE (ca.id IS NOT NULL OR f.id IS NOT NULL) AND u.role = 'achiever'`,
            [req.userId, req.userId]
        );
        res.json({ achievers });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// ══════════════════════════════════════════════════════
// GET MY COACH (Achiever POV)
// ══════════════════════════════════════════════════════
app.get('/api/achiever/my-coach', authMiddleware, async (req, res) => {
    try {
        const [coaches] = await pool.query(
            `SELECT DISTINCT u.id, u.first_name, u.last_name, u.avatar_url, ca.id as application_id
             FROM users u
             LEFT JOIN coach_applications ca ON ca.coach_id = u.id AND ca.achiever_id = ? AND ca.status = 'accepted'
             LEFT JOIN friends f ON f.user2_id = u.id AND f.user1_id = ?
             WHERE (ca.id IS NOT NULL OR f.id IS NOT NULL) AND u.role = 'coach'
             LIMIT 1`,
            [req.userId, req.userId]
        );
        res.json({ coach: coaches[0] || null });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// ══════════════════════════════════════════════════════
// PATCH ITEM COMMENT
// ══════════════════════════════════════════════════════
app.patch('/api/coach/item-comment', authMiddleware, async (req, res) => {
    try {
        const { achieverId, itemType, itemId, comment } = req.body;
        if (!['todo', 'habit', 'goal'].includes(itemType)) return res.status(400).json({ message: 'Invalid item type' });

        // Verify the coach is indeed the achiever's coach
        const [[isCoach]] = await pool.query(
            "SELECT id FROM coach_applications WHERE coach_id = ? AND achiever_id = ? AND status = 'accepted'",
            [req.userId, achieverId]
        );
        if (!isCoach) return res.status(403).json({ message: 'Not authorized for this achiever' });

        let table = '';
        if (itemType === 'todo') table = 'todos';
        else if (itemType === 'habit') table = 'habits';
        else if (itemType === 'goal') table = 'goals';

        await pool.query(
            `UPDATE ${table} SET coach_comment = ? WHERE id = ? AND user_id = ?`,
            [comment, itemId, achieverId]
        );

        res.json({ message: 'Comment updated successfully' });
    } catch (err) { console.error(err); res.status(500).json({ message: 'Error' }); }
});

// ══════════════════════════════════════════════════════
// COACH NOTES ON ACHIEVERS
// ══════════════════════════════════════════════════════
app.get('/api/coach/notes/:achieverId', authMiddleware, async (req, res) => {
    try {
        const { month, year } = req.query;
        const [notes] = await pool.query(
            'SELECT * FROM coach_notes WHERE coach_id = ? AND achiever_id = ? AND month = ? AND year = ?',
            [req.userId, req.params.achieverId, month, year]
        );
        res.json({ note: notes[0] || null });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

app.post('/api/coach/notes', authMiddleware, async (req, res) => {
    try {
        const { achieverId, month, year, note } = req.body;
        await pool.query(
            `INSERT INTO coach_notes (coach_id, achiever_id, month, year, note)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE note = VALUES(note), updated_at = NOW()`,
            [req.userId, achieverId, month, year, note]
        );
        res.json({ message: 'Note saved' });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// ══════════════════════════════════════════════════════
// COACH → ACHIEVER BOARD (add tasks/goals/habits)
// ══════════════════════════════════════════════════════

// Coach adds a daily task TO an achiever
app.post('/api/coach/achiever-task', authMiddleware, async (req, res) => {
    try {
        const { achieverId, name, time, priority = 'medium', todo_date } = req.body;
        if (!achieverId || !name) return res.status(400).json({ message: 'Missing field' });
        const [result] = await pool.query(
            'INSERT INTO todos (user_id, name, time, priority, todo_date, assigned_by) VALUES (?, ?, ?, ?, ?, ?)',
            [achieverId, name, time, priority, todo_date || new Date().toISOString().split('T')[0], req.userId]
        );
        // Notify achiever in real-time
        const achieverSocket = activeSockets[achieverId];
        if (achieverSocket) {
            io.to(achieverSocket).emit('board_updated', { type: 'task', id: result.insertId });
        }
        res.status(201).json({ message: 'Task added', id: result.insertId });
    } catch (err) { console.error(err); res.status(500).json({ message: 'Error' }); }
});

// Coach adds a goal TO an achiever
app.post('/api/coach/achiever-goal', authMiddleware, async (req, res) => {
    try {
        const { achieverId, name, month, year, type = 'monthly' } = req.body;
        if (!achieverId || !name) return res.status(400).json({ message: 'Missing field' });
        const [result] = await pool.query(
            'INSERT INTO goals (user_id, name, month, year, type, assigned_by) VALUES (?, ?, ?, ?, ?, ?)',
            [achieverId, name, month, year, type, req.userId]
        );
        const achieverSocket = activeSockets[achieverId];
        if (achieverSocket) io.to(achieverSocket).emit('board_updated', { type: 'goal', id: result.insertId });
        res.status(201).json({ message: 'Goal added', id: result.insertId });
    } catch (err) { console.error(err); res.status(500).json({ message: 'Error' }); }
});

// Coach adds a habit TO an achiever
app.post('/api/coach/achiever-habit', authMiddleware, async (req, res) => {
    try {
        const { achieverId, name, interval_hours = 24, unit, target } = req.body;
        if (!achieverId || !name) return res.status(400).json({ message: 'Missing field' });
        const [result] = await pool.query(
            'INSERT INTO habits (user_id, name, interval_hours, unit, target, assigned_by) VALUES (?, ?, ?, ?, ?, ?)',
            [achieverId, name, interval_hours, unit, target, req.userId]
        );
        const achieverSocket = activeSockets[achieverId];
        if (achieverSocket) io.to(achieverSocket).emit('board_updated', { type: 'habit', id: result.insertId });
        res.status(201).json({ message: 'Habit added', id: result.insertId });
    } catch (err) { console.error(err); res.status(500).json({ message: 'Error' }); }
});

// GET achiever's full board (for progresses.html coach view)
app.get('/api/coach/achiever/:achieverId/board', authMiddleware, async (req, res) => {
    try {
        const { achieverId } = req.params;
        const today = new Date().toISOString().split('T')[0];
        const [todos] = await pool.query(
            'SELECT * FROM todos WHERE user_id = ? AND (todo_date = ? OR todo_date IS NULL) ORDER BY created_at DESC',
            [achieverId, today]
        );
        const [goals] = await pool.query(
            'SELECT * FROM goals WHERE user_id = ? ORDER BY created_at DESC',
            [achieverId]
        );
        const [habits] = await pool.query(
            'SELECT * FROM habits WHERE user_id = ? ORDER BY created_at DESC',
            [achieverId]
        );
        res.json({ todos, goals, habits });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// ══════════════════════════════════════════════════════
// AI CHAT PROXY (keeps API keys server-side)
// ══════════════════════════════════════════════════════
app.post('/api/ai/chat', authMiddleware, async (req, res) => {
    try {
        const { messages, system } = req.body;
        if (!messages || !Array.isArray(messages)) {
            return res.status(400).json({ message: 'messages array is required' });
        }
        console.log(`AI request from user ${req.userId}`);

        const apiKey = process.env.GEMINI_API_KEY;

        // Grok API Integration (xAI)
        if (apiKey && apiKey.startsWith('xai-')) {
            const grokMessages = [];
            if (system) grokMessages.push({ role: 'system', content: system });
            grokMessages.push(...messages.map(m => ({
                role: m.role,
                content: m.content
            })));

            try {
                const response = await fetch('https://api.x.ai/v1/chat/completions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
                    body: JSON.stringify({ model: 'grok-2-latest', messages: grokMessages })
                });
                const data = await response.json();
                if (data.error) throw new Error(data.error.message || 'Grok API Error');
                
                const text = data.choices[0].message.content || '';
                console.log(`AI (Grok) responded: ${text.length} chars`);
                return res.json({ content: [{ type: 'text', text }] });
            } catch (err) {
                console.error('Grok fallback error:', err.message);
                throw err;
            }
        }

        // Groq API Integration (LPU)
        if (apiKey && apiKey.startsWith('gsk_')) {
            const groqMessages = [];
            if (system) groqMessages.push({ role: 'system', content: system });
            groqMessages.push(...messages.map(m => ({
                role: m.role,
                content: m.content
            })));

            try {
                const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
                    body: JSON.stringify({ model: 'llama-3.3-70b-versatile', messages: groqMessages })
                });
                const data = await response.json();
                if (data.error) throw new Error(data.error.message || 'Groq API Error');
                
                const text = data.choices[0].message.content || '';
                console.log(`AI (Groq) responded: ${text.length} chars`);
                return res.json({ content: [{ type: 'text', text }] });
            } catch (err) {
                console.error('Groq fallback error:', err.message);
                throw err;
            }
        }

        // Default Gemini Integration
        if (ai && apiKey && !apiKey.startsWith('xai-') && !apiKey.startsWith('gsk_')) {
            const contents = messages.map(msg => ({
                role: msg.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: msg.content }]
            }));

            try {
                const response = await ai.models.generateContent({
                    model: 'gemini-2.0-flash',
                    contents,
                    config: { systemInstruction: system || 'You are a helpful assistant.' }
                });
                const text = response.text || '';
                console.log(`AI (flash 2.0) responded: ${text.length} chars`);
                return res.json({ content: [{ type: 'text', text }] });
            } catch (err) {
                console.warn('Flash 2.0 failed, trying Pro fallback...', err.message);
                const response = await ai.models.generateContent({
                    model: 'gemini-1.5-pro',
                    contents,
                    config: { systemInstruction: system || 'You are a helpful assistant.' }
                });
                const text = response.text || '';
                console.log(`AI (pro) responded: ${text.length} chars`);
                return res.json({ content: [{ type: 'text', text }] });
            }
        }

        // Fallback: Anthropic
        const anthropicKey = process.env.ANTHROPIC_API_KEY;
        if (anthropicKey) {
            const response = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-api-key': anthropicKey, 'anthropic-version': '2023-06-01' },
                body: JSON.stringify({ model: 'claude-3-sonnet-20240229', max_tokens: 1000, system, messages })
            });
            const data = await response.json();
            return res.json(data);
        }

        console.warn('No AI API key configured');
        res.json({ content: [{ type: 'text', text: 'AI not configured. Add GEMINI_API_KEY to backend/.env and restart.' }] });
    } catch (err) {
        const msg = err.message || JSON.stringify(err) || 'unknown';
        console.error('AI chat error:', msg);
        if (err.status === 429 || msg.includes('quota') || msg.includes('RESOURCE_EXHAUSTED')) {
            return res.status(429).json({ message: 'API quota reached. Please wait 1 minute.' });
        }
        res.status(500).json({ message: 'AI error: ' + msg.substring(0, 120) });
    }
});

// AI APPLY PLAN (Acknowledge and persist plan if needed)
app.post('/api/ai/apply-plan', authMiddleware, async (req, res) => {
    try {
        const plan = req.body;
        console.log(`User ${req.userId} applied AI plan: ${plan.summary}`);
        // Here you could save the plan to a plans table for history/tracking
        res.status(200).json({ message: 'Plan application logged' });
    } catch (err) {
        console.error('Apply plan error:', err);
        res.status(500).json({ message: 'Error logging plan' });
    }
});

// ══════════════════════════════════════════════════════
// GOAL PROGRESS UPDATE
// ══════════════════════════════════════════════════════
app.patch('/api/goals/:id/progress', authMiddleware, async (req, res) => {
    try {
        const { progress } = req.body;
        await pool.query(
            'UPDATE goals SET progress = ? WHERE id = ? AND user_id = ?',
            [Math.min(100, Math.max(0, progress)), req.params.id, req.userId]
        );
        res.json({ message: 'Progress updated' });
    } catch (err) { res.status(500).json({ message: 'Error' }); }
});

// ==========================================
// COACH ENDPOINTS
// ==========================================

app.get('/api/coach/my-achievers', authMiddleware, async (req, res) => {
    try {
        const [frs] = await pool.query(`
            SELECT u.id, u.first_name, u.last_name, u.role, u.points, u.avatar_url
            FROM friends f
            JOIN users u ON (u.id = CASE WHEN f.user1_id = ? THEN f.user2_id ELSE f.user1_id END)
            WHERE (f.user1_id = ? OR f.user2_id = ?) AND u.role = 'achiever'
        `, [req.userId, req.userId, req.userId]);
        
        res.status(200).json({ achievers: frs });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

app.get('/api/coach/notes/:achieverId', authMiddleware, async (req, res) => {
    try {
        const { achieverId } = req.params;
        const { month, year } = req.query;
        const [notes] = await pool.query('SELECT * FROM coach_notes WHERE coach_id = ? AND achiever_id = ? AND month = ? AND year = ?', [req.userId, achieverId, month, year]);
        res.status(200).json({ note: notes.length > 0 ? notes[0] : null });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/coach/notes', authMiddleware, async (req, res) => {
    try {
        const { achieverId, month, year, note } = req.body;
        await pool.query(`
            INSERT INTO coach_notes (coach_id, achiever_id, month, year, note)
            VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE note = ?
        `, [req.userId, achieverId, month, year, note, note]);
        res.status(200).json({ message: 'Note saved' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Error' });
    }
});

// Start Server
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Connecting to MySQL database... Make sure your database is running.`);
});