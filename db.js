require('dotenv').config();
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host:               'localhost',
  port:               3306,
  user:               'root',
  password:           process.env.DB_PASSWORD || 'Admin123!',
  database:           'rice_market',
  waitForConnections: true,
  connectionLimit:    10,
});

module.exports = pool;