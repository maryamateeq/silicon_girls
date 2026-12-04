const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'bol_ke_likho',
  decimalNumbers: true,
  dateStrings: true,
  decimalNumbers: true,
  dateStrings: true,
  allowPublicKeyRetrieval: true,   // add this line
});

const query = async (sql, params = [], conn = pool) => (await conn.execute(sql, params))[0];

// Run several statements that must succeed together
async function inTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { query, inTransaction };
