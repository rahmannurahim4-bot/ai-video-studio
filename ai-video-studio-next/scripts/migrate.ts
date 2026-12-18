import { readFile } from "node:fs/promises";
import mysql from "mysql2/promise";

const dsn = process.env.DATABASE_URL;
if (!dsn) throw new Error("DATABASE_URL belum diatur; migrasi dihentikan.");
const url = new URL(dsn);
const pool = mysql.createPool({
  host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.replace(/^\//, "")),
  connectionLimit: 1, maxIdle: 1, idleTimeout: 60_000, waitForConnections: true, charset: "utf8mb4",
  ssl: (() => { const mode=url.searchParams.get("sslmode")||url.searchParams.get("ssl"); return mode&&!['false','0','disable'].includes(mode.toLowerCase())?{rejectUnauthorized:true}:undefined; })(),
});
try {
  const sql = await readFile(new URL("../database/schema.sql", import.meta.url), "utf8");
  const statements = sql.split(";").map((s)=>s.trim()).filter(Boolean);
  for (const statement of statements) await pool.query(statement);
  console.log(`Database migration complete (${statements.length} idempotent statements).`);
} finally { await pool.end(); }
