-- Veritabanı oluşturma (Eğer yoksa)
CREATE DATABASE IF NOT EXISTS weachieve_db;
USE weachieve_db;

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

-- Örnek veri girişi (Opsiyonel)
-- INSERT INTO users (first_name, last_name, email, password, role) VALUES ('Admin', 'User', 'admin@domain.com', 'haslanmis_sifre', 'coach');
