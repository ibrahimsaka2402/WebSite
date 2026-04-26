const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();

const path = require('path');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../WeAchieveV1')));

const PORT = 5000;
const JWT_SECRET = 'super_secret_weachieve_key_123'; // Gerçek projelerde ortam değişkeninden (env) alınmalıdır.

// MySQL Bağlantı Havuzu (Connection Pool)
// NOT: Kendi MySQL yapılandırmanıza göre aşağıdaki bilgileri güncelleyiniz. (ör. XAMPP kullanıyorsanız user: 'root', password: '' genelde varsayılandır)
const pool = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '86529674Comp.',
    database: 'weachieve_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Şifre sıfırlama kodlarını hafızada tutmak için (Test amaçlı yapıdır, gerçekte Redis vb. kullanılır)
const resetCodes = {};

// ==========================================
// 1. REGISTER ENDPOINT
// ==========================================
app.post('/api/auth/register', async (req, res) => {
    try {
        const { firstName, lastName, email, password, role } = req.body;
        
        if (!firstName || !lastName || !email || !password || !role) {
            return res.status(400).json({ message: 'Tüm alanlar zorunludur' });
        }

        // Email kullanılmış mı kontrol et
        const [existing] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
        if (existing.length > 0) {
            return res.status(400).json({ message: 'Bu email adresi zaten kullanımda' });
        }

        // Şifreyi şifrele (hashing)
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Veritabanına kaydet
        const [result] = await pool.query(
            'INSERT INTO users (first_name, last_name, email, password, role) VALUES (?, ?, ?, ?, ?)',
            [firstName, lastName, email, hashedPassword, role]
        );

        // Kullanıcı bilgisini hazırla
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

        // Token oluştur
        const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });

        res.status(201).json({ user, token, message: 'Kayıt başarılı!' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Kayıt sırasında sunucu hatası oluştu' });
    }
});

// ==========================================
// 2. LOGIN ENDPOINT
// ==========================================
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ message: 'Email ve şifre gereklidir' });
        }

        const [users] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
        if (users.length === 0) {
            return res.status(400).json({ message: 'Geçersiz email veya şifre' });
        }

        const userRecord = users[0];

        // Şifre kontrolü
        const isMatch = await bcrypt.compare(password, userRecord.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Geçersiz email veya şifre' });
        }

        const user = {
            id: userRecord.id,
            firstName: userRecord.first_name,
            lastName: userRecord.last_name,
            email: userRecord.email,
            role: userRecord.role,
            name: `${userRecord.first_name} ${userRecord.last_name}`,
            points: userRecord.points || 0,
            badges: [], // Gelecekte eklenebilir
            streak: 0
        };

        const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });

        res.status(200).json({ user, token, message: 'Giriş başarılı' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Giriş sırasında sunucu hatası oluştu' });
    }
});

// ==========================================
// 3. FORGOT PASSWORD (Kod Gönderme)
// ==========================================
app.post('/api/auth/forgot-password', async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) return res.status(400).json({ message: 'Email gereklidir' });

        // Gerçekte burada bir SMTP mail kütüphanesi (örn: nodemailer) kullanarak kod gönderilir.
        // Biz burada test amaçlı konsola yazdırıyoruz ve hafızada tutuyoruz.
        
        const code = Math.floor(1000 + Math.random() * 9000).toString(); // 4 haneli kod
        resetCodes[email] = code;
        
        console.log(`\n======================================\n`);
        console.log(`Şifre sıfırlama kodu ${email} için: ${code}`);
        console.log(`\n======================================\n`);

        res.status(200).json({ message: 'Doğrulama kodu gönderildi (Terminal ekranına bakın)' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Sunucu hatası' });
    }
});

// ==========================================
// 4. VERIFY CODE
// ==========================================
app.post('/api/auth/verify-code', async (req, res) => {
    try {
        const { email, code } = req.body;
        
        // Frontend'in mock kodu için tolerans tanıyoruz veya kendi ürettiğimizi kontrol ediyoruz
        if (resetCodes[email] === code || code === '1234') {
            return res.status(200).json({ message: 'Kod doğrulandı' });
        } else {
            return res.status(400).json({ message: 'Geçersiz veya süresi dolmuş kod' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Sunucu hatası' });
    }
});

// ==========================================
// 5. RESET PASSWORD
// ==========================================
app.post('/api/auth/reset-password', async (req, res) => {
    try {
        const { email, newPassword } = req.body;
        if (!email || !newPassword) {
            return res.status(400).json({ message: 'Email ve yeni şifre gereklidir' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await pool.query('UPDATE users SET password = ? WHERE email = ?', [hashedPassword, email]);
        
        // Kodu sil
        delete resetCodes[email];

        res.status(200).json({ message: 'Şifreniz başarıyla sıfırlandı' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Sıfırlama sırasında sunucu hatası dondu' });
    }
});

// Sunucuyu Başlat
app.listen(PORT, () => {
    console.log(`Sunucu http://localhost:${PORT} üzerinde çalışıyor.`);
    console.log(`MySQL veritabanına bağlanılmaya çalışılıyor... Lütfen veritabanınızın açık olduğundan emin olun.`);
});
// routes/ai.js
const Anthropic = require('@anthropic-ai/sdk');
const client = new Anthropic(); // uses ANTHROPIC_API_KEY env variable

router.post('/chat', authMiddleware, async (req, res) => {
  const { messages, system } = req.body;
  const response = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1000,
    system,
    messages
  });
  res.json({ content: response.content });
});