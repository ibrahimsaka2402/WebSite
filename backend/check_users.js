const mysql = require('mysql2/promise');

async function run() {
    const pool = mysql.createPool({
        host: '127.0.0.1',
        user: 'root',
        password: '1234',
        database: 'weachieve_db'
    });

    try {
        const [rows] = await pool.query("SELECT id, first_name, last_name, email, streak, last_streak_date, points FROM users");
        console.log("USERS IN DB:");
        console.log(rows);
    } catch (err) {
        console.error("Hata:", err);
    } finally {
        await pool.end();
    }
}

run();
