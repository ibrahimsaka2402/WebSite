const fs = require('fs');
const mysql = require('mysql2/promise');
const path = require('path');

async function run() {
    const pool = mysql.createPool({
        host: 'localhost',
        user: 'root',
        password: '',
        multipleStatements: true
    });

    try {
        const sql = fs.readFileSync(path.join(__dirname, 'db.sql'), 'utf-8');
        console.log('Executing db.sql...');
        const [result] = await pool.query(sql);
        console.log('db.sql executed successfully.');
    } catch (e) {
        console.error('Error executing db.sql:', e);
    } finally {
        await pool.end();
    }
}

run();
