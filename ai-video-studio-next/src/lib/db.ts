import "server-only";
import mysql, { type Pool, type PoolOptions } from "mysql2/promise";

let pool: Pool | null = null;
let ready: Promise<void> | null = null;
function poolOptions(dsn: string): PoolOptions {
  const url = new URL(dsn);
  const options: PoolOptions = {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    connectionLimit: 8,
    maxIdle: 2,
    idleTimeout: 240_000,
    enableKeepAlive: true,
    waitForConnections: true,
    queueLimit: 30,
    charset: "utf8mb4",
  };
  const sslMode = url.searchParams.get("sslmode") || url.searchParams.get("ssl");
  if (sslMode && !["false", "0", "disable"].includes(sslMode.toLowerCase())) options.ssl = { rejectUnauthorized: true };
  const connectTimeout = url.searchParams.get("connectTimeout");
  if (connectTimeout && Number.isFinite(Number(connectTimeout))) options.connectTimeout = Number(connectTimeout);
  return options;
}
export function getPool(): Pool {
  const dsn = process.env.DATABASE_URL;
  if (!dsn) throw new Error("database_unconfigured");
  if (!pool) pool = mysql.createPool(poolOptions(dsn));
  return pool;
}
export async function ensureCoreSchema(): Promise<void> {
  if (!ready) ready = (async () => {
    const db = getPool();
    await db.execute(`CREATE TABLE IF NOT EXISTS users (
      id CHAR(36) PRIMARY KEY, open_id VARCHAR(255) NOT NULL UNIQUE,
      name VARCHAR(180) NOT NULL DEFAULT '', email VARCHAR(255) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await db.execute(`CREATE TABLE IF NOT EXISTS projects (
      id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
      title VARCHAR(255) NOT NULL, genre VARCHAR(80) NOT NULL DEFAULT '',
      description TEXT NULL, data JSON NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_projects_user_updated(user_id, updated_at),
      CONSTRAINT fk_projects_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch((error) => { ready = null; throw error; });
  return ready;
}
