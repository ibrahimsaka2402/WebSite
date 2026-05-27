    -- Veritabanı oluşturma (Eğer yoksa)
    CREATE DATABASE IF NOT EXISTS weachieve_db;
    USE weachieve_db;git pull origin main

    -- Kullanıcılar tablosunu oluştur
    CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        first_name VARCHAR(50) NOT NULL,
        last_name VARCHAR(50) NOT NULL,
        email VARCHAR(100) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'achiever',
        points INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    -- Arkadaşlık İstekleri
    CREATE TABLE IF NOT EXISTS friend_requests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sender_id INT NOT NULL,
        receiver_id INT NOT NULL,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_request (sender_id, receiver_id)
    );

    -- Arkadaşlar
    CREATE TABLE IF NOT EXISTS friends (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user1_id INT NOT NULL,
        user2_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user1_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (user2_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_friendship (user1_id, user2_id)
    );

    -- Mesajlar
    CREATE TABLE IF NOT EXISTS messages (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sender_id INT NOT NULL,
        receiver_id INT NOT NULL,
        type VARCHAR(20) DEFAULT 'text',
        text TEXT,
        audio_url VARCHAR(500) NULL,
        is_read TINYINT(1) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- Challenges (Meydan Okumalar)
    CREATE TABLE IF NOT EXISTS challenges (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) NOT NULL,
        description TEXT,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        image_data LONGTEXT,
        user_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- Challenge Takipçileri
    CREATE TABLE IF NOT EXISTS challenge_followers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        challenge_id INT NOT NULL,
        user_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (challenge_id) REFERENCES challenges(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_follow (challenge_id, user_id)
    );

    -- Goals (Hedefler)
    CREATE TABLE IF NOT EXISTS goals (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        name VARCHAR(255) NOT NULL,
        month TINYINT NOT NULL,        -- 0-11 (January=0)
        year INT NOT NULL,
        type VARCHAR(20) DEFAULT 'yearly',
        done TINYINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- Todos (Günlük Görevler)
  CREATE TABLE IF NOT EXISTS todos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    name VARCHAR(255) NOT NULL,
    time VARCHAR(20),
    priority VARCHAR(20) DEFAULT 'medium',
    done TINYINT DEFAULT 0,
    notified TINYINT DEFAULT 0,
    last_notified_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

    -- Habits (Alışkanlıklar)
    CREATE TABLE IF NOT EXISTS habits (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        name VARCHAR(255) NOT NULL,
        interval_hours INT DEFAULT 6,
        last_completed_at TIMESTAMP NULL,
        done TINYINT DEFAULT 0,
        notified TINYINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- Habit Logs (Alışkanlık Geçmişi)
    CREATE TABLE IF NOT EXISTS habit_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        habit_id INT NOT NULL,
        user_id INT NOT NULL,
        completed_date DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_log (habit_id, completed_date)
    );

    -- Contact Messages (İletişim Mesajları)
    CREATE TABLE IF NOT EXISTS contact_messages (
        id INT AUTO_INCREMENT PRIMARY KEY,
        first_name VARCHAR(50) NOT NULL,
        last_name VARCHAR(50) NOT NULL,
        email VARCHAR(100) NOT NULL,
        phone VARCHAR(20),
        subject VARCHAR(50) NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    -- Örnek veri girişi (Opsiyonel)
    -- INSERT INTO users (first_name, last_name, email, password, role) VALUES ('Admin', 'User', 'admin@domain.com', 'haslanmis_sifre', 'coach');

    -- =========================
    -- SAMPLE DATA (OPTIONAL)
    -- =========================
    CREATE TABLE IF NOT EXISTS badges (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    icon VARCHAR(50),
    description TEXT,
    points_required INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

    INSERT INTO badges (name, icon, description, points_required)
    VALUES
    ('Beginner', '🌱', 'First step completed', 0),
    ('7-Day Streak', '🔥', 'Maintained a 7-day streak', 50),
    ('Achiever', '🏆', 'Completed multiple goals', 100),
    ('Legend', '👑', 'Top performer', 500);

    -- =========================
    -- EXAMPLE USAGE
    -- =========================

    -- Assign badge to user
    -- INSERT INTO user_badges (user_id, badge_id) VALUES (1, 2);

    -- Get user badges
    -- SELECT b.name, b.icon, ub.earned_at
    -- FROM user_badges ub
    -- JOIN badges b ON ub.badge_id = b.id
    -- WHERE ub.user_id = 1;
    -- =========================
    -- POINTS ACTIVITY LOG
    -- Kullanıcının puan geçmişini saklar
    -- =========================

    CREATE TABLE IF NOT EXISTS points_activity_log (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        points INT NOT NULL,
        reason VARCHAR(255) NOT NULL,
        source_type VARCHAR(50), -- habit, todo, goal, challenge, badge
        source_id INT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS daily_rewards (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        reward_type VARCHAR(50), -- xp, badge, theme, avatar_item
        reward_value VARCHAR(100),
        claimed_date DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_daily_reward (user_id, claimed_date)
    );