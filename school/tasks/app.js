"use strict";
const $ = id => document.getElementById(id);
const key = "class-tasks-completed-v1";
const serverKey = "class-tasks-server-url-v1";
let serverUrl = "";
try {
  serverUrl = localStorage.getItem(serverKey) || "";
} catch {}

function normalizeServerUrl(value) {
  const url = new URL(value.trim());
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) throw Error("HTTPSのURLを入力（ローカル開発のみHTTP可）");
  if (url.username || url.password || url.search || url.hash) throw Error("認証情報・クエリ・フラグメントを含むURLは不可");
  const pathname = url.pathname.replace(/\/+$/, "");
  if (pathname && pathname !== "/") throw Error("サーバーのルートURLを入力（パスは含めない）");
  return url.origin;
}

function openServerSettings() {
  $("serverUrl").value = serverUrl;
  $("serverError").textContent = "";
  $("serverCancel").hidden = !serverUrl;
  $("serverDialog").showModal();
}
$("settings").addEventListener("click", openServerSettings);
$("serverCancel").addEventListener("click", () => $("serverDialog").close());
$("serverForm").addEventListener("submit", async e => {
  e.preventDefault();
  $("serverSave").disabled = true;
  $("serverError").textContent = "接続確認中…";
  try {
    const candidate = normalizeServerUrl($("serverUrl").value);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let response;
    try {
      response = await fetch(candidate + "/api/tasks", {
        cache: "no-store",
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw Error("課題一覧の形式が不正");
    serverUrl = candidate;
    localStorage.setItem(serverKey, serverUrl);
    $("serverDialog").close();
    tasks = data;
    status("");
    render();
  } catch (error) {
    $("serverError").textContent = `接続失敗: ${error.message}`;
  } finally {
    $("serverSave").disabled = false;
  }
});
let tasks = [],
  editingId = null;
let completed;
try {
  const value = JSON.parse(localStorage.getItem(key) || "{}");
  completed = value && typeof value === "object" && !Array.isArray(value) ? value : {};
} catch {
  completed = {};
}

function status(message) {
  $("status").textContent = message;
}

function saveCompleted() {
  try {
    localStorage.setItem(key, JSON.stringify(completed));
  } catch {
    status("完了状態を保存できない。ブラウザの保存設定を確認。");
  }
}
async function api(path, options = {}) {
  if (!serverUrl) throw Error("サーバーURL未設定");
  const response = await fetch(serverUrl + path, {
    cache: "no-store",
    ...options
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw Error("サーバー応答を読み取れない");
  }
  if (!response.ok) throw Error(data?.error || `HTTP ${response.status}`);
  return data;
}

function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatDue(due) {
  return due ? due.slice(0, 10) : "未設定";
}

function render() {
  const requiredRoot = $("requiredTasks");
  const optionalRoot = $("optionalTasks");
  requiredRoot.replaceChildren();
  optionalRoot.replaceChildren();
  const visible = tasks.filter(t => !$("hideDone").checked || !completed[t.id]);
  if (!visible.length) {
    requiredRoot.append(element("p", "", "表示する課題なし"));
    optionalRoot.append(element("p", "", "表示する課題なし"));
    return;
  }
  for (const t of visible) {
    const card = element("article", "card" + (completed[t.id] ? " done" : ""));
    const row = element("div", "row");
    const label = element("label");
    const check = element("input");
    check.type = "checkbox";
    check.checked = !!completed[t.id];
    check.setAttribute("aria-label", `${t.title} 完了`);
    check.addEventListener("change", () => {
      if (check.checked) completed[t.id] = true;
      else delete completed[t.id];
      saveCompleted();
      render();
    });
    label.append(check, document.createTextNode(" 完了"));
    row.append(label, element("h3", "", t.title));
    card.append(row);
    const badges = element("div", "badges");
    badges.append(element("span", "badge", t.subject || "教科未指定"));
    badges.append(element("span", "badge" + (t.is_optional ? " optional" : ""), t.is_optional ? "任意" : "必須"));
    const due = String(t.due_at || "");
    const overdue = due && due.slice(0, 10) < new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    badges.append(element("span", "badge" + (overdue && !completed[t.id] ? " overdue" : ""), `締切: ${formatDue(due)}`));
    card.append(badges);
    if (t.description) card.append(element("p", "desc", t.description));
    const buttons = element("div", "buttons");
    const edit = element("button", "", "編集");
    edit.type = "button";
    edit.addEventListener("click", () => openEditor(t));
    const del = element("button", "", "削除");
    del.type = "button";
    del.addEventListener("click", async () => {
      if (!confirm(`「${t.title}」を削除する？`)) return;
      del.disabled = true;
      try {
        await api(`/api/tasks/${encodeURIComponent(t.id)}`, {
          method: "DELETE"
        });
        await load();
      } catch (e) {
        status(`削除失敗: ${e.message}`);
        del.disabled = false;
      }
    });
    buttons.append(edit, del);
    card.append(buttons);
    (t.is_optional ? optionalRoot : requiredRoot).append(card);
  }
  if (!requiredRoot.children.length) {
    requiredRoot.append(element("p", "", "表示する課題なし"));
  }
  if (!optionalRoot.children.length) {
    optionalRoot.append(element("p", "", "表示する課題なし"));
  }
}
async function load() {
  if (!serverUrl) {
    openServerSettings();
    return;
  }
  $("refresh").disabled = true;
  status("読み込み中…");
  try {
    const result = await api("/api/tasks");
    if (!Array.isArray(result)) throw Error("課題一覧の形式が不正");
    tasks = result;
    status("");
    render();
  } catch (e) {
    status(`取得失敗: ${e.message}`);
  } finally {
    $("refresh").disabled = false;
  }
}

function openEditor(task = null) {
  editingId = task?.id || null;
  const f = $("taskForm");
  f.reset();
  $("formTitle").textContent = task ? "課題編集" : "課題追加";
  if (task) {
    f.elements.title.value = task.title;
    f.elements.subject.value = task.subject || "";
    f.elements.description.value = task.description || "";
    f.elements.due_at.value = task.due_at?.slice(0, 10) || "";
    f.elements.is_optional.checked = !!task.is_optional;
  }
  $("editor").showModal();
}
$("taskForm").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.currentTarget;
  const data = {
    title: f.elements.title.value.trim(),
    subject: f.elements.subject.value.trim() || null,
    description: f.elements.description.value.trim() || null,
    due_at: f.elements.due_at.value || null,
    is_optional: f.elements.is_optional.checked ? 1 : 0
  };
  if (!data.title) return;
  $("save").disabled = true;
  try {
    await api(editingId ? `/api/tasks/${encodeURIComponent(editingId)}` : "/api/tasks", {
      method: editingId ? "PATCH" : "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(data)
    });
    $("editor").close();
    await load();
  } catch (err) {
    alert(`保存失敗: ${err.message}`);
  } finally {
    $("save").disabled = false;
  }
});
$("cancel").addEventListener("click", () => $("editor").close());
$("add").addEventListener("click", () => openEditor());
$("refresh").addEventListener("click", load);
$("hideDone").addEventListener("change", render);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("editor").open) load();
});
if (serverUrl) load();
else openServerSettings();
const NOTIFICATION_INTERVAL = 5 * 60 * 1000;

function getOverdueRequiredTasks() {
  const now = new Date();
  const today = new Date(
    now.getTime() - now.getTimezoneOffset() * 60000
  ).toISOString().slice(0, 10);

  return tasks.filter(t =>
    !t.is_optional &&
    !completed[t.id] &&
    t.due_at &&
    t.due_at.slice(0, 10) < today
  );
}

async function notifyOverdueTasks() {
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  if (!serverUrl) return;

  try {
    // 通知前に最新の課題一覧を取得
    const result = await api("/api/tasks");
    if (!Array.isArray(result)) return;

    tasks = result;
    render();

    const overdue = getOverdueRequiredTasks();
    if (!overdue.length) return;

    const notification = new Notification("期限切れの必須課題", {
      body: `${overdue.length}件の必須課題が期限切れ\n` +
        overdue.slice(0, 3).map(t => `・${t.title}`).join("\n"),
      tag: "overdue-required-tasks"
    });

    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch (error) {
    console.error("通知確認失敗:", error);
  }
}
setInterval(notifyOverdueTasks, NOTIFICATION_INTERVAL);

const notificationKey = "class-tasks-notifications-enabled";
let notificationsEnabled =
  localStorage.getItem(notificationKey) !== "false";

function updateNotificationUI() {
  const button = $("toggleNotifications");

  button.textContent = notificationsEnabled
    ? "通知：ON"
    : "通知：OFF";
}

$("toggleNotifications").addEventListener("click", async () => {
  if (notificationsEnabled) {
    if (!confirm("通知を無効にする？")) return;

    notificationsEnabled = false;
    localStorage.setItem(notificationKey, "false");
  } else {
    if (!("Notification" in window)) {
      status("通知非対応のブラウザー");
      return;
    }

    const permission = await Notification.requestPermission();

    if (permission !== "granted") {
      status("ブラウザー設定から通知を許可してください");
      return;
    }

    notificationsEnabled = true;
    localStorage.setItem(notificationKey, "true");
  }

  updateNotificationUI();
});

updateNotificationUI();

function checkNotificationPermission() {
  if (!("Notification" in window)) return;

  const dialog = $("notificationDialog");

  if (Notification.permission === "default") {
    if (!dialog.open) dialog.showModal();
  } else if (dialog.open) {
    dialog.close();
  }
}

$("requestNotification").addEventListener("click", async () => {
  const permission = await Notification.requestPermission();

  if (permission === "default") {
    status("ブラウザーで通知の許可・拒否を選択してください");
  }

  checkNotificationPermission();
});

checkNotificationPermission();
