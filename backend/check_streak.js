const mysql = require('mysql2/promise');

async function run() {
    const pool = mysql.createPool({
        host: '127.0.0.1',
        user: 'root',
        password: '1234',
        database: 'weachieve_db'
    });

    try {
        await pool.query("UPDATE users SET streak = 2, last_streak_date = '2026-04-28' WHERE id = 1");
        const [rows] = await pool.query("SELECT id, first_name, last_name, streak, last_streak_date FROM users WHERE id = 1");
        console.log("UPDATED USER:");
        console.log(rows);
    } catch (err) {
        console.error("Hata:", err);
    } finally {
        await pool.end();
    }
}

run();
