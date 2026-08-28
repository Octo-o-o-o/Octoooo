const storageKeys = {
  deviceId: "octoooo.deviceId",
  token: "octoooo.deviceToken",
};

const elements = {
  activities: document.querySelector("#activities"),
  connection: document.querySelector("#connection"),
  count: document.querySelector("#count"),
  empty: document.querySelector("#empty"),
  pairing: document.querySelector("#pairing"),
  pairingCode: document.querySelector("#pairing-code"),
};

const state = {
  activities: new Map(),
  reconnectAttempt: 0,
  socket: null,
};

function deviceId() {
  const existing = localStorage.getItem(storageKeys.deviceId);
  if (existing) return existing;
  const created = `web-${crypto.randomUUID().slice(0, 12)}`;
  localStorage.setItem(storageKeys.deviceId, created);
  return created;
}

function setConnection(label, online) {
  elements.connection.textContent = label;
  elements.connection.classList.toggle("offline", !online);
}

function send(message) {
  if (state.socket?.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify(message));
  }
}

function render() {
  const visible = [...state.activities.values()].filter(
    (activity) => activity.status !== "read" && activity.status !== "dismissed",
  );
  visible.sort((left, right) => right.created_at.localeCompare(left.created_at));
  elements.activities.replaceChildren(...visible.map(activityCard));
  elements.count.textContent = String(visible.length);
  elements.empty.hidden = visible.length > 0;
}

function activityCard(activity) {
  const article = document.createElement("article");
  article.className = "activity";
  article.dataset.activityId = activity.id;

  const title = document.createElement("h3");
  title.textContent = activity.title;
  const body = document.createElement("p");
  body.className = "activity-body";
  body.textContent = activity.body;
  const meta = document.createElement("p");
  meta.className = "activity-meta";
  meta.textContent = `${new Date(activity.created_at).toLocaleString()} · ${activity.correlation_id}`;

  const footer = document.createElement("div");
  footer.className = "activity-footer";
  const readButton = document.createElement("button");
  readButton.className = "secondary";
  readButton.type = "button";
  readButton.textContent = "标为已读";
  readButton.addEventListener("click", () => {
    send({ type: "activity.read", activity_id: activity.id });
  });

  const reply = document.createElement("form");
  reply.className = "reply";
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 4000;
  input.placeholder = "回发到无工具测试端";
  input.setAttribute("aria-label", "测试回发文本");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.textContent = "回发";
  reply.append(input, submit);
  reply.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!input.value) return;
    send({ type: "reply.submit", activity_id: activity.id, text: input.value });
    input.value = "";
  });
  footer.append(readButton, reply);
  article.append(title, body, meta, footer);
  return article;
}

function handle(message) {
  if (message.type === "hello") {
    const token = localStorage.getItem(storageKeys.token);
    if (token) {
      send({ type: "auth", device_id: deviceId(), token });
    } else {
      send({
        type: "pair.request",
        device_id: deviceId(),
        label: navigator.userAgent.slice(0, 80),
      });
    }
    return;
  }
  if (message.type === "pairing.required") {
    elements.pairing.hidden = false;
    elements.pairingCode.textContent = message.code;
    setConnection("等待 owner 批准", false);
    return;
  }
  if (message.type === "pairing.approved") {
    localStorage.setItem(storageKeys.token, message.token);
    elements.pairing.hidden = true;
    send({ type: "auth", device_id: deviceId(), token: message.token });
    return;
  }
  if (message.type === "auth.ok") {
    state.reconnectAttempt = 0;
    elements.pairing.hidden = true;
    setConnection("已连接", true);
    return;
  }
  if (message.type === "sync") {
    state.activities = new Map(
      message.activities.map((activity) => [activity.id, activity]),
    );
    render();
    return;
  }
  if (message.type === "activity.created" || message.type === "activity.updated") {
    state.activities.set(message.activity.id, message.activity);
    render();
    return;
  }
  if (message.type === "error") {
    setConnection(message.error, false);
    if (message.error === "设备认证失败") {
      localStorage.removeItem(storageKeys.token);
    }
  }
}

function connect() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${location.host}/ws`);
  state.socket = socket;
  setConnection("连接中", false);
  socket.addEventListener("message", (event) => {
    handle(JSON.parse(event.data));
  });
  socket.addEventListener("close", () => {
    setConnection("已断开，正在重连", false);
    const delay = Math.min(1000 * 2 ** state.reconnectAttempt, 10_000);
    state.reconnectAttempt += 1;
    setTimeout(connect, delay);
  });
  socket.addEventListener("error", () => socket.close());
}

connect();
