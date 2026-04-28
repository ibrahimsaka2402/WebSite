const mysql = require('mysql2/promise');

async function run() {
    const pool = mysql.createPool({
        host: '127.0.0.1',
        user: 'root',
        password: '1234',
        database: 'weachieve_db'
    });

    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS habit_logs (
                id INT AUTO_INCREMENT PRIMARY KEY,
                habit_id INT NOT NULL,
                user_id INT NOT NULL,
                completed_date DATE NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                UNIQUE KEY unique_log (habit_id, completed_date)
            )
        `);
        console.log("habit_logs tablosu oluşturuldu.");
    } catch (err) {
        console.error("Hata:", err);
    } finally {
        await pool.end();
    }
}

run();
