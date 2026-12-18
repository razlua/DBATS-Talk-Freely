import {
  startLink,
  queueEvent,
  applyEvent,
  messageEvent,
  consumeTag,
} from "./devices.js";
import { roomSecret, encryptPost, decryptPost } from "./room.js";
import { decode } from "./shared.js";
import { checks } from "./checks.js";
import { paint } from "./night.js";
import { validId, signedRequest } from "./shared.js";
import {
  identity,
  prekey,
  fingerprint,
  seal,
  receive,
  vaultKey,
  lock,
  unlock,
} from "./crypto.js";
const $ = (id) => document.getElementById(id);
paint($("night"));
let transfer = null,
  linkSupported = false;
let creating = true,
  user,
  vault,
  selected,
  online = false,
  busy = false,
  noticeTimer;
const boxId = (id) => "dbatsf:v1:" + id;
const contact = (id) => user.peers.find((p) => p.id === id);
const node = (tag, text, cls = "") => {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
};
function button(text, action, cls = "primary") {
  const el = node("button", text, cls);
  el.onclick = () => run(action);
  return el;
}
function notify(text) {
  const el = $("notice");
  ($("modal").open ? $("modal") : document.body).append(el);
  el.textContent = text;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (el.hidden = true), 6000);
}
function modal(title, ...items) {
  $("notice").hidden = true;
  $("body").replaceChildren(node("h2", title), ...items);
  $("modal").showModal();
}
$("close").onclick = () => $("modal").close();
$("about").onclick = () =>
  modal(
    "Privacy & security",
    button("Check browser", settings, "secondary"),
    legalLinks(),
    node(
      "p",
      "LurkChat encrypts direct messages in your browser with hybrid X-Wing HPKE. Verify each contact’s full fingerprint through a trusted channel before chatting.",
    ),
    node(
      "p",
      "Global Chat uses a privately shared key. Anyone with it can read the room. The relay sees IDs, contact relationships, timing and message sizes. No account recovery. Pending independent review. Avoid sensitive conversations.",
    ),
  );
async function run(action) {
  if (busy) return notify("Please wait for the current operation.");
  busy = true;
  try {
    await action();
  } catch (e) {
    notify(e.message || "Something went wrong.");
  } finally {
    busy = false;
  }
}
function mode(create) {
  creating = create;
  $("agreement").hidden = !create;
  if (create) transfer = null;
  $("import").textContent = transfer ? "Cancel import" : "Link this browser";
  $("randomId").hidden = !create;
  $("create").classList.toggle("selected", create);
  $("unlock").classList.toggle("selected", !create);
  $("heading").textContent = create ? "Create your ID" : "Welcome back";
  $("intro").textContent = create
    ? "Choose a pseudonym. The server sees your ID."
    : "Unlock the encrypted vault saved in this browser.";
  if (transfer) {
    $("heading").textContent = "Link this browser";
    $("intro").textContent =
      "Enter the ID and password used to create this link file. The file stays on this device.";
  }
  $("pass").autocomplete = create ? "new-password" : "current-password";
  $("submit").firstChild.textContent = transfer
    ? "Link and unlock "
    : create
      ? "Create account "
      : "Unlock account ";
}
$("randomId").onclick = () => {
  $("id").value = "u" + crypto.randomUUID().replaceAll("-", "").slice(0, 20);
};
$("create").onclick = () => mode(true);
$("unlock").onclick = () => {
  transfer = null;
  mode(false);
};
$("import").onclick = () => {
  if (transfer) {
    transfer = null;
    mode(false);
    return;
  }
  modal(
    "Link this browser",
    node(
      "p",
      "On the browser that already works, open Settings → Link a browser and download the encrypted file. Transfer it directly to this device.",
    ),
    node(
      "p",
      "Only use a file you exported yourself. Never send it to support or share your password.",
    ),
    button("Choose link file", () => $("linkFile").click()),
  );
};
$("linkFile").onchange = () => {
  const file = $("linkFile").files[0];
  $("linkFile").value = "";
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) return notify("Link file too large.");
  transfer = file;
  $("modal").close();
  mode(false);
  $("pass").value = "";
  $("id").focus();
};
try {
  const saved = Object.keys(localStorage).filter(
    (k) => k.startsWith(boxId("")) && validId(k.slice(boxId("").length)),
  );
  if (saved.length) mode(false);
  if (saved.length === 1) $("id").value = saved[0].slice(boxId("").length);
} catch {
  notify("Allow local site storage to use LurkChat.");
}
$("show").onclick = () => {
  const hidden = $("pass").type === "password";
  $("pass").type = hidden ? "text" : "password";
  $("show").ariaLabel = hidden ? "Hide password" : "Show password";
};
$("logout").onclick = () => location.reload();
$("back").onclick = () => {
  selected = null;
  render();
};
async function api(op, data, nonce) {
  const response = await fetch(API_ORIGIN + "/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(signedRequest(user, op, data, nonce)),
    credentials: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result)
    throw Object.assign(Error(result?.error || "Relay unavailable"), {
      status: response.status,
    });
  return result;
}
async function save() {
  const value = JSON.stringify(await lock(user, vault));
  try {
    localStorage.setItem(boxId(user.id), value);
  } catch {
    online = false;
    render();
    throw Error(
      "Vault could not be saved. Free browser storage before continuing.",
    );
  }
}
async function login(id, pass, create, file) {
  const stored = localStorage.getItem(boxId(id));
  if (file) {
    if (stored !== null)
      throw Error(
        "This browser already has a vault for that ID. Unlock it instead.",
      );
    try {
      const data = JSON.parse(await file.text());
      if (data.format !== "LurkChat link 1") throw Error();
      const imported = await unlock(id, pass, data.box);
      if (
        imported.user.id !== id ||
        imported.user.pending ||
        !imported.user.link
      )
        throw Error();
      decode(imported.user.link.root, 32);
      ({ user, vault } = imported);
    } catch {
      throw Error("Incorrect ID, password or link file. No vault was saved.");
    }
    const check = await api("sync", { cursor: user.link.cursor });
    if (check.pk !== user.pk || check.linkVersion !== 1)
      throw Error("The account or server does not match this link file.");
    if (localStorage.getItem(boxId(id)) !== null)
      throw Error("A local vault already exists.");
    await save();
    transfer = null;
  } else if (create) {
    if (stored)
      throw Error("This ID already has a local vault. Choose Unlock account.");
    user = identity(id);
    vault = await vaultKey(pass);
    user.pending = true;
    await save();
  } else {
    if (!stored)
      throw Error("Use Link this browser to import your existing account.");
    try {
      ({ user, vault } = await unlock(id, pass, JSON.parse(stored)));
    } catch {
      throw Error("Wrong password or damaged vault.");
    }
  }
  const firstLogin = !!user.pending;
  if (user.pending) {
    try {
      await api("register", { pk: user.pk });
    } catch (e) {
      if (e.status === 429) {
        if (create) localStorage.removeItem(boxId(id));
        throw e;
      }
      if (e.message !== "ID already taken")
        throw Error("Registration incomplete. Unlock this ID to retry.");
      try {
        await api("sync");
      } catch (err) {
        if (err.message === "Invalid account signature") {
          localStorage.removeItem(boxId(id));
          throw Error(
            "ID already taken. If it’s yours, choose Link this browser.",
          );
        }
        throw err;
      }
    }
    delete user.pending;
    await save();
  }
  lastActivity = Date.now();
  $("auth").reset();
  $("entry").hidden = true;
  $("inbox").hidden = false;
  render();
  await sync();
  if (firstLogin) isolation();
}
$("auth").onsubmit = (e) => {
  e.preventDefault();
  const id = $("id").value,
    pass = $("pass").value,
    create = creating,
    file = transfer;
  if (!navigator.locks || !crypto.subtle)
    return notify("Use a modern browser over HTTPS or localhost.");
  if (!validId(id)) return notify("Choose a valid lowercase ID.");
  run(async () => {
    $("import").disabled =
      $("submit").disabled =
      $("create").disabled =
      $("unlock").disabled =
        true;
    $("submit").firstChild.textContent = "Working… ";
    try {
      await new Promise((resolve, reject) => {
        navigator.locks
          .request(boxId(id), { ifAvailable: true }, async (held) => {
            if (!held) throw Error("This account is open in another tab.");
            await login(id, pass, create, file);
            resolve();
            await new Promise(() => {}); // Hold until the page closes or locks.
          })
          .catch(reject);
      });
    } finally {
      $("submit").disabled =
        $("create").disabled =
        $("unlock").disabled =
          false;
      $("import").disabled = false;
      mode(create);
    }
  });
};
async function flushEvents() {
  if (!user.link?.pending.length) return;
  while (user.link.pending.length) {
    await api("deviceWrite", user.link.pending[0]);
    user.link.pending.shift();
  }
  await save();
}
async function sync() {
  try {
    await flushEvents();
    let state;
    do {
      state = await api("sync", user.link ? { cursor: user.link.cursor } : {});
      if (state.pk !== user.pk) throw Error("Account identity mismatch");
      linkSupported = state.linkVersion === 1;
      if (!user.link) break;
      if (!linkSupported || !Array.isArray(state.events))
        throw Error("This relay does not support linked accounts.");
      for (const row of state.events) {
        if (!Number.isSafeInteger(row.seq) || row.seq <= user.link.cursor)
          throw Error("Invalid sync position");
        await applyEvent(user, row);
        user.link.cursor = row.seq;
      }
    } while (state.events.length === 20);
    for (const p of user.peers) p.mutual = false;
    for (const row of [...state.contacts, ...state.incoming]) {
      if (!validId(row.peer)) throw Error("Invalid directory entry");
      let p = contact(row.peer);
      if (!p) {
        p = { id: row.peer, pk: row.pk, approved: false };
        user.peers.push(p);
      }
      p.changed = p.pk !== row.pk;
      p.mutual = !!row.mutual && row.state === "approved" && !p.changed;
      if (row.state === "blocked") p.blocked = true;
    }
    const ack = [];
    for (const m of state.messages) {
      const peer = contact(m.from);
      if (!peer || peer.changed) continue;
      if (user.link?.spent.includes(m.tag)) {
        ack.push(m.mid);
        continue;
      }
      if (peer.blocked) {
        await queueEvent(
          user,
          { kind: "discard", peer: peer.id, tag: m.tag },
          m.mid,
        );
        consumeTag(user, m.tag);
        user.keys = user.keys.filter((k) => k.public.tag !== m.tag);
      } else if (
        !user.messages.some((item) => item.mid === m.mid) &&
        !user.seenReceipts?.includes(m.mid)
      ) {
        try {
          const type = await receive(user, peer, m);
          if (type === "receipt")
            user.seenReceipts = [
              ...(user.seenReceipts || []).slice(-31),
              m.mid,
            ];
          else if (selected !== peer.id) peer.unread = true;
        } catch {
          notify("Rejected a message that failed verification.");
          continue;
        }
      }
      ack.push(m.mid);
    }
    if (user.link) {
      // Another browser may have refilled or consumed the shared pool already.
      const keep = new Set([
        ...state.available,
        ...state.messages.map((m) => m.tag),
      ]);
      user.keys = user.keys.filter((k) => keep.has(k.public.tag));
      for (let i = state.available.length; i < 8; i++)
        user.keys.push(await prekey(user));
    } else while (user.keys.length < 8) user.keys.push(await prekey(user));
    const fresh = user.keys.filter((k) => !k.published);
    // Persist key material and accepted deliveries before publication or acknowledgement.
    await save();
    await flushEvents();
    if (ack.length) await api("ack", { ids: ack });
    if (fresh.length) {
      await api("keys", {
        linked: !!user.link,
        keys: fresh.map((k) => k.public),
      });
      for (const k of fresh) k.published = true;
      await save();
    }
    online = true;
  } catch (e) {
    online = false;
    notify("Sync failed. " + e.message);
  }
  if (selected === GLOBAL && online)
    await fetchPosts().catch((e) => notify(e.message));
  render();
}
setInterval(() => {
  if (!$("inbox").hidden && !busy && !document.hidden) run(sync);
}, 10000);
$("status").onclick = () => run(sync);
function select(p) {
  if (selected !== p.id) $("message").value = "";
  selected = p.id;
  p.unread = false;
  render();
}
function render() {
  $("inbox").classList.toggle("open", !!selected);
  $("me").replaceChildren("@" + user.id, node("small", "My fingerprint"));
  $("status").textContent = online ? "Synced" : "Offline · Retry";
  $("contacts").replaceChildren();
  for (const p of user.peers) {
    const row = button(
      "@" + p.id,
      () => select(p),
      selected === p.id ? "active" : "",
    );
    row.onclick = () => select(p);
    row.append(
      node(
        "small",
        p.blocked
          ? "Blocked"
          : p.changed
            ? "Identity changed"
            : !p.approved
              ? "Verify contact"
              : !p.mutual
                ? "Awaiting approval"
                : p.unread
                  ? "New message"
                  : "Verified",
      ),
    );
    $("contacts").append(row);
  }
  if (!user.peers.length)
    $("contacts").append(node("p", "No conversations yet."));
  const isPublic = selected === GLOBAL;
  $("global").classList.toggle("active", isPublic);
  $("publish").hidden = $("publicNotice").hidden = !isPublic;
  $("post").disabled = !online;
  const p = contact(selected);
  const ready = p?.approved && p.mutual && !p.blocked && !p.changed;
  $("title").textContent = p ? "@" + p.id : "Messages";
  $("manage").hidden = !p;
  $("compose").hidden = !ready;
  $("message").disabled = !online;
  const pane = $("messages");
  const bottom =
    pane.scrollHeight - pane.scrollTop - pane.clientHeight < 50 ||
    pane.dataset.id !== selected;
  pane.dataset.id = selected;
  watcher.disconnect();
  inView.clear();
  pane.replaceChildren();
  if (isPublic) {
    $("title").textContent = "Global Chat";
    renderPosts(pane);
    if (bottom) pane.scrollTop = pane.scrollHeight;
    return;
  }
  const history = user.messages.filter((m) => m.peer === selected);
  if (!ready || !history.length) {
    const card = node("div", "", "empty");
    const img = node("img", "");
    img.src = "bat.svg";
    img.alt = "";
    const [heading, description] = !p
      ? ["Talk freely.", "Start with a user ID and verify their fingerprint."]
      : p.blocked
        ? ["Contact blocked", "New messages are disabled."]
        : p.changed
          ? [
              "Identity changed",
              "This key doesn't match your saved contact. Messaging is disabled.",
            ]
          : !p.approved
            ? [
                "Verify contact",
                "Request their fingerprint through a trusted channel.",
              ]
            : !p.mutual
              ? [
                  "Awaiting approval",
                  "Share your fingerprint with this contact through a trusted channel.",
                ]
              : [
                  "Ready to talk",
                  "Both contacts approved. Messages are end-to-end encrypted.",
                ];
    card.append(img, node("h2", heading), node("p", description));
    if (!p) card.append(button("New conversation", add));
    else if (!p.blocked && !p.changed && !p.approved)
      card.append(button("Verify & approve", () => verifyContact(p.id, p.pk)));
    else if (!p.mutual && !p.changed && !p.blocked)
      card.append(button("My fingerprint", myCode));
    pane.append(card);
  }
  if (ready)
    for (const m of history) {
      const item = node("div", m.text, "bubble" + (m.mine ? " mine" : ""));
      item.append(
        node(
          "small",
          new Date(m.at).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        ),
      );
      if (m.mine) item.lastChild.append(m.read ? " · Read" : " · Sent");
      pane.append(item);
      if (!m.mine && m.receiptPending) {
        item.dataset.mid = m.mid;
        watcher.observe(item);
      }
    }
  if (bottom) pane.scrollTop = pane.scrollHeight;
}
async function myCode() {
  const fp = await fingerprint(user.id, user.pk);
  modal(
    "Your fingerprint",
    node(
      "p",
      "Share this code in person or over a trusted channel so your contact can verify @" +
        user.id +
        ".",
    ),
    node("code", fp),
    button("Copy fingerprint", async () => {
      await navigator.clipboard.writeText(fp);
      notify("Copied");
    }),
  );
}
$("me").onclick = () => run(myCode);
function add() {
  const field = node("input", "");
  field.placeholder = "User ID";
  field.ariaLabel = "Contact ID";
  field.maxLength = 25;
  modal(
    "New conversation",
    field,
    button("Find contact", async () => {
      const id = field.value.trim().replace(/^@/, "");
      if (!validId(id) || id === user.id)
        throw Error("Enter another valid user ID.");
      if (contact(id)) {
        select(contact(id));
        $("modal").close();
        return;
      }
      const { pk } = await api("lookup", { peer: id });
      verifyContact(id, pk);
    }),
  );
}
$("add").onclick = add;
function verifyContact(id, pk) {
  const field = node("input", "");
  field.placeholder = "Paste their fingerprint";
  field.ariaLabel = "Fingerprint";
  field.autocomplete = "off";
  modal(
    "Verify @" + id,
    node(
      "p",
      "Ask them to open My fingerprint. Get their full code in person or through a trusted channel.",
    ),
    field,
    button("Approve contact", async () => {
      const expected = await fingerprint(id, pk);
      if (
        expected.replaceAll(" ", "") !==
        field.value.replace(/\s/g, "").toUpperCase()
      )
        throw Error("Fingerprint mismatch. Do not approve.");
      await api("approve", { peer: id, pk });
      let p = contact(id);
      if (!p) {
        p = { id, pk };
        user.peers.push(p);
      }
      p.approved = true;
      p.blocked = false;
      await queueEvent(user, {
        kind: "contact",
        peer: p.id,
        pk: p.pk,
        blocked: false,
      });
      await save();
      $("modal").close();
      select(p);
      await sync();
    }),
  );
}
$("manage").onclick = () =>
  run(async () => {
    const p = contact(selected);
    await manage(p);
  });
async function manage(p) {
  const reason = node("select", "");
  reason.ariaLabel = "Report reason";
  for (const type of ["spam", "harassment", "impersonation"])
    reason.add(new Option(type, type));
  modal(
    "@" + p.id,
    node("p", "Saved fingerprint"),
    node("code", await fingerprint(p.id, p.pk)),
    button(
      p.blocked ? "Verify to unblock" : "Block contact",
      async () => {
        if (p.blocked) return verifyContact(p.id, p.pk);
        await api("block", { peer: p.id });
        if (!contact(p.id)) user.peers.push(p);
        p.blocked = true;
        p.approved = false;
        await queueEvent(user, {
          kind: "contact",
          peer: p.id,
          pk: p.pk,
          blocked: true,
        });
        await save();
        await flushEvents();
        $("modal").close();
        render();
      },
      "secondary",
    ),
    node(
      "p",
      "Reports send both IDs and a reason to the operator. No message content is attached.",
    ),
    reason,
    button(
      "Submit report",
      async () => {
        await api("report", { peer: p.id, reason: reason.value });
        $("modal").close();
        notify("Report submitted");
      },
      "secondary",
    ),
  );
}
$("compose").onsubmit = (e) => {
  e.preventDefault();
  const field = $("message"),
    text = field.value,
    peer = contact(selected);
  if (selected === GLOBAL || !text.trim() || !online || !peer?.mutual) return;
  run(async () => {
    const key = await api("key", { peer: peer.id });
    const m = await seal(user, peer, key, text);
    await api("send", { peer: peer.id, message: m });
    user.messages.push({
      peer: peer.id,
      mid: m.mid,
      mine: true,
      text,
      at: Date.now(),
    });
    await queueEvent(user, messageEvent(user.messages.at(-1)), m.mid);
    if (selected === peer.id && field.value === text) field.value = "";
    await save();
    render();
    $("messages").scrollTop = $("messages").scrollHeight;
    await flushEvents();
  });
};

window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
if (!API_ORIGIN && location.hostname.endsWith(".github.io")) {
  $("intro").textContent =
    "The Cloudflare relay hasn’t been configured yet. Registration is offline.";
  $("submit").disabled =
    $("id").disabled =
    $("pass").disabled =
    $("unlock").disabled =
    $("create").disabled =
      true;
}

const GLOBAL = "#global";
let posts = [],
  loaded = false,
  confirmed = false;
async function fetchPosts() {
  if (!user.roomSecret) return;
  const result = await api("globalRead");
  const visible = [];
  for (const entry of result.posts) {
    try {
      const body = await decryptPost(user.roomSecret, entry);
      visible.push({ ...entry, body });
    } catch {
      /* Different room, legacy plaintext, or altered ciphertext. */
    }
  }
  posts = visible;
  loaded = true;
}
$("global").onclick = () =>
  run(async () => {
    selected = GLOBAL;
    $("message").value = "";
    render();
    await fetchPosts();
    render();
  });
function renderPosts(pane) {
  $("publish").hidden = !user.roomSecret;
  if (!user.roomSecret) {
    const card = node("div", "", "empty");
    card.append(
      node("h2", "Join Global Chat"),
      node(
        "p",
        "Create a shared key or enter one you received privately. Only people with that key can read this room.",
      ),
      button("Set up room key", roomSettings),
    );
    pane.append(card);
    return;
  }
  const visible = posts.filter((p) => !contact(p.author)?.blocked);
  if (!visible.length) {
    const card = node("div", "", "empty");
    card.append(
      node("h2", loaded ? "Start the conversation" : "Loading Global Chat…"),
      node(
        "p",
        "Only matching messages from the latest 50 posts in 24 hours appear. Check your key if you expected messages.",
      ),
    );
    pane.append(card);
  }
  for (const post of visible) {
    const mine = user.id === post.author;
    const item = node("div", "", "bubble public-post" + (mine ? " mine" : ""));
    const action = button(
      mine ? "Remove" : "Block / report",
      async () => {
        if (mine) {
          modal(
            "Remove your post?",
            node(
              "p",
              "This removes the post from the feed. Copies may still exist.",
            ),
            button("Remove post", async () => {
              await api("globalRemove", { mid: post.mid });
              $("modal").close();
              posts = posts.filter((p) => p.mid !== post.mid);
              render();
            }),
          );
        } else {
          const peer = contact(post.author) || {
            id: post.author,
            pk: (await api("lookup", { peer: post.author })).pk,
            approved: false,
          };
          await manage(peer);
        }
      },
      "link",
    );
    const info = node("div", "", "byline");
    info.append(node("b", "@" + post.author), action);
    item.append(
      info,
      node("span", post.body),
      node(
        "small",
        new Date(post.created).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      ),
    );
    pane.append(item);
  }
}
$("publish").onsubmit = (e) => {
  e.preventDefault();
  const text = $("post").value.trim();
  if (!online || selected !== GLOBAL || !text) return;
  async function publish() {
    if (selected !== GLOBAL || text !== $("post").value.trim())
      throw Error("Post changed. Review it again.");
    const nonce = crypto.randomUUID();
    const encrypted = await encryptPost(user.roomSecret, user.id, nonce, text);
    // The existing relay calls its shared feed flag "public". Only ciphertext goes on it.
    await api("globalPost", { text: encrypted, public: true }, nonce);
    confirmed = true;
    $("modal").close();
    if ($("post").value.trim() === text) $("post").value = "";
    await fetchPosts();
    render();
    $("messages").scrollTop = $("messages").scrollHeight;
  }
  if (confirmed) return run(publish);
  modal(
    "Send to this room?",
    node(
      "p",
      "Anyone with the shared key can read this. The relay sees your ID @" +
        user.id +
        ". Share keys privately. This confirmation lasts until you lock LurkChat or change rooms.",
    ),
    node("blockquote", text),
    button("Post to Global Chat", publish),
  );
};
let lastActivity = Date.now();
function expired() {
  return (
    !$("inbox").hidden &&
    user?.idleMinutes &&
    Date.now() - lastActivity >= user.idleMinutes * 60000
  );
}
function checkIdle() {
  if (expired()) {
    location.reload();
    return true;
  }
  return false;
}
for (const type of ["pointerdown", "keydown", "wheel", "touchstart"])
  window.addEventListener(
    type,
    (e) => {
      if (e.isTrusted && !checkIdle()) lastActivity = Date.now();
    },
    { capture: true, passive: true },
  );
setInterval(checkIdle, 5000);
document.addEventListener("visibilitychange", checkIdle);
$("settings").onclick = settings;
function settings() {
  const details = node("div", "", "checks");
  for (const [name, value] of checks()) {
    const row = node("div", "");
    row.append(node("strong", name), node("span", value));
    details.append(row);
  }
  const items = [
    details,
    node(
      "p",
      "These checks only see changes visible to this page. Extensions can run invisibly. For sensitive activity, use a clean browser profile. No extension list or browsing history is sent.",
      "hint",
    ),
  ];
  if (!$("inbox").hidden) {
    if (linkSupported)
      items.unshift(button("Link a browser", linkDialog, "secondary"));
    items.unshift(button("Isolation tutorial", isolation, "secondary"));
    const provider = node("p", "", "hint");
    items.push(
      button(
        "Check network provider",
        async () => {
          const { provider: name } = await api("network");
          provider.textContent = name
            ? "Relay sees " +
              name +
              ". Compare with your VPN provider. This cannot verify VPN use."
            : "Network provider unavailable on this relay.";
        },
        "secondary",
      ),
      provider,
    );
    const auto = node("select", "");
    auto.ariaLabel = "Auto-lock";
    for (const n of [0, 1, 5, 15, 30])
      auto.add(new Option(n ? n + " min" : "Off", String(n)));
    auto.value = String(user.idleMinutes || 0);
    auto.onchange = () =>
      run(async () => {
        user.idleMinutes = Number(auto.value);
        lastActivity = Date.now();
        await save();
        notify("Auto-lock saved");
      });
    const label = node("label", "Lock when idle", "setting");
    label.append(auto);
    items.push(label);
    for (const [key, title, off, on] of [
      ["receipts", "Send read receipts", "Off", "On"],
      ["padded", "DM encryption", "Hybrid", "Hybrid + padding"],
    ]) {
      const control = node("select", "");
      control.ariaLabel = title;
      control.add(new Option(off, "off"));
      control.add(new Option(on, "on"));
      control.value = user[key] ? "on" : "off";
      control.onchange = () =>
        run(async () => {
          user[key] = control.value === "on";
          if (!user.receipts)
            for (const m of user.messages) m.receiptPending = false;
          await save();
          notify(title + " saved");
        });
      const row = node("label", title, "setting");
      row.append(control);
      items.push(row);
    }
    items.push(
      node(
        "p",
        "Both modes use hybrid encryption. Padding hides DM length by sending 16 KB per message. Receipts tell contacts when new DMs appear on your screen.",
        "hint",
      ),
    );
  }
  modal(
    "Browser & privacy",
    ...items,
    button("Run checks again", settings),
    legalLinks(),
  );
}

$("room").onclick = () => run(roomSettings);
function roomSettings() {
  const field = node("input", "");
  field.type = "password";
  field.autocomplete = "off";
  field.ariaLabel = "Room key";
  field.placeholder = "Paste a private room key";
  field.value = user.roomSecret || "";
  const copy = button(
    "Copy key",
    async () => {
      decode(field.value.trim(), 32);
      await navigator.clipboard.writeText(field.value.trim());
      notify("Copied. Share only through a trusted channel.");
    },
    "secondary",
  );
  const generate = button(
    "Generate key",
    () => {
      field.value = roomSecret();
      notify("Key generated. Save it before sharing.");
    },
    "secondary",
  );
  const reveal = button(
    "Show key",
    () => {
      field.type = field.type === "password" ? "text" : "password";
      reveal.textContent = field.type === "password" ? "Show key" : "Hide key";
    },
    "link",
  );
  modal(
    "Global Chat key",
    node(
      "p",
      "Send the key privately to trusted members. Anyone with a copy can read the room, including earlier posts. Save your old key before switching.",
    ),
    field,
    reveal,
    generate,
    copy,
    button("Save room key", async () => {
      const secret = field.value.trim();
      try {
        decode(secret, 32);
      } catch {
        throw Error("Paste the full key or generate a new one.");
      }
      user.roomSecret = secret;
      posts = [];
      loaded = false;
      confirmed = false;
      $("post").value = "";
      await save();
      $("modal").close();
      render();
      await fetchPosts();
      render();
    }),
  );
}
$("modal").addEventListener("close", () => {
  if (!$("modal").open) $("body").replaceChildren();
});

// Only report messages seen in a visible, focused conversation. Receipts
// use the same authenticated channel and one-time keys as ordinary DMs.
const inView = new Set();
const watcher = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) inView.add(entry.target);
      else inView.delete(entry.target);
    }
  },
  { root: $("messages") },
);
setInterval(() => {
  for (const item of inView) if (!item.isConnected) inView.delete(item);
  if (
    busy ||
    !online ||
    !user?.receipts ||
    !document.hasFocus() ||
    document.hidden ||
    $("modal").open
  )
    return;
  const peer = contact(selected);
  if (!peer?.mutual || !peer.approved || peer.blocked || peer.changed) return;
  const ids = new Set([...inView].map((el) => el.dataset.mid));
  const entries = user.messages
    .filter(
      (m) =>
        m.peer === peer.id && !m.mine && m.receiptPending && ids.has(m.mid),
    )
    .slice(0, 32);
  if (!entries.length || Date.now() < (peer.retryReadAfter || 0)) return;
  run(async () => {
    peer.retryReadAfter = Date.now() + 30000;
    const key = await api("key", { peer: peer.id });
    const message = await seal(user, peer, key, {
      read: entries.map((m) => m.mid),
    });
    await api("send", { peer: peer.id, message });
    for (const entry of entries) entry.receiptPending = false;
    delete peer.retryReadAfter;
    await save();
  });
}, 2000);

function linkDialog() {
  const pass = node("input", "");
  pass.type = "password";
  pass.placeholder = "Confirm your password";
  pass.ariaLabel = "Confirm your password";
  pass.autocomplete = "current-password";
  modal(
    "Link a browser",
    node(
      "p",
      "A link file contains your encrypted identity, contacts, room key and chat history. Transfer it directly to a trusted device. On that device, choose Link this browser.",
    ),
    node(
      "p",
      "Both devices have full account access. You cannot revoke one independently. A stolen sync key can expose past and future linked messages. Delete the file after linking.",
      "hint",
    ),
    pass,
    button("Download encrypted file", async () => {
      if (!online) throw Error("Sync this browser before linking.");
      let verified;
      try {
        verified = await unlock(
          user.id,
          pass.value,
          JSON.parse(localStorage.getItem(boxId(user.id))),
        );
      } catch {
        throw Error("Incorrect password.");
      }
      if (verified.user.pk !== user.pk) throw Error("Account mismatch");
      pass.value = "";
      if (!user.link) {
        await api("link");
        user.link = startLink();
        await save();
      }
      await sync();
      if (!online) throw Error("Sync incomplete. Try again.");
      const box = await lock(user, vault);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify({ format: "LurkChat link 1", box })], {
          type: "application/octet-stream",
        }),
      );
      const a = node("a", "Download");
      a.href = url;
      a.download = "LurkChat.lurkchat";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      $("modal").close();
      notify("Use Link this browser on your other device.");
    }),
  );
}

function legalLinks() {
  const links = node("nav", "", "legalLinks");
  for (const [text, href] of [
    ["Privacy Policy", "privacy.html"],
    ["Terms of Service", "terms.html"],
  ]) {
    const a = node("a", text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    links.append(a);
  }
  return links;
}

function isolation() {
  modal(
    "Isolation tutorial",
    node("strong", "01   Separate your browsing", "step"),
    node(
      "p",
      "Use a dedicated browser profile with no extensions. Visit only LurkChat in that profile. Other scripts on this site share its storage. Browser checks can miss injected code.",
    ),
    node("strong", "02   Protect this device", "step"),
    node(
      "p",
      "Turn on a one-minute idle lock, pad direct messages to hide their length and switch off read receipts. Use a unique password. Protect any exported vault like a copy of your account.",
    ),
    node("strong", "03   Verify who can read", "step"),
    node(
      "p",
      "Compare the entire fingerprint with each contact outside the app. Anyone with the Global Chat key can read the room. Keep that key private.",
    ),
    node(
      "p",
      "These settings apply here. Other linked devices keep their settings. Cloudflare still sees network and traffic data.",
      "hint",
    ),
    button("Apply privacy settings", async () => {
      user.idleMinutes = 1;
      user.receipts = false;
      user.padded = true;
      lastActivity = Date.now();
      for (const item of user.messages) item.receiptPending = false;
      await save();
      $("modal").close();
      notify("1-minute lock on · Padding on · Read receipts off");
    }),
    button("Review settings", settings, "secondary"),
    button("Skip for now", () => $("modal").close(), "link"),
  );
}
