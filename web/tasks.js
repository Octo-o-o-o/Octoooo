/** Device-only task flow. A request ID survives lost receipts; reconnect never submits a new request. */
export function taskPanel(client, root) {
  let epoch = 0;
  let session = "";
  const pendingKey = "octoooo.pendingAgentRequest";
  let pending = null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
    if (saved?.binding === localStorage.getItem("octoooo.deviceToken")) pending = saved.input;
    else sessionStorage.removeItem(pendingKey);
  } catch { sessionStorage.removeItem(pendingKey); }
  function savePending() {
    if (pending) sessionStorage.setItem(pendingKey, JSON.stringify({ binding: localStorage.getItem("octoooo.deviceToken"), input: pending }));
    else sessionStorage.removeItem(pendingKey);
  }
  const heading = document.createElement("h3"); heading.textContent = "原会话续问";
  const note = document.createElement("p"); note.textContent = "只显示此设备提交的正文与回执；其他设备的正文不会共享。";
  const select = document.createElement("select"); select.id = "task-session"; select.setAttribute("aria-label", "选择原会话");
  const input = document.createElement("textarea"); input.id = "task-question"; input.placeholder = "向已授权的原会话继续提问";
  const submit = document.createElement("button"); submit.id = "task-submit"; submit.textContent = "提交续问";
  const retry = document.createElement("button"); retry.id = "task-retry"; retry.textContent = "使用原请求重试"; retry.hidden = true;
  const refresh = document.createElement("button"); refresh.id = "task-refresh"; refresh.textContent = "刷新回执";
  const status = document.createElement("p"); status.id = "task-status"; status.setAttribute("role", "status");
  const messages = document.createElement("pre"); messages.id = "task-messages";
  root.classList.add("task-panel"); submit.className = "btn primary"; retry.className = "btn"; refresh.className = "btn"; select.className = "pair-target";
  root.append(heading, note, select, input, submit, retry, refresh, status, messages);
  function controls() {
    input.disabled = Boolean(pending); select.disabled = Boolean(pending); submit.disabled = !session || Boolean(pending);
    if (!pending) retry.hidden = true;
  }
  function clear() {
    epoch++; session = ""; pending = null; savePending(); select.replaceChildren(); input.value = "";
    messages.textContent = ""; delete messages.dataset.states;
    status.textContent = "授权变化，请重新连接"; controls();
  }
  function showError(error) {
    if (error?.status === 401 || error?.status === 403) clear();
    status.textContent = error instanceof Error ? error.message : "请求失败";
  }
  async function queue(generation) {
    if (!session) { messages.textContent = "暂无已授权会话"; return; }
    let result;
    try { result = await client.queue(session); }
    catch (error) { if (epoch === generation) throw error; return; }
    if (epoch !== generation) return;
    const labels = { queued: "已排队", dispatching: "正在发送", delivered: "原生已接收", completed: "原生轮次已结束", delivery_unknown: "送达结果未知，不会自动重发", cancelled: "已撤回", expired: "已过期", failed: "未完成" };
    messages.dataset.states = result.messages.map((m) => m.state).join(",");
    messages.textContent = result.messages.map((m) => `${labels[m.state] || "等待确认"} · ${m.text}\n${m.result || (m.state === "delivery_unknown" ? "请保留请求并回到原工具核对。" : "等待回执")}`).join("\n\n");
  }
  async function load() {
    const generation = ++epoch;
    try {
      await client.sync();
      const catalog = await client.catalog();
      if (epoch !== generation) return;
      select.replaceChildren();
      for (const row of catalog.sessions) {
        const option = document.createElement("option"); option.value = row.id; option.textContent = row.title; select.append(option);
      }
      if (pending) { session = pending.session_id; input.value = pending.text; }
      if (!catalog.sessions.some((row) => row.id === session)) session = catalog.sessions[0]?.id || "";
      select.value = session; controls();
      await queue(generation);
      if (pending) await receipt(generation);
    } catch (error) { if (epoch === generation) showError(error); }
  }
  async function receipt(generation = epoch) {
    if (!pending) { await queue(generation); return; }
    try {
      const row = await client.receipt(pending.request_id);
      if (generation !== epoch) return;
      status.textContent = `${row.state} · ${row.reason || "回执已读取"}`;
      pending = null; savePending(); input.value = ""; controls();
      await queue(generation);
    } catch (error) { if (generation === epoch) { showError(error); retry.hidden = error.status !== 404; } }
  }
  select.addEventListener("change", () => { session = select.value; void queue(++epoch).catch(showError); });
  async function sendPending() {
    if (!pending) return;
    const generation = epoch;
    retry.hidden = true; controls();
    try {
      await client.submit(pending);
      if (generation !== epoch) return;
      status.textContent = "请求已保存，请刷新查看最新回执。"; pending = null; savePending(); input.value = ""; controls();
      await queue(generation);
    } catch (error) { if (generation === epoch) { showError(error); status.textContent += "；请先查询回执，不要重复提交。"; } }
  }
  submit.addEventListener("click", () => {
    if (!session || !input.value.trim() || pending) return;
    pending = { request_id: crypto.randomUUID(), session_id: session, text: input.value };
    savePending(); void sendPending();
  });
  retry.addEventListener("click", () => { void sendPending(); });
  refresh.addEventListener("click", () => { void receipt().catch(showError); });
  return { load, clear };
}
