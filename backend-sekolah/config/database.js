// config/database.js
require('dotenv').config(); // Tambahkan ini di baris pertama
const { Sequelize } = require('sequelize');

const dbName = process.env.DB_NAME || 'siakad_sekolah_orm';
const dbUser = process.env.DB_USER || 'root';
const dbPassword = process.env.DB_PASSWORD || ''; // Sekarang akan mengambil dari .env
const dbHost = process.env.DB_HOST || 'localhost';

const sequelize = new Sequelize(dbName, dbUser, dbPassword, {
    host: dbHost,
    dialect: 'mysql',
    logging: false ,
    pool: {
        max: 5,         // Maksimal 5 koneksi sekaligus
        min: 0,
        acquire: 30000, // Tunggu 30 detik sebelum timeout
        idle: 10000
    }
});

sequelize.authenticate()
    .then(() => console.log(`Koneksi Sequelize ke host ${dbHost} berhasil.`))
    .catch(err => console.error('Tidak dapat terkoneksi ke database:', err));

module.exports = sequelize;