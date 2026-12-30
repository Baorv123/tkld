// Deploy lên Vercel tại: api/hub.js (hoặc đổi URL trong Lua & HTML)
// Lưu ý: Trên Vercel serverless, Map() chỉ sống tạm theo instance.
// Để chạy ổn định đa thiết bị, hãy nối thêm Upstash Redis / Vercel KV / Supabase.

const store = globalThis.__GB_HUB_STORE__ || (globalThis.__GB_HUB_STORE__ = {
  accounts: new Map(),   // key -> Map(account -> payload)
  commands: new Map(),   // key -> { command, updatedAt }
  results: new Map(),    // key -> array
});

function getKeyStore(map, key) {
  if (!map.has(key)) map.set(key, new Map());
  return map.get(key);
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Accept");
  if (req.method === "OPTIONS") return res.status(200).end();

  const action = String(req.query?.action || "").trim();
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const key = String(body.key || req.query?.key || "").trim();

  if (!key) {
    return res.status(400).json({ ok: false, valid: false, error: "Missing API key" });
  }

  // 1. Xác minh key
  if (action === "verify") {
    return res.status(200).json({
      ok: true,
      valid: true,
      owner_id: key.slice(0, 8),
      expiresAt: null,
    });
  }

  // 2. Game gửi heartbeat (Online / Joining)
  if (action === "heartbeat" && req.method === "POST") {
    const account = String(body.account || "Unknown").trim();
    const accMap = getKeyStore(store.accounts, key);
    accMap.set(account, {
      account,
      user_id: body.user_id || 0,
      job_id: String(body.job_id || ""),
      place_id: Number(body.place_id || 2753915549),
      status: String(body.status || "online"),
      timestamp: Number(body.timestamp || Math.floor(Date.now() / 1000)),
    });
    return res.status(200).json({ ok: true });
  }

  // 3. Web lấy danh sách acc + kết quả join
  if (action === "status" && req.method === "GET") {
    const accMap = getKeyStore(store.accounts, key);
    const accounts = Array.from(accMap.values());
    const results = store.results.get(key) || [];
    return res.status(200).json({ ok: true, accounts, results });
  }

  // 4. Web gửi lệnh Join server cho game
  if (action === "send_command" && req.method === "POST") {
    const job_id = String(body.job_id || "").trim();
    if (!job_id) return res.status(400).json({ ok: false, error: "Missing job_id" });
    const cmd = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      job_id,
      place_id: Number(body.place_id || 2753915549),
      name: String(body.name || job_id),
      timestamp: Number(body.timestamp || Math.floor(Date.now() / 1000)),
    };
    store.commands.set(key, cmd);
    return res.status(200).json({ ok: true, command: cmd });
  }

  // 5. Game poll lệnh Join (xóa sau khi đọc để tránh join lặp)
  if (action === "get_command" && req.method === "GET") {
    const cmd = store.commands.get(key) || null;
    if (cmd) store.commands.delete(key);
    return res.status(200).json({ ok: true, command: cmd });
  }

  // 6. Game báo kết quả Join (full / failed / joining)
  if (action === "join_result" && req.method === "POST") {
    const list = store.results.get(key) || [];
    list.unshift({
      account: String(body.account || "Unknown"),
      job_id: String(body.job_id || ""),
      status: String(body.status || "unknown"),
      message: String(body.message || ""),
      timestamp: Number(body.timestamp || Math.floor(Date.now() / 1000)),
    });
    store.results.set(key, list.slice(0, 30));
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ ok: false, error: "Unknown action" });
}
