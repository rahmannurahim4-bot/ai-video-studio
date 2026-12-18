import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { z } from "zod";
import { readSession } from "@/lib/auth";
import { ensureCoreSchema, getPool } from "@/lib/db";
export const dynamic = "force-dynamic";
const ProjectInput = z.object({ id: z.string().uuid(), title: z.string().trim().min(1).max(255), genre: z.string().max(80).default(""), synopsis: z.string().max(12_000).default(""), data: z.record(z.string(), z.unknown()) });
interface UserRow extends RowDataPacket { id: string }
interface ProjectRow extends RowDataPacket { id: string; title: string; genre: string; description: string | null; data: unknown; updated_at: Date }
async function authorized(request: NextRequest) {
  const user = await readSession(request);
  if (!user) return { error: NextResponse.json({ error: "Sesi tidak valid. Masuk kembali untuk menyimpan proyek ke akun." }, { status: 401 }) };
  if (!process.env.DATABASE_URL) return { error: NextResponse.json({ error: "Database server belum dikonfigurasi." }, { status: 503 }) };
  await ensureCoreSchema();
  const pool = getPool();
  const [rows] = await pool.execute<UserRow[]>("SELECT id FROM users WHERE open_id=? LIMIT 1", [user.openId]);
  let userId = rows[0]?.id;
  if (!userId) {
    userId = crypto.randomUUID();
    await pool.execute("INSERT INTO users (id, open_id, name, email) VALUES (?,?,?,?)", [userId, user.openId, user.name, user.email]);
  }
  return { user, userId, pool };
}
export async function GET(request: NextRequest) {
  try {
    const access = await authorized(request); if ("error" in access) return access.error;
    const [rows] = await access.pool.execute<ProjectRow[]>("SELECT id,title,genre,description,data,updated_at FROM projects WHERE user_id=? ORDER BY updated_at DESC", [access.userId]);
    return NextResponse.json({ projects: rows.map((r) => ({ ...r, data: typeof r.data === "string" ? JSON.parse(r.data) : r.data })) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Proyek tidak dapat dimuat. Periksa koneksi database." }, { status: 500 }); }
}
export async function POST(request: NextRequest) {
  if (request.headers.get("x-studio-request") !== "1") return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  try {
    const access = await authorized(request); if ("error" in access) return access.error;
    let body: unknown; try { body = await request.json(); } catch { return NextResponse.json({ error: "JSON proyek tidak valid." }, { status: 400 }); }
    const parsed = ProjectInput.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Data proyek tidak valid.", details: parsed.error.flatten() }, { status: 400 });
    const project = parsed.data;
    const [rows] = await access.pool.execute<UserRow[]>("SELECT id FROM projects WHERE id=? AND user_id=? LIMIT 1", [project.id, access.userId]);
    if (rows.length) {
      await access.pool.execute("UPDATE projects SET title=?,genre=?,description=?,data=? WHERE id=? AND user_id=?", [project.title, project.genre, project.synopsis, JSON.stringify(project.data), project.id, access.userId]);
    } else {
      const [collision] = await access.pool.execute<UserRow[]>("SELECT id FROM projects WHERE id=? LIMIT 1", [project.id]);
      if (collision.length) return NextResponse.json({ error: "ID proyek tidak dapat digunakan." }, { status: 409 });
      await access.pool.execute("INSERT INTO projects(id,user_id,title,genre,description,data) VALUES(?,?,?,?,?,?)", [project.id, access.userId, project.title, project.genre, project.synopsis, JSON.stringify(project.data)]);
    }
    return NextResponse.json({ ok: true, id: project.id });
  } catch { return NextResponse.json({ error: "Proyek gagal disimpan. Silakan coba lagi." }, { status: 500 }); }
}
export async function DELETE(request: NextRequest) {
  if (request.headers.get("x-studio-request") !== "1") return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  try {
    const access = await authorized(request); if ("error" in access) return access.error;
    const id = request.nextUrl.searchParams.get("id");
    if (!id || !z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "ID proyek tidak valid." }, { status: 400 });
    const [result] = await access.pool.execute<ResultSetHeader>("DELETE FROM projects WHERE id=? AND user_id=?", [id, access.userId]);
    if (!result.affectedRows) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: "Proyek gagal dihapus." }, { status: 500 }); }
}
