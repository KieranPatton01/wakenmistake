// Wake and Mistake – frontend logic (vanilla ES modules, no build step).

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  initializeAuth,
  browserLocalPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import { marked } from "https://cdn.jsdelivr.net/npm/marked@18.4.1/lib/marked.esm.js";
import DOMPurify from "https://cdn.jsdelivr.net/npm/dompurify@3.5.1/dist/purify.es.mjs";
import hljs from "https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.12.0/build/es/highlight.min.js";
import { firebaseConfig, ALLOWED_EMAIL, WORKER_URL, LOCAL_WORKER_URL } from "./firebase-config.js";

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

const app = initializeApp(firebaseConfig);

// Register the service worker so the app can be installed (PWA).
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((err) => console.warn("Service worker failed", err));
}
// Stay signed in across reloads. Visitors who are not signed in only ever see the login gate.
const auth = initializeAuth(app, { persistence: browserLocalPersistence });

const PERSONAS = {
  sara: { name: "Sara", blurb: "Sara answers with sharp, witty sarcasm and dry humour." },
  preetum: { name: "Preetum", blurb: "Preetum is the clever one: clear, well-structured, expert answers." },
  gayrathe: { name: "Gayrathe", blurb: "Gayrathe tries really hard. Gets there in the end. Eventually." },
};
const DEFAULT_PERSONA = "preetum";

const STORAGE = {
  chats: "wam:chats:v1",
  active: "wam:active:v1",
  persona: "wam:persona:v1",
};

// The deployed Worker is used everywhere. On localhost, add ?worker=local to
// the page URL to use a `wrangler dev` Worker on port 8787 instead.
const isLocalPage = ["localhost", "127.0.0.1"].includes(location.hostname);
const useLocalWorker = isLocalPage && new URLSearchParams(location.search).get("worker") === "local";
const API_URL = useLocalWorker ? LOCAL_WORKER_URL : WORKER_URL;

marked.setOptions({ gfm: true, breaks: true });

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

const $ = (id) => document.getElementById(id);
const el = {
  bootView: $("boot-view"),
  loginView: $("login-view"),
  appView: $("app-view"),
  loginForm: $("login-form"),
  loginEmail: $("login-email"),
  loginPassword: $("login-password"),
  loginError: $("login-error"),
  loginSubmit: $("login-submit"),
  sidebar: $("sidebar"),
  sidebarBackdrop: $("sidebar-backdrop"),
  sidebarOpen: $("sidebar-open"),
  sidebarClose: $("sidebar-close"),
  sidebarNewChat: $("sidebar-new-chat"),
  chatList: $("chat-list"),
  personaSelect: $("persona-select"),
  headerNewChat: $("header-new-chat"),
  signOut: $("sign-out"),
  messages: $("messages"),
  emptyState: $("empty-state"),
  emptyPersona: $("empty-persona"),
  messageList: $("message-list"),
  composer: $("composer"),
  prompt: $("prompt"),
  send: $("send"),
  sendIcon: $("send-icon"),
  stopIcon: $("stop-icon"),
};

// ---------------------------------------------------------------------------
// State + localStorage persistence
// ---------------------------------------------------------------------------

const state = {
  chats: loadJson(STORAGE.chats, []),
  activeId: localStorage.getItem(STORAGE.active),
  persona: localStorage.getItem(STORAGE.persona) || DEFAULT_PERSONA,
  streaming: null, // { controller, chatId, message }
};

if (!PERSONAS[state.persona]) state.persona = DEFAULT_PERSONA;
if (!Array.isArray(state.chats)) state.chats = [];
// Any reply that was mid-stream when the page closed is finished as-is.
for (const chat of state.chats) {
  for (const m of chat.messages || []) {
    if (m.pending) {
      delete m.pending;
      if (!m.content) m.error = "Reply was interrupted.";
    }
  }
}
if (!activeChat()) state.activeId = null;

function loadJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function saveChats() {
  try {
    localStorage.setItem(STORAGE.chats, JSON.stringify(state.chats));
  } catch (err) {
    console.error("Could not save chats (storage full?)", err);
  }
  if (state.activeId) localStorage.setItem(STORAGE.active, state.activeId);
  else localStorage.removeItem(STORAGE.active);
}

function activeChat() {
  return state.chats.find((c) => c.id === state.activeId) || null;
}

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function titleFrom(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 48 ? `${clean.slice(0, 48)}…` : clean || "New chat";
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

function isAllowed(user) {
  return !!user?.email && user.email.toLowerCase() === ALLOWED_EMAIL.toLowerCase();
}

function showView(name) {
  el.bootView.hidden = name !== "boot";
  el.loginView.hidden = name !== "login";
  el.appView.hidden = name !== "app";
}

function showLoginError(message) {
  el.loginError.textContent = message;
  el.loginError.hidden = !message;
}

function friendlyAuthError(err) {
  switch (err?.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return "Incorrect email or password.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error. Check your connection.";
    default:
      return err?.message || "Sign-in failed.";
  }
}

let pendingLoginError = "";

onAuthStateChanged(auth, async (user) => {
  if (user && !isAllowed(user)) {
    pendingLoginError = "Unauthorized account";
    await signOut(auth);
    return;
  }
  if (user) {
    showView("app");
    renderAll();
    el.prompt.focus();
  } else {
    stopStreaming();
    showView("login");
    showLoginError(pendingLoginError);
    pendingLoginError = "";
    el.loginEmail.focus();
  }
});

el.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showLoginError("");
  const email = el.loginEmail.value.trim();
  const password = el.loginPassword.value;
  if (!email || !password) {
    showLoginError("Enter your email and password.");
    return;
  }
  el.loginSubmit.disabled = true;
  el.loginSubmit.textContent = "Signing in…";
  try {
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    if (!isAllowed(user)) {
      pendingLoginError = "Unauthorized account";
      await signOut(auth);
      showLoginError("Unauthorized account");
    } else {
      el.loginPassword.value = "";
    }
  } catch (err) {
    showLoginError(friendlyAuthError(err));
  } finally {
    el.loginSubmit.disabled = false;
    el.loginSubmit.textContent = "Sign in";
  }
});

el.signOut.addEventListener("click", () => signOut(auth));

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderAll() {
  el.personaSelect.value = state.persona;
  renderChatList();
  renderMessages();
  updateComposer();
}

function renderChatList() {
  const chats = [...state.chats].sort((a, b) => b.updatedAt - a.updatedAt);
  el.chatList.replaceChildren();
  if (!chats.length) {
    const empty = document.createElement("p");
    empty.className = "px-2 py-2 text-sm text-neutral-500";
    empty.textContent = "No chats yet.";
    el.chatList.append(empty);
    return;
  }
  for (const chat of chats) {
    const row = document.createElement("div");
    row.className =
      "group flex items-center rounded-lg text-sm " +
      (chat.id === state.activeId ? "bg-neutral-800 text-white" : "text-neutral-300 hover:bg-neutral-800/60");

    const open = document.createElement("button");
    open.type = "button";
    open.className = "min-w-0 flex-1 truncate px-3 py-2 text-left";
    open.textContent = chat.title || "New chat";
    open.title = chat.title || "New chat";
    open.addEventListener("click", () => openChat(chat.id));

    const del = document.createElement("button");
    del.type = "button";
    del.className = "mr-1 rounded p-1.5 text-neutral-500 opacity-100 hover:bg-neutral-700 hover:text-red-300 md:opacity-0 md:group-hover:opacity-100";
    del.setAttribute("aria-label", `Delete chat ${chat.title}`);
    del.innerHTML =
      '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>';
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteChat(chat.id);
    });

    row.append(open, del);
    el.chatList.append(row);
  }
}

function renderMessages() {
  const chat = activeChat();
  const messages = chat?.messages || [];
  el.emptyState.hidden = messages.length > 0;
  el.messageList.hidden = messages.length === 0;
  el.emptyPersona.textContent = PERSONAS[state.persona].blurb;
  el.messageList.replaceChildren(...messages.map(buildMessage));
  scrollToBottom(true);
}

function buildMessage(message) {
  const wrap = document.createElement("div");

  if (message.role === "user") {
    wrap.className = "flex justify-end";
    const bubble = document.createElement("div");
    bubble.className =
      "max-w-[85%] whitespace-pre-wrap break-words rounded-3xl rounded-br-lg bg-neutral-800 px-4 py-2.5 text-[17px] leading-relaxed";
    bubble.textContent = message.content;
    wrap.append(bubble);
    return wrap;
  }

  wrap.className = "flex gap-3";
  const persona = PERSONAS[message.persona] || PERSONAS[DEFAULT_PERSONA];

  const avatar = document.createElement("div");
  avatar.className =
    "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-neutral-700 bg-neutral-900 text-xs font-semibold";
  avatar.textContent = persona.name[0];

  const body = document.createElement("div");
  body.className = "min-w-0 flex-1";

  const name = document.createElement("div");
  name.className = "mb-1 text-xs font-medium text-neutral-400";
  name.textContent = persona.name;

  const content = document.createElement("div");
  content.className = "md text-[17px] text-neutral-100";
  content.dataset.role = "content";

  body.append(name, content);
  wrap.append(avatar, body);
  wrap._content = content;
  wrap._body = body;
  fillAssistant(wrap, message);
  return wrap;
}

function fillAssistant(wrap, message) {
  const content = wrap._content;
  const body = wrap._body;

  if (message.pending && !message.content) {
    content.innerHTML = '<div class="dots flex gap-1.5 py-2"><span></span><span></span><span></span></div>';
  } else {
    renderMarkdown(content, tidyReplies(message.content || "", message, !message.pending));
  }
  content.classList.toggle("stream-caret", !!message.pending && !!message.content);

  body.querySelector("[data-role=error]")?.remove();
  body.querySelector("[data-role=actions]")?.remove();

  if (message.error) {
    const err = document.createElement("div");
    err.dataset.role = "error";
    err.className = message.limit
      ? "mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-amber-800 bg-amber-950/40 px-3 py-2 text-sm text-amber-200"
      : "mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-red-900 bg-red-950/50 px-3 py-2 text-sm text-red-300";
    const text = document.createElement("span");
    text.className = "flex-1";
    text.textContent = message.error;
    err.append(text);

    const chat = activeChat();
    if (!message.pending && chat && chat.messages[chat.messages.length - 1] === message) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "rounded-md border border-current px-2.5 py-1 text-xs font-medium opacity-90 hover:opacity-100";
      retry.textContent = "Try again";
      retry.addEventListener("click", () => retryLast(chat));
      err.append(retry);
    }
    body.append(err);
  }

  if (!message.pending && message.content) {
    const actions = document.createElement("div");
    actions.dataset.role = "actions";
    actions.className = "mt-1.5 flex gap-1";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "rounded-md px-2 py-1 text-xs text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200";
    copy.textContent = "Copy";
    copy.addEventListener("click", () => copyText(tidyReplies(message.content, message, true), copy));
    actions.append(copy);
    body.append(actions);
  }
}

// ---------------------------------------------------------------------------
// Guest-reply tidy-up. The model labels ready-to-send replies as ```email or
// ```message; these rules are enforced here too, because small models don't
// always follow them:
//   - no "Subject:" / "Re:" lines
//   - "Dear" only with a real name, otherwise "Hello,"
//   - emails end without a sign-off; other messages end "Regards, <persona>"
// ---------------------------------------------------------------------------

const GENERIC_NAME = /^(?:\[.*\]|guest|guests|traveller|traveler|customer|valued guest|sir|madam|sir\/madam|sir or madam|there|friend|all|team|name)?$/i;
const SIGN_OFF = /^(?:kind |best |warm |many )?(?:regards|wishes|thanks|thank you|cheers|sincerely),?$/i;

function tidyReply(body, kind, personaName, finished) {
  let lines = body.replace(/\r\n/g, "\n").split("\n");
  lines = lines.filter((l) => !/^\s*(subject|re)\s*:/i.test(l));
  while (lines.length && !lines[0].trim()) lines.shift();

  if (lines.length) {
    const m = /^\s*(dear|hi|hello|hey)\b\s*(.*?)\s*,?\s*$/i.exec(lines[0]);
    if (m && GENERIC_NAME.test(m[2].trim())) lines[0] = "Hello,";
  }
  if (!finished) return lines.join("\n");

  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  // Remove an existing sign-off block (a "Regards,"-style line and whatever follows it).
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 6); i--) {
    if (SIGN_OFF.test(lines[i].trim())) {
      lines = lines.slice(0, i);
      break;
    }
  }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (kind === "message") lines.push("", "Regards,", personaName);
  return lines.join("\n");
}

function tidyReplies(markdown, message, finished) {
  const personaName = (PERSONAS[message.persona] || PERSONAS[DEFAULT_PERSONA]).name;
  return markdown.replace(/```(email|message)[^\n]*\n([\s\S]*?)(```|$)/gi, (all, kind, body, close) => {
    const tidy = tidyReply(body.replace(/\n$/, ""), kind.toLowerCase(), personaName, finished && close === "```");
    return "```" + kind.toLowerCase() + "\n" + tidy + "\n" + close;
  });
}

function renderMarkdown(container, text) {
  container.innerHTML = DOMPurify.sanitize(marked.parse(text), {
    FORBID_TAGS: ["style", "form", "input", "textarea", "select", "button", "iframe", "object", "embed"],
    FORBID_ATTR: ["style"],
  });
  for (const code of container.querySelectorAll("pre > code")) {
    const pre = code.parentElement;
    const lang = (/language-([\w+#.-]+)/.exec(code.className) || [])[1] || "";
    if (lang && hljs.getLanguage(lang)) {
      code.innerHTML = hljs.highlight(code.textContent, { language: lang, ignoreIllegals: true }).value;
    } else {
      code.innerHTML = hljs.highlightAuto(code.textContent).value;
    }
    code.classList.add("hljs");

    const wrapper = document.createElement("div");
    wrapper.className = "code-wrap";
    const head = document.createElement("div");
    head.className = "code-head";
    const label = document.createElement("span");
    label.textContent = lang || "code";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Copy";
    button.dataset.copyCode = "";
    head.append(label, button);
    pre.replaceWith(wrapper);
    wrapper.append(head, pre);
  }
}

el.messageList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-copy-code]");
  if (!button) return;
  const code = button.closest(".code-wrap")?.querySelector("code");
  if (code) copyText(code.textContent, button);
});

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  const original = button.textContent;
  button.textContent = "Copied!";
  setTimeout(() => (button.textContent = original), 1400);
}

function isNearBottom() {
  const m = el.messages;
  return m.scrollHeight - m.scrollTop - m.clientHeight < 120;
}

function scrollToBottom(force = false) {
  if (force || isNearBottom()) el.messages.scrollTop = el.messages.scrollHeight;
}

function updateComposer() {
  const streaming = !!state.streaming;
  el.sendIcon.hidden = streaming;
  el.stopIcon.hidden = !streaming;
  el.send.setAttribute("aria-label", streaming ? "Stop" : "Send");
  el.send.disabled = !streaming && !el.prompt.value.trim();
}

function autoResize() {
  el.prompt.style.height = "auto";
  el.prompt.style.height = `${Math.min(el.prompt.scrollHeight, 208)}px`;
}

// ---------------------------------------------------------------------------
// Chats
// ---------------------------------------------------------------------------

function openChat(id) {
  if (state.streaming) stopStreaming();
  state.activeId = id;
  saveChats();
  renderAll();
  closeSidebar();
  el.prompt.focus();
}

function newChat() {
  if (state.streaming) stopStreaming();
  state.activeId = null;
  saveChats();
  renderAll();
  closeSidebar();
  el.prompt.focus();
}

function deleteChat(id) {
  const chat = state.chats.find((c) => c.id === id);
  if (!chat || !confirm(`Delete "${chat.title}"? This cannot be undone.`)) return;
  if (state.streaming?.chatId === id) stopStreaming();
  state.chats = state.chats.filter((c) => c.id !== id);
  if (state.activeId === id) state.activeId = null;
  saveChats();
  renderAll();
}

el.sidebarNewChat.addEventListener("click", newChat);
document.getElementById("home-button").addEventListener("click", newChat);

// Suggestion cards on the home screen fill the message box with a starter prompt.
document.getElementById("suggestions").addEventListener("click", (event) => {
  const card = event.target.closest("[data-prompt]");
  if (!card) return;
  el.prompt.value = card.dataset.prompt;
  autoResize();
  updateComposer();
  el.prompt.focus();
  el.prompt.setSelectionRange(el.prompt.value.length, el.prompt.value.length);
});
el.headerNewChat.addEventListener("click", newChat);

el.personaSelect.addEventListener("change", () => {
  state.persona = PERSONAS[el.personaSelect.value] ? el.personaSelect.value : DEFAULT_PERSONA;
  localStorage.setItem(STORAGE.persona, state.persona);
  el.emptyPersona.textContent = PERSONAS[state.persona].blurb;
});

function openSidebar() {
  el.sidebar.classList.remove("-translate-x-full");
  el.sidebarBackdrop.hidden = false;
}
function closeSidebar() {
  el.sidebar.classList.add("-translate-x-full");
  el.sidebarBackdrop.hidden = true;
}
// Desktop: the sidebar starts collapsed on every load; the menu button toggles it.
// Mobile: it opens the sidebar as a slide-over drawer.
const desktop = window.matchMedia("(min-width: 768px)");
function setDesktopCollapsed(collapsed) {
  el.sidebar.classList.toggle("md:hidden", collapsed);
  el.sidebarOpen.setAttribute("aria-expanded", String(!collapsed));
}
setDesktopCollapsed(true);
el.sidebarOpen.addEventListener("click", () => {
  if (desktop.matches) setDesktopCollapsed(!el.sidebar.classList.contains("md:hidden"));
  else openSidebar();
});
el.sidebarClose.addEventListener("click", closeSidebar);
el.sidebarBackdrop.addEventListener("click", closeSidebar);

// ---------------------------------------------------------------------------
// Composer + streaming
// ---------------------------------------------------------------------------

el.prompt.addEventListener("input", () => {
  autoResize();
  updateComposer();
});

el.prompt.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    el.composer.requestSubmit();
  }
});

el.composer.addEventListener("submit", (event) => {
  event.preventDefault();
  if (state.streaming) {
    stopStreaming();
    return;
  }
  const text = el.prompt.value.trim();
  if (!text) return;
  el.prompt.value = "";
  autoResize();
  sendMessage(text);
});

function stopStreaming() {
  state.streaming?.controller.abort();
}

async function sendMessage(text) {
  let chat = activeChat();
  if (!chat) {
    chat = { id: newId(), title: titleFrom(text), createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
    state.chats.push(chat);
    state.activeId = chat.id;
  }

  chat.messages.push({ role: "user", content: text });
  requestReply(chat);
}

/** Asks the Worker for a reply to the chat as it stands (last message is the user's). */
async function requestReply(chat) {
  const history = chat.messages
    .filter((m) => m.content && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content }));

  const reply = { role: "assistant", content: "", persona: state.persona, pending: true };
  chat.messages.push(reply);
  chat.updatedAt = Date.now();
  saveChats();
  renderChatList();
  renderMessages();

  const controller = new AbortController();
  state.streaming = { controller, chatId: chat.id, message: reply };
  updateComposer();

  let frame = 0;
  const paint = () => {
    frame = 0;
    if (state.activeId !== chat.id) return;
    const node = el.messageList.lastElementChild;
    if (node?._content) {
      fillAssistant(node, reply);
      scrollToBottom();
    }
  };
  const schedulePaint = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };

  try {
    const response = await callWorker({ persona: state.persona, messages: history }, controller.signal);
    await readStream(response, controller.signal, (chunk) => {
      if (chunk.text) {
        reply.content += chunk.text;
        schedulePaint();
      }
      if (typeof chunk.replace === "string") {
        reply.content = chunk.replace;
        schedulePaint();
      }
      if (chunk.error) reply.error = chunk.error;
    });
    if (!reply.content && !reply.error) reply.error = "No reply was returned. Try again.";
  } catch (err) {
    if (err.name === "AbortError") {
      if (!reply.content) reply.error = "Stopped.";
    } else {
      reply.error = err.message || "Something went wrong.";
      if (err.limit) reply.limit = err.limit;
    }
  } finally {
    if (frame) cancelAnimationFrame(frame);
    delete reply.pending;
    chat.updatedAt = Date.now();
    state.streaming = null;
    saveChats();
    paint();
    updateComposer();
  }
}

/** Next midnight in US Pacific time (when Gemini's daily free quota resets), as a local Date. */
function nextQuotaReset() {
  const now = new Date();
  const pacific = new Date(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const offset = now.getTime() - pacific.getTime();
  const midnight = new Date(pacific);
  midnight.setHours(24, 0, 0, 0);
  return new Date(midnight.getTime() + offset);
}

function limitMessage(limit) {
  if (limit.scope === "day") {
    const reset = nextQuotaReset().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return `Today's free limit has been reached. It resets at about ${reset} your time. Your message is saved, so press Try again after that.`;
  }
  const seconds = Math.max(1, Math.ceil((limit.until - Date.now()) / 1000));
  return `Slow down a little: the free plan allows only a few messages per minute. Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
}

function retryLast(chat) {
  if (state.streaming) return;
  const last = chat.messages[chat.messages.length - 1];
  if (last?.role === "assistant" && (last.error || !last.content)) chat.messages.pop();
  if (chat.messages[chat.messages.length - 1]?.role !== "user") return;
  requestReply(chat);
}

async function callWorker(payload, signal, forceRefresh = false) {
  const user = auth.currentUser;
  if (!user) throw new Error("You are signed out.");
  if (!API_URL || API_URL.includes("YOUR-SUBDOMAIN")) {
    throw new Error("WORKER_URL in firebase-config.js is not set to your deployed Worker yet.");
  }

  const token = await user.getIdToken(forceRefresh);
  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new Error("Couldn't connect to the assistant. Check your internet connection and try again.");
  }

  if (response.ok) return response;

  let message = `Request failed (${response.status}).`;
  let data = null;
  try {
    data = await response.json();
    if (data?.error) message = data.error;
  } catch {
    /* keep default */
  }

  if (response.status === 401 && !forceRefresh) return callWorker(payload, signal, true);
  if (response.status === 403 && message === "Unauthorized account") {
    pendingLoginError = "Unauthorized account";
    signOut(auth);
  }
  if (response.status === 429) {
    const limit = {
      scope: data?.scope === "day" ? "day" : "minute",
      until: Date.now() + (Number(data?.retryAfter) || 60) * 1000,
    };
    const err = new Error(limitMessage(limit));
    err.limit = limit;
    throw err;
  }
  throw new Error(message);
}

async function readStream(response, signal, onChunk) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const abort = () => reader.cancel().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary;
      while ((boundary = buffer.indexOf("\n\n")) !== -1) {
        const event = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = event
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (!data) continue;
        try {
          onChunk(JSON.parse(data));
        } catch {
          /* ignore malformed chunk */
        }
      }
    }
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
