const slug = location.pathname.split("/")[2];
const base = `/api/splits/${slug}`;
const $ = (id) => document.getElementById(id);

// {me: member_id, adminToken: only on the admin's device, token: the member's session in a protected split}
let identity = loadIdentity(slug);

let data = null;
let membersKey = "";
let editing = null; // {id, version, paidBy, description} while editing an expense

// Desktop shows your UPI ID in the top bar. Phones keep it under the bill.
const wide = matchMedia("(min-width: 1024px)");
const upiHome = $("upi-line").parentNode; // the bill's column; your UPI ID is its last child on phones
function placeTop() {
  if (wide.matches) $("admin-tile").before($("upi-line"));
  else upiHome.append($("upi-line"));
  if (data) renderYou();
}
placeTop(); wide.addEventListener("change", placeTop);

const member = (id) => data.members.find((m) => m.id === id);
const nameOf = (id) => (member(id) || {}).name || "?";
const label = (id) => (id === identity.me ? "You" : nameOf(id));
// In a protected split you're only in once your password gave this device a session.
const known = () => !!member(identity.me) && (!data.protected || data.ended || !!identity.token);
const isAdmin = () => identity.me === data.admin_id && (!!identity.adminToken || data.open_admin);
const splitType = () => document.querySelector("input[name=split]:checked").value;
// Expenses and settle-up payments share one table; payments don't count as spending.
const liveExpenses = () => data.expenses.filter((e) => !e.deleted && e.kind === "expense");
// Trips: what each expense was for. No category counts as Other.
const CATS = [["stay", "Stay", "bed"], ["travel", "Travel", "train"], ["food", "Food", "fork"], ["activities", "Activities", "ticket"],
  ["shopping", "Shopping", "bag"], ["other", "Other", "receipt"]];
// The icon an expense gets when nobody picked a category: guessed from its words, as in the app (mobile/src/lib/sum.ts)
const GUESS = [
  [/\b(dinner|lunch|breakfast|brunch|food|cafe|chai|tea|coffee|pizza|snacks?|drinks?|beer|restaurant|thali|biryani|dosa|swiggy|zomato)\b/i, "food"],
  [/\b(trains?|cabs?|taxi|autos?|rickshaw|bus|metro|flights?|fuel|petrol|diesel|toll|parking|uber|ola|travel)\b/i, "travel"],
  [/\b(hotel|room|stay|hostel|airbnb|resort|homestay|rent)\b/i, "stay"],
  [/\b(tickets?|movie|fort|museum|show|concert|trek|safari|entry|tour|guide)\b/i, "activities"],
  [/\b(shopping|clothes|gifts?|souvenirs?|groceries|market|mall)\b/i, "shopping"],
];
function disc(e) {
  const cat = e.category || (GUESS.find(([re]) => re.test(e.description)) || [, "other"])[1];
  return el("span", { className: `disc ${cat}`, "aria-hidden": "true" }, icon(CATS.find((c) => c[0] === cat)[2]));
}
const catOf = (e) => CATS.find((c) => c[0] === (e.category || "other"));
const payMethod = (e) => e.description.split(" · ").pop(); // payments are stored as "A paid B · Cash"
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const UPI_HINT = "That doesn't look like a UPI ID (name@bank).";
const paymentsOf = (id) => data.settlement.filter((p) => p.from === id || p.to === id);

// Roll the big number to its new value. Polling re-renders with the same value, which skips the animation.
// ---------- sheets ----------

function openSheet(id) {
  const d = $(id);
  if (d.open) return;
  d.showModal();
  d.tabIndex = -1; // on the pop-up, not its first button: iPhones ring that button on opening
  d.focus();
}
document.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => openSheet(b.dataset.open)));
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
// Tapping the dimmed backdrop closes a sheet. Clicks inside land on its children, not the dialog itself.
document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (ev) => {
  if (ev.target === d && !d.classList.contains("fullscreen")) d.close();
}));

// In-app stand-in for confirm(): resolves true only when the red button is tapped.
function askConfirm(title, text, okLabel) {
  $("confirm-title").textContent = title;
  $("confirm-text").textContent = text;
  $("confirm-ok").textContent = okLabel;
  openSheet("confirm-sheet");
  return new Promise((resolve) => {
    $("confirm-ok").onclick = () => {
      resolve(true);
      $("confirm-sheet").close();
    };
    $("confirm-sheet").onclose = () => resolve(false); // Cancel, ✕, Escape or tapping outside
  });
}

let toastTimer;
function toast(text, action, fn) {
  const t = $("toast");
  t.replaceChildren(el("span", { textContent: text }));
  if (action) {
    const b = el("button", { type: "button", className: "link", textContent: action });
    b.onclick = () => { t.hidden = true; fn(); };
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 5000);
}

// ---------- load + render ----------

// Groups are private to their members' accounts, so a signed-in browser sends its account with every request.
async function authHeaders(fresh) {
  return signedIn() ? { Authorization: `Bearer ${await authToken(fresh)}` } : {};
}

// The server's tab, plus any expenses still waiting to be sent.
let served = null, noSignal = false;
function show(tab) {
  served = tab;
  data = withWaiting(tab, offline.waiting(slug));
  if (data.group) identity = { me: data.me }; // your account says who you are; nothing kept on this device
  render();
}

async function load() {
  let tab;
  try {
    await sendWaiting(slug, (w) => call("POST", `${base}/expenses`, w));
    const url = served?.version ? `${base}?have=${served.version}` : base; // nothing changed: the server says only that
    tab = await api("GET", url, null, await authHeaders()).catch(async (err) => {
      if (err.status !== 401 || !signedIn()) throw err;
      return api("GET", url, null, await authHeaders(true)); // a token gone stale early gets one fresh try
    });
  } catch (err) {
    noSignal = !err.status;
    const waiting = offline.waiting(slug).length > 0, gone = err.status === 404;
    if (gone && !waiting) offline.dropTab(slug);
    // The last copy: with no signal, or when the tab was deleted before what's waiting got there.
    const kept = served || offline.tab(slug);
    if (kept && (!gone || waiting) && (waiting || kept.deletes_at * 1000 > Date.now())) {
      return show({ ...kept, ended: kept.ended || gone || kept.expires_at * 1000 < Date.now() });
    }
    // Polling keeps a tab that's already showing; only a first load that fails is "gone".
    if (data && !data.expenses.some((e) => e.waiting)) return;
    document.title = noSignal ? "No connection · quitz" : "Tab not found · quitz";
    if (!gone) {
      const members = err.status === 401 || err.status === 403;
      $("gone-ic").setAttribute("href", `/static/icons.svg#${members ? "lock" : "replay"}`);
      $("gone-title").textContent = noSignal ? "No connection" : members ? "Members only" : "This tab didn't load";
      $("gone-text").textContent = noSignal ? "Open this tab once with signal and it will work without it from then on." : err.message;
    }
    $("page").hidden = true;
    $("gone").hidden = false;
    $("gone-group").hidden = $("gone-signin").hidden = true; // accounts are switched off for now
    $("gone-signin").href = `/login?next=${encodeURIComponent(location.pathname)}`; // and back here after
    return;
  }
  noSignal = false;
  if (tab.same) tab = served;
  else if (!tab.group) offline.keepTab(slug, tab); // groups are private to an account, so no copy stays behind
  show(tab);
}

function render() {
  $("page").hidden = false;
  $("gone").hidden = true;
  $("title").textContent = data.name;
  const waiting = data.expenses.filter((e) => e.waiting && !e.error).length, refused = data.expenses.filter((e) => e.error).length;
  $("offline-note").hidden = !noSignal && !waiting && !refused;
  $("offline-note").textContent = [
    noSignal && "No signal. This is the last copy; you can still add expenses.",
    waiting && `${plural(waiting, "expense")} waiting to be sent${noSignal ? ". Open this page again when you have signal" : ""}.`,
    refused && `${plural(refused, "expense")} couldn't be added. Tap to see why.`,
  ].filter(Boolean).join(" ");
  $("demo-note").hidden = !data.name.endsWith("(demo)"); // /api/demo names it "Quick Tab (demo)"
  document.title = `${data.name} · quitz`;
  // Nothing of the split shows until you've said who you are.
  $("content").hidden = !known();
  $("fab").hidden = !known();
  // A group's sheet is for every member: the owner runs it, the rest can add people and leave.
  $("admin-tile").hidden = !(isAdmin() || (data.group && known()));
  $("admin-label").textContent = $("admin-title").textContent = data.group ? "Group" : "Admin";

  // Open 48h from creation (a trip: until a week after its last day), then read-only for a day, then deleted.
  const when = (t) => new Date(t * 1000).toLocaleString("en-IN", data.trip
    ? { weekday: "short", day: "numeric", month: "short" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
  document.body.classList.toggle("ended", data.ended);
  $("ended-card").hidden = !data.ended;
  $("ended-title").textContent = data.group ? "This group was deleted" : `This tab closed ${when(data.expires_at)}`;
  $("ended-text").textContent = data.group && isAdmin()
    ? `You can restore it until ${when(data.deletes_at)}. After that it's gone for good.`
    : `Nothing can be added now. Save the summary before ${when(data.deletes_at)}, when it's deleted for good.`;
  $("ended-restore").hidden = !(data.group && data.ended && isAdmin());
  const hours = Math.max(0, Math.round((data.expires_at * 1000 - Date.now()) / 3600000));
  const people = data.members.length === 1 ? "Just one person so far" : `${data.members.length} people`;
  $("meta").hidden = false;
  $("switch").disabled = data.group; // in a group you're your account, there's nobody else to switch to
  const trip = data.trip && `${tripDates(data.trip.starts_on, data.trip.ends_on)} · `;
  const left = hours >= 48 ? `${Math.round(hours / 24)} days left` : `${hours}h left`;
  $("expiry").textContent = data.group ? `Group · ${people}` : data.ended
    ? `${trip || ""}Closed · ${people} · deleted ${when(data.deletes_at)}`
    : `${trip || ""}${left} · ${people}`;
  $("expiry").title = data.group || data.ended ? "" : `Open until ${when(data.expires_at)}`;
  $("state-dot").className = `dot${data.ended ? "" : " pos"}`;
  // Time left of the 48 hours, as a line that empties.
  // First render only: the title slides in and the expense rows arrive one by one. Polling re-renders stay still.
  if (!document.body.classList.contains("loaded")) {
    document.body.classList.add("loaded");
    $("content").classList.add("rise");
  }

  renderYou();
  renderHero();
  const full = data.members.length >= data.capacity;
  // Full: nobody new until the admin removes someone. The server refuses anyway.
  $("join-open").disabled = full;
  $("join-open").replaceChildren(icon("userplus"), full ? `This tab is full (${data.capacity} people)` : "I'm not on the list");
  $("add-member").disabled = full;
  $("add-member").textContent = full ? "Full: remove someone first" : "Add person";
  renderBalances();
  renderTrip();
  renderCode();
  renderExpenses();
  renderActivity();
  if (!$("admin-tile").hidden) renderAdminMembers();

  // Only rebuild member inputs when members change, so polling doesn't wipe a half-filled form.
  const key = data.members.map((m) => m.id).join(",");
  if (key !== membersKey) {
    membersKey = key;
    buildMemberInputs();
  }

  // New visitor (or their member was removed): "Who are you?" comes first, full screen. In a trip, your budget next.
  if (!known() && !$("who-dialog").open) openPicker();
  askBudget();
}

let heroFor; // whose numbers the hero shows; a new person counts up from 0, not from the last figure
function renderHero() {
  const live = liveExpenses();
  if (heroFor !== identity.me) {
    heroFor = identity.me;
    $("hero-amount").dataset.value = 0;
  }
  const total = live.reduce((a, e) => a + e.amount_paise, 0);
  const me = member(identity.me);
  document.body.classList.toggle("owes", !!me && data.balances[me.id] < 0); // the page's colour: rose when you owe
  $("hero-sub").textContent = `${rupees(total)} spent · ${plural(live.length, "expense")}`;
  $("hero-done").hidden = true;
  // Who you give to or get from, in words; a long list goes on in Balances
  const mine = known() ? paymentsOf(identity.me) : [];
  $("hero-lines").replaceChildren(...mine.slice(0, 3).map((p) => el("li", {},
    p.from === identity.me ? `You give ${nameOf(p.to)} ` : `You get from ${nameOf(p.from)} `, el("b", { textContent: rupees(p.amount_paise) }))),
    ...(mine.length > 3 ? [el("li", { textContent: `${mine.length - 3} more in Balances` })] : []));
  if (me) {
    const b = data.balances[me.id] || 0;
    $("hero-label").textContent = b > 0 ? "You get back" : b < 0 ? "You owe" : "You're all settled";
    $("hero-dot").className = `dot${b > 0 ? " pos" : b < 0 ? " neg" : ""}`;
    countUp($("hero-amount"), Math.abs(b));
    $("my-payments").replaceChildren(...paymentsOf(me.id).map(paymentRow));
    $("settle-open").hidden = !b;
    $("settle-k").textContent = b > 0 ? "You get back" : "You owe";
    $("settle-total").textContent = rupees(Math.abs(b));
    $("settle-note").textContent = b < 0 ? "Pay each person below, by UPI or in cash."
      : me.upi_id ? "They pay you below. Each one drops off here once they've paid." : "They pay you below. Add your UPI ID so they can pay in one tap.";
    if (!b && $("settle-sheet").open) $("settle-sheet").close(); // all paid
    if (!b) {
      $("hero-done").hidden = false;
      $("hero-done-text").textContent = live.length ? "Nothing to pay or collect" : data.group || data.private ? "Nothing spent yet" : "Nothing spent yet. Share the link so others can join";
    }
  } else {
    $("hero-label").textContent = "Total spent";
    $("hero-dot").className = "dot";
    countUp($("hero-amount"), total);
    $("my-payments").replaceChildren();
    $("settle-open").hidden = true;
  }
}

// ---------- who are you ----------
// The admin is one of the members. Picking their name asks for the password; the token goes with that name only.

function setIdentity(next) {
  identity = next;
  saveIdentity(slug, identity);
  claim();
  if (data) render();
}

// Signed in, who you are in a tab goes on your account, so the tab is on your Home on every device.
function claim() {
  if (!signedIn() || data.group || identity.me == null) return;
  authed("POST", `${base}/claim`, { member_id: identity.me }, identity.token ? { "X-Member-Token": identity.token } : {}).catch(() => {});
}

let upiFor; // whose UPI ID the window was last filled for

function renderYou() {
  const me = known() ? member(identity.me) : null;
  // Switched to someone else: their form starts empty, not with the last person's typing.
  if ((me && me.id) !== upiFor) {
    upiFor = me && me.id;
    $("upi-sheet").close();
  }
  $("you-text").replaceChildren(me ? me.name : "Who are you?", isAdmin() ? el("span", { className: "role", textContent: data.group ? " · owner" : " · admin" }) : "");
  $("you-avatar").hidden = !me;
  if (me) $("you-avatar").replaceWith(Object.assign(avatar(me.name), { id: "you-avatar" }));
  // One line everywhere (the top bar on a computer, under the bill on a phone): your ID with Edit, or a nudge with Add.
  // Either opens the UPI window.
  const saved = !!(me && me.upi_id);
  $("upi-line").hidden = !me;
  $("upi-line").classList.toggle("empty", !saved);
  $("upi-line-id").textContent = saved ? me.upi_id : "Add your UPI ID";
  $("upi-edit").textContent = saved ? "Edit" : "Add";
  // Signed in, your UPI ID comes from your profile and is changed there, not here.
  const fromProfile = data.group || signedIn();
  $("upi-edit").hidden = fromProfile;
  if (fromProfile) {
    $("upi-line").hidden = !me;
    $("upi-line-id").textContent = saved ? me.upi_id : "Add it in your profile";
    if (me && !data.group) useProfileUpi(me);
  }
}

// A tab isn't tied to your account, so it takes your profile's UPI ID when it has none.
// Changing one it already has still needs the admin, as for everyone.
let upiSynced = false;
async function useProfileUpi(me) {
  if (upiSynced) return;
  upiSynced = true;
  try {
    const { upi_id } = await authed("GET", "/api/me");
    if (upi_id && upi_id !== me.upi_id) {
      await call("PUT", `${base}/members/${me.id}/upi`, { upi_id });
      await load();
    }
  } catch { /* not allowed or offline: the tab keeps what it has */ }
}

// The UPI window, for your own ID or, from Admin, anyone's (an admin can also clear one).
let upiTarget;
function openUpi(m) {
  const mine = m.id === identity.me;
  upiTarget = m.id;
  $("my-upi").value = m.upi_id || "";
  $("my-upi").required = mine;
  $("upi-for-name").textContent = m.name;
  $("upi-eyebrow").textContent = mine ? "Get paid" : "Admin";
  $("upi-title").textContent = !mine ? `${m.name}'s UPI ID` : m.upi_id ? "Change your UPI ID" : "Add your UPI ID";
  $("upi-help").textContent = mine ? "When someone owes you, Pay opens their UPI app with your ID and the amount filled in."
    : `When someone owes ${m.name}, Pay opens their UPI app with this ID and the amount filled in. Leave it empty to clear it.`;
  $("upi-error").textContent = "";
  $("upi-sheet").showModal();
  $("my-upi").focus();
}
$("upi-edit").onclick = () => openUpi(member(identity.me));

$("upi-form").onsubmit = async (ev) => {
  ev.preventDefault();
  $("upi-error").textContent = "";
  try {
    const upi_id = $("my-upi").value.trim();
    if (upiTarget === identity.me) await call("PUT", `${base}/members/${identity.me}/upi`, { upi_id });
    else await adminApi("PUT", `${base}/members/${upiTarget}/upi`, { upi_id: upi_id || null });
    $("upi-sheet").close();
    await load();
    toast("UPI ID saved");
  } catch (err) {
    $("upi-error").textContent = err.status === 422 ? UPI_HINT : err.message;
  }
};

// The name window, for your own name or, from Admin, anyone's.
let renaming;
function openName(m) {
  renaming = m.id;
  $("name-eyebrow").textContent = m.id === identity.me ? "You" : "Admin";
  $("new-name").value = m.name;
  $("name-error").textContent = "";
  $("name-sheet").showModal();
  $("new-name").select();
}
$("rename-me").onclick = () => openName(member(identity.me));

$("name-form").onsubmit = async (ev) => {
  ev.preventDefault();
  $("name-error").textContent = "";
  try {
    await (renaming === identity.me ? call : adminApi)("PUT", `${base}/members/${renaming}/name`, { name: $("new-name").value.trim() });
    for (const id of ["name-sheet", "who-dialog", "admin-sheet"]) $(id).close();
    await load();
    toast("Name saved");
  } catch (err) {
    $("name-error").textContent = err.message;
  }
};

function showPickerStep(step, title) {
  $("rename-me").hidden = step !== "list" || !known() || !!data.group;
  $("who-title").textContent = title;
  $("who-sub").hidden = step !== "list";
  $("who-list").hidden = step !== "list";
  $("join-open").hidden = step !== "list";
  $("join-form").hidden = step !== "join";
  $("pw-form").hidden = step !== "enter";
}

function openPicker() {
  // Same full screen every time; only someone who picked a name before gets a ✕ back to the split.
  $("who-dialog").classList.toggle("gate", !known());
  $("who-sub").textContent = data.protected && !data.ended
    ? "Pick your name. The first time, you create a password, so nobody else can use your name."
    : "Pick your name to open the tab.";
  const people = data.members.map((m) => {
    const paid = liveExpenses().filter((e) => e.paid_by === m.id).reduce((a, e) => a + e.amount_paise, 0);
    const sub = m.id === data.admin_id ? "Opened this tab" : paid ? `Paid ${rupees(paid)}` : "";
    const b = el("button", { type: "button", className: `pick${m.id === identity.me ? " current" : ""}` },
      avatar(m.name), el("span", { className: "grow" }, m.name, sub ? el("span", { textContent: sub }) : null), icon("chev"));
    b.onclick = () => pick(m);
    return b;
  });
  $("who-list").replaceChildren(...people);
  showPickerStep("list", "Which one is you?");
  openSheet("who-dialog");
}

let picking = null; // {member, legacy: true for an old split's admin password}

function pick(m) {
  const admin = m.id === data.admin_id;
  const signedIn = m.id === identity.me && (!data.protected || identity.token);
  // An ended split can't be changed, so anyone can look as anyone, no password.
  const needsPassword = data.protected && !data.ended && !signedIn;
  const legacy = admin && data.admin_login && !identity.adminToken && !data.ended;
  if (!needsPassword && !legacy) {
    // The admin token stays on this device whoever is picked: only the admin's name uses it.
    // Close first: if rendering the split ever throws, you're still not stuck on this screen.
    $("who-dialog").close();
    setIdentity({ me: m.id, adminToken: identity.adminToken, token: m.id === identity.me ? identity.token : null });
    return;
  }
  picking = { member: m, legacy };
  $("admin-pw").value = "";
  const create = needsPassword && !m.has_password;
  $("pw-label").textContent = legacy ? "Admin password" : create ? "Create a password" : "Your password";
  $("pw-hint").textContent = legacy ? "This is the admin's name, so it needs the admin password."
    : create ? `First time as ${m.name}. You'll need this password to open the tab as ${m.name} on another phone.`
    : `Enter the password you created for ${m.name}.`;
  $("pw-submit").textContent = create ? "Create and continue" : "Unlock";
  $("admin-pw").placeholder = create ? "At least 4 characters" : "";
  $("admin-pw").autocomplete = create ? "new-password" : "current-password";
  $("pw-error").textContent = "";
  showPickerStep("enter", m.name);
  $("admin-pw").focus();
}

$("pw-form").onsubmit = async (ev) => {
  ev.preventDefault();
  const m = picking.member;
  try {
    if (picking.legacy) {
      const { admin_token } = await api("POST", `${base}/admin-login`, { password: $("admin-pw").value });
      setIdentity({ me: m.id, adminToken: admin_token, token: null });
      toast("Admin unlocked");
    } else {
      const r = await api("POST", `${base}/members/${m.id}/enter`, { password: $("admin-pw").value });
      setIdentity({ me: m.id, token: r.token, adminToken: r.admin_token });
    }
    $("who-dialog").close();
  } catch (err) {
    $("pw-error").textContent = err.message;
  }
};
$("switch").onclick = openPicker;
// Escape on the full-screen picker can't skip it: no name, no split.
$("who-dialog").addEventListener("close", () => { if (!known()) openPicker(); });
$("pw-back").onclick = openPicker;
$("join-back").onclick = openPicker;

$("join-open").onclick = () => {
  showPickerStep("join", "Join this tab");
  $("join-pw-box").hidden = !data.protected;
  $("join-pw").required = data.protected;
  $("join-error").textContent = "";
  $("join-name").focus();
};

$("join-form").onsubmit = async (ev) => {
  ev.preventDefault();
  $("join-error").textContent = "";
  try {
    // Plain api(), not call(): this is a new person, not a member adding a friend.
    const { id, token } = await api("POST", `${base}/members`, {
      name: $("join-name").value.trim(),
      password: data.protected ? $("join-pw").value : null,
    });
    $("join-form").reset();
    identity = { me: id, adminToken: identity.adminToken, token };
    saveIdentity(slug, identity);
    claim();
    await load();
    $("who-dialog").close();
  } catch (err) {
    $("join-error").textContent = err.status === 422 ? UPI_HINT : err.message;
  }
};

// Every change carries this device's sessions: the member one (protected splits) and the admin one.
async function call(method, url, body) {
  const headers = await authHeaders();
  if (identity.token) headers["X-Member-Token"] = identity.token;
  if (identity.adminToken) headers["X-Admin-Token"] = identity.adminToken;
  try {
    return await api(method, url, body, headers);
  } catch (err) {
    if (err.status === 401 && !data?.group) setIdentity({}); // session no longer valid: back to "Who are you?"
    throw err;
  }
}

async function adminApi(method, url, body) {
  try {
    return await call(method, url, body);
  } catch (err) {
    if (err.status === 403) {
      setIdentity({ me: identity.me, adminToken: null });
      throw new Error("Admin session ended. Tap your name at the top and enter the password again.");
    }
    throw err;
  }
}

// ---------- settle up ----------

// Same format as upi_link() in main.py. %20 not +, and @ left as is, for picky UPI apps.
const IS_ANDROID = /Android/i.test(navigator.userAgent);
// iPadOS reports itself as a Mac; touch points give it away.
const IS_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// Phones and tablets, even in "desktop site" mode (which hides Android/iPhone from the user agent): a touch screen.
const IS_PHONE = IS_ANDROID || IS_IOS || matchMedia("(pointer: coarse)").matches;
// iOS has no "pick a UPI app" chooser like Android, so Pay now opens our own with each app's link.
// iPhone links per app, from withupi/upi-apps' tested table. BHIM is left out: 4.0.30 answers "This request type
// is not supported" to any link that pays a personal UPI ID, whichever scheme is used.
const IOS_APPS = [["PhonePe", "phonepe://pay"], ["Google Pay", "tez://upi/pay"], ["Paytm", "paytmmp://pay"]];

function upiLink(to, paise, scheme = "upi://pay") {
  const params = { pa: to.upi_id, pn: to.name, am: plainAmount(paise), cu: "INR", tn: data.name.slice(0, 50) };
  const query = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, "@")}`)
    .join("&");
  return `${scheme}?${query}`;
}

// ---------- settle up one payment: cash or UPI, then record it ----------

let paying = null; // the settlement row being paid

function payStep(step) {
  $("pay-choose").hidden = step !== "choose";
  $("pay-cash-step").hidden = step !== "Cash";
  $("pay-upi-step").hidden = step !== "UPI";
  $("pay-foot").hidden = step === "choose";
  $("pay-done").textContent = step === "Cash" ? "Mark as paid" : "I've paid";
  $("pay-done").dataset.method = step;
  // Phones get Pay now (straight into the UPI app); then I've paid is the secondary step.
  const payNow = step === "UPI" && IS_PHONE;
  $("pay-now").hidden = !payNow;
  $("pay-done").classList.toggle("ink", !payNow);
  $("pay-error").textContent = "";
}

function openSettle(p) {
  paying = p;
  const to = member(p.to);
  $("pay-title").textContent = `Pay ${rupees(p.amount_paise)} to ${to.name}`;
  $("pay-upi").disabled = !to.upi_id;
  $("pay-no-upi").hidden = !!to.upi_id;
  $("pay-no-upi").textContent = `${to.name} hasn't added a UPI ID yet, so it's cash for now.`;
  payStep("choose");
  openSheet("pay-sheet");
}

$("pay-cash").onclick = () => {
  $("pay-cash-text").textContent = `Did you pay ${nameOf(paying.to)} ${rupees(paying.amount_paise)} in cash?`;
  payStep("Cash");
};

$("pay-upi").onclick = async () => {
  const to = member(paying.to);
  const amount = paying.amount_paise;
  const qr = `${base}/qr?to=${to.id}&amount=${amount}`;
  $("pay-qr").src = "";
  if (!data.group) $("pay-qr").src = qr;
  else { // an <img> can't send the account a group needs, so fetch it and show it as a data: URL (the CSP allows those)
    fetch(qr, { headers: await authHeaders() }).then((r) => r.text())
      .then((svg) => ($("pay-qr").src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`));
  }
  $("app-list").replaceChildren(...IOS_APPS.map(([name, scheme]) => el("a", {
    className: "choice", href: upiLink(to, amount, scheme),
  }, el("span", { className: "grow", textContent: name }), icon("chev"))));
  // Android's upi:// shows the system's app chooser; iOS has none, so Pay now opens ours (see its click below).
  $("pay-now").href = IS_IOS ? "#" : upiLink(to, amount);
  $("pay-upi-hint").textContent = IS_PHONE
    ? "Tap Pay now and pick your UPI app, or save the QR and scan it from Photos in any UPI app. Then come back and tap I've paid."
    : "Scan with the UPI app on your phone, then tap I've paid.";
  $("pay-save-qr").hidden = !IS_PHONE; // a laptop shows the QR to a phone; a phone can't scan its own screen
  $("pay-upi-id").textContent = to.upi_id;
  $("pay-demo-upi").hidden = !data.name.endsWith("(demo)");
  $("pay-copy").onclick = (ev) => copyText(to.upi_id, ev.currentTarget);
  payStep("UPI");
};

$("pay-now").onclick = (ev) => {
  if (!IS_IOS) return;
  ev.preventDefault();
  openSheet("app-sheet");
};
// Picking an app leaves for it; close the chooser so I've paid is waiting on return.
$("app-list").onclick = (ev) => { if (ev.target.closest("a")) setTimeout(() => $("app-sheet").close(), 300); };

// The QR as a picture with who and how much under it: save it, then scan it from Photos in any UPI app (BHIM too).
$("pay-save-qr").onclick = async (ev) => {
  const button = ev.currentTarget, to = member(paying.to);
  button.disabled = true;
  try {
    const qr = $("pay-qr");
    await qr.decode();
    const css = getComputedStyle(document.documentElement), W = 600, H = 720;
    const canvas = el("canvas", { width: W, height: H }), ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(qr, 60, 40, 480, 480);
    ctx.textAlign = "center";
    ctx.fillStyle = "#06302f";
    ctx.font = `700 34px ${css.getPropertyValue("--display")}`;
    ctx.fillText(fit(ctx, `Pay ${rupees(paying.amount_paise)} to ${to.name}`, W - 60), W / 2, 590);
    ctx.fillStyle = "#566869";
    ctx.font = `400 24px ${css.getPropertyValue("--mono")}`;
    ctx.fillText(fit(ctx, to.upi_id, W - 60), W / 2, 634);
    ctx.fillText("Scan it from Photos in any UPI app", W / 2, 676);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    await saveFile(blob, "png", "image/png");
  } catch {
    $("pay-error").textContent = "Couldn't save the QR. Take a screenshot of it instead.";
  } finally {
    button.disabled = false;
  }
};

$("pay-back").onclick = () => payStep("choose");

$("pay-done").onclick = async (ev) => {
  const p = paying;
  ev.currentTarget.disabled = true;
  try {
    const { id } = await call("POST", `${base}/expenses`, {
      kind: "payment",
      paid_by: p.from,
      amount_paise: p.amount_paise,
      split: "exact",
      shares: { [p.to]: p.amount_paise },
      // Real names so the activity log reads right; the list swaps in "You".
      description: `${nameOf(p.from)} paid ${nameOf(p.to)} · ${ev.currentTarget.dataset.method}`,
    });
    $("pay-sheet").close();
    await load();
    toast(`Paid ${nameOf(p.to)} ${rupees(p.amount_paise)}`, "Undo", () => act(() => {
      const a = data.activity.find((x) => x.expense_id === id);
      return call("POST", `${base}/activity/${a.id}/undo`);
    }));
  } catch (err) {
    $("pay-error").textContent = err.message;
  } finally {
    $("pay-done").disabled = false;
  }
};

// One line on your bill: who you pay (with Pay), or who pays you.
function paymentRow(p) {
  const paying = p.from === identity.me;
  const other = member(paying ? p.to : p.from);
  const sub = paying ? other.upi_id || "No UPI ID yet, cash only" : "Pays you";
  let pay = null;
  if (paying) {
    pay = el("button", { type: "button", className: "btn tiny ink live-only", textContent: "Pay" });
    pay.onclick = () => openSettle(p);
  }
  return el("li", { className: "pay-row" },
    avatar(other.name),
    el("span", { className: "grow" }, el("b", { textContent: other.name }), el("span", { textContent: sub })),
    el("strong", { className: "amount", textContent: rupees(p.amount_paise) }),
    pay,
  );
}

function renderBalances() {
  // A bar from the middle: right in green for who gets back, left in red for who owes, sized against the biggest balance
  const most = Math.max(1, ...data.members.map((m) => Math.abs(data.balances[m.id] || 0)));
  const bar = (b) => {
    const fill = el("i", { className: b > 0 ? "pos" : "neg" });
    fill.style.width = `${(50 * Math.abs(b)) / most}%`; // CSSOM: the CSP drops style="" attributes
    return el("span", { className: "dv", "aria-hidden": "true" }, fill);
  };
  const total = liveExpenses().reduce((a, e) => a + e.amount_paise, 0), n = data.settlement.length;
  $("balances-total").textContent = rupees(total);
  $("balances-note").textContent = n ? `${plural(n, "payment")} and everyone's settled` : "Everyone's settled";
  // the desktop bill has them too, a line each
  $("bill-bals").replaceChildren(...data.members.map((m) => {
    const b = data.balances[m.id] || 0;
    return el("li", { className: "l" }, el("span", { className: "bal-who" }, avatar(m.name, m.id === identity.me), el("span", { textContent: label(m.id) })), bar(b),
      el("span", { className: b > 0 ? "pos" : b < 0 ? "neg" : "", textContent: b ? `${b > 0 ? "+" : "−"}${rupees(Math.abs(b))}` : "settled" }));
  }));
  // You first, then from who gets the most to who owes the most
  const of = (m) => data.balances[m.id] || 0;
  const people = [...data.members].sort((x, y) => (y.id === identity.me) - (x.id === identity.me) || of(y) - of(x));
  $("balances").replaceChildren(...people.map((m) => {
    const b = of(m), you = m.id === identity.me, who = (id) => (id === identity.me ? "you" : nameOf(id));
    return el("li", { className: "bal-row" },
      avatar(m.name, you),
      el("span", { className: "grow" }, el("b", { textContent: label(m.id) }), bar(b)),
      el("span", { className: "v" }, el("small", { textContent: b > 0 ? (you ? "get back" : "gets back") : b < 0 ? (you ? "owe" : "owes") : "" }),
        el("strong", { className: b > 0 ? "pos" : b < 0 ? "neg" : "muted", textContent: b ? rupees(Math.abs(b)) : "Settled" })),
      ...paymentsOf(m.id).map((p) => el("span", { className: "bal-line" },
        el("span", { className: "grow", textContent: p.from === m.id ? `${you ? "give" : "gives"} ${who(p.to)}` : `${you ? "get" : "gets"} from ${who(p.from)}` }), rupees(p.amount_paise))),
    );
  }));
}

// ---------- trip ----------

// The category chips in the expense form, built once.
$("cat-chips").replaceChildren(...CATS.map(([value, name, ic]) =>
  el("label", {}, el("input", { type: "radio", name: "cat", value }), el("span", {}, icon(ic), name))));

// Trips: categories in the expense form, and your own budget against your share of the spending (whoever paid).
// The budget is personal, so it lives with who you are on this device and nobody else sees it.
// Your budget lives on your member in the database, so it's the same on every device; only you can read or set it.
// undefined: not loaded yet. null: never asked. 0: skipped.
let budget = { for: null, paise: undefined, loading: null, at: 0 };
const myBudget = () => (budget.for === identity.me ? budget.paise : undefined);
const budgetUrl = () => `${base}/members/${identity.me}/budget`;
async function loadBudget() {
  const me = identity.me;
  // read again with the 15s poll, so a budget changed on another device shows here instead of an old one
  if (!data?.trip || !known() || budget.loading === me || (budget.for === me && Date.now() - budget.at < 14000)) return;
  budget.loading = me;
  try {
    let { budget_paise: paise } = await call("GET", budgetUrl());
    // Set on this device before budgets synced: send it up once
    const local = identity.budget ?? Number(localStorage.getItem(`quitz:${slug}:budget:${me}`) ?? NaN);
    if (paise === null && Number.isInteger(local)) ({ budget_paise: paise } = await call("PUT", budgetUrl(), { budget_paise: local }));
    if (identity.me === me && !$("budget-sheet").open) budget = { for: me, paise, loading: null, at: Date.now() };
    else budget.loading = null;
  } catch {
    budget.loading = null; // try again on the next render
    return;
  }
  renderTrip();
  askBudget();
}
function renderTrip() {
  $("cat-field").hidden = !data.trip;
  const spent = liveExpenses();
  $("recap-card").hidden = !known() || !spent.length || !data.trip || !(data.ended || calDay(data.trip.ends_on) <= new Date());
  $("recap-of").textContent = plural(spent.length, "expense");
  loadBudget();
  const budget = myBudget();
  $("budget-card").hidden = !data.trip || !known() || budget === undefined; // shown once it's loaded
  if ($("budget-card").hidden) return;
  const used = liveExpenses().reduce((t, e) => t + (e.shares[identity.me] || 0), 0), over = budget && used > budget;
  $("budget-card").classList.toggle("empty", !budget);
  $("budget-card").classList.toggle("over", !!over);
  $("budget-edit").textContent = budget ? "Edit" : "Set";
  $("budget-left").textContent = !budget ? "Set a trip budget" : over ? `${rupees(used - budget)} over` : `${rupees(budget - used)} left`;
  $("budget-of").textContent = budget ? `${rupees(used)} / ${rupees(budget)}` : "";
  $("budget-fill").style.width = `${budget ? Math.min(100, (100 * used) / budget) : 0}%`; // CSSOM: the CSP drops style="" attributes
}
// Asked once per person, the first time they're in a trip tab. Skipping counts as an answer.
function askBudget() {
  if (data?.trip && known() && !data.ended && myBudget() === null && !document.querySelector("dialog[open]")) openBudget();
}
function openBudget() {
  $("budget-for").textContent = nameOf(identity.me);
  $("my-budget").value = myBudget() ? String(myBudget() / 100) : "";
  $("budget-error").textContent = "";
  $("budget-skip").textContent = myBudget() === null ? "Skip" : "Cancel";
  $("budget-sheet").showModal();
  $("my-budget").focus();
}
async function keepBudget(paise) {
  const me = identity.me;
  try {
    ({ budget_paise: paise } = await call("PUT", budgetUrl(), { budget_paise: paise }));
  } catch (err) {
    if ($("budget-sheet").open) return ($("budget-error").textContent = err.message);
    // closed without saving: don't ask again this visit
  }
  budget = { for: me, paise, loading: null, at: Date.now() };
  $("budget-sheet").close();
  renderTrip();
}
$("budget-card").onclick = openBudget;
// Skip answers the first ask with no budget; once there is one it's Cancel, which saves nothing
$("budget-skip").onclick = () => (myBudget() === null ? keepBudget(0) : $("budget-sheet").close());
$("budget-sheet").addEventListener("close", () => myBudget() === null && keepBudget(0)); // closed with X or the backdrop
$("budget-form").onsubmit = (ev) => {
  ev.preventDefault();
  const typed = $("my-budget").value.replace(/[₹,\s]/g, "");
  const paise = typed ? toPaise(typed) : 0;
  if (paise === null) return ($("budget-error").textContent = "Enter it like 15000, or leave it empty.");
  keepBudget(paise);
};
$("who-dialog").addEventListener("close", () => data && askBudget());

// ---------- expenses ----------

// Newest first, grouped by day. Each row says what it means for you, not just the total.
function renderExpenses() {
  const live = data.expenses.filter((e) => !e.deleted || e.error);
  $("exp-count").textContent = live.length || "";
  if (!live.length) {
    const add = el("button", { type: "button", className: "btn ink small live-only" }, icon("plus"), "Add the first expense");
    add.onclick = () => $("fab").click();
    $("expenses").replaceChildren(el("div", { className: "empty" },
      el("span", { className: "sq-ic" }, icon("receipt")),
      el("h3", { textContent: "No expenses yet" }),
      el("p", { textContent: "Add what you paid for, and quitz splits it between everyone on the tab." }),
      known() && !data.ended ? add : null));
    return;
  }
  const rows = [];
  let day = null;
  for (const e of live) {
    if (dayOf(e.created_at) !== day) {
      day = dayOf(e.created_at);
      rows.push(el("p", { className: "day", textContent: day }));
    }
    rows.push(expenseRow(e));
  }
  $("expenses").replaceChildren(...rows);
}

function expenseRow(e) {
  const mine = e.shares[identity.me] || 0;
  const payment = e.kind === "payment";
  let title, sub, note, tone = "";
  if (payment) {
    const to = Number(Object.keys(e.shares)[0]);
    title = `${label(e.paid_by)} paid ${label(to)}`;
    sub = `Settled up · ${payMethod(e)}`;
    note = e.paid_by === identity.me ? "You paid" : to === identity.me ? "Paid to you" : `Between ${nameOf(e.paid_by)} and ${nameOf(to)}`;
    if (to === identity.me) tone = "pos";
  } else {
    const ways = Object.keys(e.shares).length;
    title = e.description;
    sub = `${data.trip ? `${catOf(e)[1]} · ` : ""}${label(e.paid_by)} paid${ways > 1 ? ` · split ${ways} ways` : ""}`;
    if (e.paid_by === identity.me) {
      const lent = e.amount_paise - mine;
      note = lent ? `You lent ${rupees(lent)}` : "Just you";
      tone = lent ? "pos" : "";
    } else {
      note = mine ? `You owe ${rupees(mine)}` : "Not in this one";
      tone = mine ? "neg" : "";
    }
    if (e.waiting) [sub, note, tone] = e.error ? ["Couldn't be added", "Not counted", "neg"] : ["Waiting to send", note, tone];
  }
  const row = el("button", { type: "button", className: "exp-row" },
    payment ? el("span", { className: "disc paid", "aria-hidden": "true" }, icon("check")) : disc(e),
    el("span", { className: "grow" }, el("span", { className: "title", textContent: title }), el("span", { className: "muted", textContent: sub })),
    el("span", { className: "v" }, el("strong", { className: "amount", textContent: rupees(e.amount_paise) }), el("span", { className: tone, textContent: note })),
  );
  row.onclick = () => openExpense(e);
  return row;
}

function openExpense(e) {
  const payment = e.kind === "payment";
  const when = new Date(e.created_at * 1000).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  $("exp-title").textContent = payment ? "Settle-up" : e.description;
  $("exp-detail").replaceChildren(
    el("p", { className: "hero-amount", textContent: rupees(e.amount_paise) }),
    ...(payment ? [
      el("p", { className: "muted", textContent: `${label(e.paid_by)} paid ${label(Number(Object.keys(e.shares)[0]))} · ${payMethod(e)} · ${when}` }),
    ] : [
      el("p", { className: "muted", textContent: `${data.trip ? `${catOf(e)[1]} · ` : ""}Paid by ${label(e.paid_by)} · ${when}` }),
      el("h3", { textContent: "Split between" }),
      el("ul", { className: "list" }, ...Object.entries(e.shares).map(([id, s]) => el("li", {},
        avatar(nameOf(Number(id)), Number(id) === identity.me),
        el("span", { className: "grow", textContent: `${label(Number(id))}${e.weights[id] ? ` · ${plural(e.weights[id], "share")}` : ""}` }),
        el("span", { className: "amount", textContent: rupees(s) }),
      ))),
    ]),
  );
  $("exp-foot").classList.toggle("live-only", !e.waiting);
  $("exp-delete").textContent = e.waiting ? "Remove" : "Delete";
  $("exp-edit").textContent = e.waiting ? "Try again" : "Edit";
  if (e.waiting) { // only on this device so far
    $("exp-detail").prepend(el("p", { className: e.error ? "error" : "muted", textContent: e.error ? `Couldn't be added: ${e.error}`
      : "Waiting to send. It's only on this device until you have signal." }));
    $("exp-edit").hidden = false;
    $("exp-foot").classList.add("two");
    const then = (fn) => () => { $("expense-sheet").close(); fn(); load(); };
    $("exp-delete").onclick = then(() => offline.drop(slug, e.client_id));
    $("exp-edit").onclick = then(() => offline.mark(slug, e.client_id, undefined));
    return openSheet("expense-sheet");
  }
  // A payment is undone by deleting it, not edited.
  $("exp-edit").hidden = payment;
  $("exp-edit").parentElement.classList.toggle("two", !payment);
  $("exp-edit").onclick = () => {
    $("expense-sheet").close();
    startEdit(e);
  };
  $("exp-delete").onclick = async () => {
    $("expense-sheet").close();
    await act(() => call("DELETE", `${base}/expenses/${e.id}`));
    toast(`Deleted ${payment ? "payment" : e.description}`, "Undo", () => act(() => {
      const a = data.activity.find((x) => x.expense_id === e.id);
      return call("POST", `${base}/activity/${a.id}/undo`);
    }));
  };
  openSheet("expense-sheet");
}

function buildMemberInputs() {
  $("equal-box").replaceChildren(...data.members.map((m) =>
    el("label", {}, el("input", { type: "checkbox", value: m.id, checked: true }), el("span", {}, avatar(m.name), m.id === identity.me ? "You" : m.name))));
  $("exact-box").replaceChildren(...data.members.map((m) =>
    el("div", { className: "exact-row" },
      el("span", { textContent: m.name }),
      el("input", { type: "text", inputMode: "decimal", placeholder: "0", className: "exact", name: String(m.id) }))));
  $("shares-rows").replaceChildren(...data.members.map((m) => {
    const key = (by, ic, what) => {
      const b = el("button", { type: "button", className: "icon-btn sm" }, icon(ic));
      b.setAttribute("aria-label", `${what} for ${m.name}`);
      b.onclick = () => { weights[m.id] = Math.min(100, Math.max(0, weights[m.id] + by)); showShares(); };
      return b;
    };
    const count = el("output", {}), gets = el("span", { className: "gets" });
    count.dataset.id = gets.dataset.id = m.id;
    return el("div", { className: "exact-row" }, el("span", { textContent: m.name }), gets,
      el("div", { className: "stepper" }, key(-1, "minus", "One share less"), count, key(1, "plus", "One share more")));
  }));
  setWeights(() => 1);
}

// Split by shares: how many each person has. The server does the same sum, so what you see here is what's saved.
let weights = {};
function setWeights(of) {
  weights = Object.fromEntries(data.members.map((m) => [m.id, of(m.id)]));
  showShares();
}
function showShares() {
  const gets = splitShares(toPaise($("amount").value) || 0, data.members.map((m) => m.id), weights);
  $("shares-rows").querySelectorAll("output").forEach((o) => (o.textContent = weights[o.dataset.id]));
  $("shares-rows").querySelectorAll(".gets").forEach((s) => (s.textContent = gets[s.dataset.id] ? rupees(gets[s.dataset.id]) : ""));
}
$("amount").addEventListener("input", showShares);

function showSplitType() {
  $("equal-box").hidden = splitType() !== "equal";
  $("exact-box").hidden = splitType() !== "exact";
  $("shares-box").hidden = splitType() !== "shares";
}
document.querySelectorAll("input[name=split]").forEach((r) => (r.onchange = showSplitType));

function startEdit(e) {
  editing = { id: e.id, version: e.version, paidBy: e.paid_by, description: e.description };
  $("form-payer").textContent = `Paid by ${e.paid_by === identity.me ? "you" : nameOf(e.paid_by)}`;
  $("desc").value = e.description;
  $("amount").value = plainAmount(e.amount_paise);
  document.querySelectorAll("input[name=cat]").forEach((r) => (r.checked = r.value === e.category));
  const ids = Object.keys(e.shares).map(Number);
  const amounts = Object.values(e.shares);
  const isEqual = Math.max(...amounts) - Math.min(...amounts) <= 1;
  const byShares = Object.keys(e.weights).length > 0;
  document.querySelector(`input[name=split][value=${byShares ? "shares" : isEqual ? "equal" : "exact"}]`).checked = true;
  setWeights((id) => (byShares ? e.weights[id] || 0 : ids.includes(id) ? 1 : 0));
  $("equal-box").querySelectorAll("input").forEach((c) => (c.checked = ids.includes(Number(c.value))));
  $("exact-box").querySelectorAll("input").forEach((i) => (i.value = e.shares[i.name] ? plainAmount(e.shares[i.name]) : ""));
  showSplitType();
  $("form-title").textContent = "Edit expense";
  $("save").textContent = "Save changes";
  $("form-error").textContent = "";
  openSheet("form-sheet");
}

function resetForm() {
  editing = null;
  $("expense-form").reset();
  $("form-payer").textContent = "Paid by you";
  $("equal-box").querySelectorAll("input").forEach((c) => (c.checked = true));
  setWeights(() => 1);
  showSplitType();
  $("form-title").textContent = "Add expense";
  $("save").textContent = "Add expense";
  $("form-error").textContent = "";
}

$("fab").onclick = () => {
  resetForm();
  openSheet("form-sheet");
  $("amount").focus();
};
// Desktop shortcut: N adds an expense, unless you're typing or a sheet is open.
document.addEventListener("keydown", (ev) => {
  if (ev.key.toLowerCase() !== "n" || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.target.closest("input, textarea, select") || document.querySelector("dialog[open]") || $("fab").hidden || data.ended) return;
  ev.preventDefault();
  $("fab").click();
});

// A new expense, kept on this device when there's no signal. Its id makes a second send harmless.
async function addOrKeep(body) {
  const item = { ...body, client_id: offline.newId(), added_at: Math.floor(Date.now() / 1000) };
  try {
    await call("POST", `${base}/expenses`, item);
  } catch (err) {
    if (err.status || data.group) throw err;
    try { offline.add(slug, item); } catch { throw err; } // this browser keeps nothing: say it wasn't added
  }
}

$("expense-form").onsubmit = async (ev) => {
  ev.preventDefault();
  const error = $("form-error");
  error.textContent = "";
  const amount = toPaise($("amount").value);
  if (!amount) {
    error.textContent = "Enter a valid amount, like 1200 or 99.50.";
    return;
  }
  const body = {
    // Left empty: "Expense #N" (counting deleted ones, so numbers don't repeat), or the old name when editing.
    description: $("desc").value.trim() || (editing ? editing.description : `Expense #${data.expenses.filter((x) => x.kind === "expense").length + 1}`),
    amount_paise: amount,
    // New expenses are paid by you; editing keeps whoever paid.
    paid_by: editing ? editing.paidBy : identity.me,
    split: splitType(),
    category: data.trip ? document.querySelector("input[name=cat]:checked")?.value || null : null,
  };
  if (body.split === "equal") {
    body.participants = [...$("equal-box").querySelectorAll("input:checked")].map((c) => Number(c.value));
    if (!body.participants.length) {
      error.textContent = "Pick at least one person.";
      return;
    }
  } else if (body.split === "shares") {
    body.weights = weights;
    if (!Object.values(weights).some(Boolean)) {
      error.textContent = "Give at least one person a share.";
      return;
    }
  } else {
    body.shares = {};
    for (const i of $("exact-box").querySelectorAll("input")) {
      if (!i.value.trim()) continue;
      const p = toPaise(i.value);
      if (p === null) {
        error.textContent = "Exact amounts must be numbers.";
        return;
      }
      body.shares[i.name] = p;
    }
    const sum = Object.values(body.shares).reduce((a, b) => a + b, 0);
    if (sum !== amount) {
      error.textContent = `Exact amounts add up to ${rupees(sum)}, not ${rupees(amount)}.`;
      return;
    }
  }
  $("save").disabled = true;
  try {
    const wasEditing = editing;
    if (editing) await call("PUT", `${base}/expenses/${editing.id}`, { ...body, version: editing.version });
    else await addOrKeep(body);
    $("form-sheet").close();
    resetForm();
    await load();
    toast(wasEditing ? "Changes saved" : noSignal ? `Kept ${body.description}. It's sent once you have signal` : `Added ${body.description}`);
  } catch (err) {
    error.textContent = err.message;
  } finally {
    $("save").disabled = false;
  }
};

async function act(fn) {
  try {
    await fn();
  } catch (err) {
    alert(err.message);
  }
  await load();
}

// ---------- activity ----------

const ACTIONS = {
  created: "Tab opened",
  added: "Added",
  edited: "Edited",
  deleted: "Deleted",
  restored: "Restored",
  member_added: "Member added:",
  member_removed: "Member removed:",
  member_renamed: "Name changed:",
  member_left: "Left the group:",
  upi_set: "UPI ID updated for",
  renamed: "Renamed to",
  owner_changed: "Owner is now",
  group_deleted: "Group deleted:",
  group_restored: "Group restored:",
};

const dayOf = (t) => {
  const d = new Date(t * 1000), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" });
};

function renderActivity() {
  let day;
  $("activity").replaceChildren(...data.activity.flatMap((a) => {
    const d = a.details, e = data.expenses.find((x) => x.id === a.expense_id), payment = e?.kind === "payment", added = a.action === "added";
    // A payment's description already says it all: "Neha paid Riya · UPI".
    const title = added && payment ? d.description : a.action === "created" ? ACTIONS.created : `${ACTIONS[a.action] || a.action} ${d.description || d.name || ""}`;
    let undo = null;
    // Only the latest change to each expense can be undone; the server checks this too. A new expense is deleted from its own page.
    if (a.expense_id && !(added && !payment) && data.activity.find((x) => x.expense_id === a.expense_id) === a) {
      undo = el("button", { type: "button", className: "btn tiny live-only", textContent: "Undo" });
      undo.onclick = () => act(() => call("POST", `${base}/activity/${a.id}/undo`));
    }
    const [look, ic] = payment ? ["paid", "check"] : a.action === "deleted" ? ["activities", "x"] : a.expense_id ? ["food", "pencil"] : ["stay", "user"];
    const time = new Date(a.created_at * 1000).toLocaleString("en-IN", { hour: "numeric", minute: "2-digit" });
    const row = el("div", { className: "act-row" },
      added && e && !payment ? disc(e) : el("span", { className: `disc ${look}`, "aria-hidden": "true" }, icon(ic)),
      el("span", { className: "grow" }, el("b", { textContent: title }), el("span", { className: "muted", textContent: d.amount_paise ? `${time} · ${rupees(d.amount_paise)}` : time })),
      undo);
    const today = dayOf(a.created_at);
    return today === day ? [row] : [el("p", { className: "day", textContent: (day = today) }), row];
  }));
}

// ---------- admin ----------

function renderAdminMembers() {
  $("admin-members").replaceChildren(...data.members.map((m) => {
    const remove = el("button", { type: "button", className: "btn tiny danger", textContent: "Remove" });
    remove.onclick = async () => {
      const again = data.group ? "They stop seeing this group. You can add them again later." : "They can join again from the link if they need to.";
      if (!(await askConfirm(`Remove ${m.name}?`, again, "Remove"))) return;
      $("admin-error").textContent = "";
      try {
        await (data.group ? call : adminApi)("DELETE", `${base}/members/${m.id}`);
        await load();
      } catch (err) {
        $("admin-error").textContent = err.message;
      }
    };
    const rename = el("button", { type: "button", className: "name-btn", ariaLabel: `Change ${m.name}'s name` }, m.name, icon("pencil"));
    rename.onclick = () => openName(m);
    const editUpi = el("button", { type: "button", className: "btn tiny", textContent: "UPI" });
    editUpi.onclick = () => openUpi(m);
    if (data.group) {
      const owner = el("button", { type: "button", className: "btn tiny", textContent: "Make owner" });
      owner.onclick = async () => {
        if (!(await askConfirm(`Make ${m.name} the owner?`, "They'll run the group: rename it, remove people and delete it. You stay in as a member.", "Make owner"))) return;
        groupAct(() => call("POST", `/api/groups/${slug}/owner`, { member_id: m.id }));
      };
      const sub = m.id === data.admin_id ? "Owner" : m.invited ? "Invited, waiting for them to say yes" : !m.account ? "Not in the group any more" : m.upi_id || "No UPI ID";
      const mine = isAdmin() && m.id !== data.admin_id;
      return el("li", {}, avatar(m.name),
        el("span", { className: "grow" }, el("span", { textContent: m.name }), el("span", { className: "muted", textContent: sub })),
        mine ? el("span", { className: "row" }, m.account ? owner : null, remove) : null);
    }
    return el("li", {},
      avatar(m.name),
      el("span", { className: "grow" }, rename,
        el("span", { className: "muted", textContent: m.upi_id || "No UPI ID" })),
      el("span", { className: "row" }, editUpi, m.id === data.admin_id ? null : remove),
    );
  }));
  if (data.group) loadFriendPicker();
}

// Group changes from its sheet: show the error there, or reload.
async function groupAct(fn) {
  $("admin-error").textContent = "";
  try {
    await fn();
    await load();
  } catch (err) {
    $("admin-error").textContent = err.message;
  }
}

// Groups add people through the popup: your friends by name, or anyone by email.
function loadFriendPicker() {
  for (const id of ["new-member", "new-member-upi"]) $(id).hidden = true;
  $("leave-group").hidden = false;
  $("delete-split").textContent = "Delete this group";
  $("delete-split").hidden = !isAdmin();
  $("rename-form").hidden = !isAdmin();
  if (document.activeElement !== $("group-rename")) $("group-rename").value = data.name;
  $("add-member").replaceChildren(icon("userplus"), "Add people");
}

async function addToGroup(list) {
  const failed = [];
  for (const p of list) {
    await call("POST", `/api/groups/${slug}/members`, p.email ? { email: p.email } : { friend_id: p.friend_id })
      .catch((err) => failed.push(err.message));
  }
  await load();
  $("admin-error").textContent = failed.join(" ");
}

$("add-member").onclick = async () => {
  $("admin-error").textContent = "";
  try {
    if (data.group) {
      const { friends } = await authed("GET", "/api/friends").catch(() => ({ friends: [] }));
      return pickPeople({ friends, taken: new Set(data.members.map((m) => m.name)), onDone: addToGroup });
    }
    await adminApi("POST", `${base}/members`, {
      name: $("new-member").value.trim(),
      upi_id: $("new-member-upi").value.trim() || null,
    });
    $("new-member").value = "";
    $("new-member-upi").value = "";
    await load();
  } catch (err) {
    $("admin-error").textContent = err.message;
  }
};

$("rename-form").onsubmit = (ev) => {
  ev.preventDefault();
  groupAct(() => call("PATCH", `/api/groups/${slug}`, { name: $("group-rename").value.trim() }));
};

$("leave-group").onclick = async () => {
  if (!(await askConfirm("Leave this group?", "You'll stop seeing it. Your name stays on past expenses so everyone's balances still add up.", "Leave"))) return;
  $("admin-error").textContent = "";
  try {
    await call("POST", `/api/groups/${slug}/leave`);
    location.href = "/dashboard";
  } catch (err) {
    $("admin-error").textContent = err.message;
  }
};

$("ended-restore").onclick = () => act(() => call("POST", `/api/groups/${slug}/restore`));

$("delete-split").onclick = async () => {
  if (data.group) { // typing the name makes sure it's this group, on purpose
    const typed = prompt(`Type the group's name to delete it for everyone:\n${data.name}`);
    if (typed === null) return;
    if (typed.trim() !== data.name) return ($("admin-error").textContent = "That's not the group's name, so nothing was deleted.");
    $("admin-sheet").close();
    return act(() => call("DELETE", base));
  }
  const what = "tab";
  if (!(await askConfirm(`Delete this ${what}?`, "It's deleted for everyone, with all its expenses and payments. This can't be undone.", `Delete ${what}`))) return;
  try {
    await adminApi("DELETE", base);
    location.href = data.group ? "/dashboard" : "/";
  } catch (err) {
    $("admin-error").textContent = err.message;
  }
};

// ---------- share ----------

$("link-text").textContent = (ORIGIN + location.pathname).replace(/^https?:\/\/(www\.)?/, "");
$("copy-link").onclick = (ev) => copyText(ORIGIN + location.pathname, ev.currentTarget);
$("send-link").hidden = !navigator.share;
$("send-link").onclick = () => navigator.share({ title: document.title, url: ORIGIN + location.pathname }).catch(() => {}); // closed without sending

// Shorten text with … until it fits in maxWidth.
function fit(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  while (text && ctx.measureText(text + "…").width > maxWidth) text = text.slice(0, -1);
  return text + "…";
}

// The tab's receipt, drawn on a canvas: the page's own paper, fonts and colours, zigzag torn edges top and bottom.
// body(pen) prints the middle; the top (the tab, what was spent) and the barcode at the bottom are always the same.
async function receiptCanvas(line, body) {
  const css = getComputedStyle(document.documentElement), v = (n) => css.getPropertyValue(n).trim();
  const C = { bg: v("--bg"), paper: v("--paper"), ink: v("--paper-ink"), muted: v("--paper-2"), rule: v("--rule"), pos: v("--pos-p"), neg: v("--neg-p") };
  const MONO = v("--mono"), DISPLAY = v("--display");
  await Promise.all([`400 14px ${MONO}`, `800 26px ${DISPLAY}`].map((f) => document.fonts.load(f)));
  const logo = await new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null); // no logo, just the word
    img.src = "/static/logo.svg";
  });
  const total = liveExpenses().reduce((a, e) => a + e.amount_paise, 0);
  const code = location.pathname.split("/").pop(); // the tab's random ID, as in its link
  const created = new Date(data.created_at * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

  const W = 576, M = 32, X0 = M, X1 = W - M, P = 32, L = X0 + P, R = X1 - P, T = 16, D = 9; // 512 wide paper: 32 teeth of 16px

  // Drawn twice: once to measure the height, once for real.
  const draw = (ctx, H) => {
    const font = (size, weight = 400, family = MONO) => (ctx.font = `${weight} ${size}px ${family}`);
    const text = (str, x, y, color, size = 14, weight = 400, align = "left", family = MONO) => {
      font(size, weight, family);
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(str, x, y);
      return ctx.measureText(str).width;
    };
    // One receipt line: label on the left (shortened to fit), value on the right.
    const row = (left, right, lc = C.ink, rc = lc, size = 14, gap = 23, mine = false) => {
      if (mine) { // your own line, tinted like on the tab
        ctx.save(); ctx.globalAlpha = 0.16; ctx.fillStyle = C.pos;
        ctx.fillRect(L - 10, y + 7, R - L + 20, 23);
        ctx.restore();
      }
      y += gap;
      const w = text(right, R, y, rc, size, 400, "right");
      font(size);
      text(fit(ctx, left, R - L - w - 16), L, y, lc, size);
      return w;
    };
    const rule = () => {
      y += 18;
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(L, y + 0.5); ctx.lineTo(R, y + 0.5); ctx.stroke();
      ctx.setLineDash([]);
      y += 4;
    };
    const label = (str) => { y += 24; text(str, L, y, C.muted, 12); y -= 2; };

    // the table, then the paper with zigzag torn edges and a soft shadow
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath();
    ctx.moveTo(X0, M + D);
    for (let x = X0; x < X1; x += T) { ctx.lineTo(x + T / 2, M); ctx.lineTo(x + T, M + D); }
    ctx.lineTo(X1, H - M - D);
    for (let x = X1; x > X0; x -= T) { ctx.lineTo(x - T / 2, H - M); ctx.lineTo(x - T, H - M - D); }
    ctx.closePath();
    ctx.save();
    ctx.shadowColor = "rgb(0 0 0 / .35)"; ctx.shadowBlur = 32; ctx.shadowOffsetY = 14;
    ctx.fillStyle = C.paper; ctx.fill();
    ctx.restore();
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1; ctx.stroke();

    // quitz, centred, with its mark and line
    let y = M + D + 44;
    font(28, 800, DISPLAY);
    const word = ctx.measureText("quitz").width, mark = logo ? 28 + 10 : 0;
    const bx = W / 2 - (mark + word) / 2;
    if (logo) ctx.drawImage(logo, bx, y - 24, 28, 28);
    text("quitz", bx + mark, y, C.ink, 28, 800, "left", DISPLAY);
    y += 24;
    text(line, W / 2, y, C.muted, 12, 400, "center");

    rule();
    row("No.", `#${code}`, C.muted, C.ink);
    if (data.trip) row("Trip", `${data.name} · ${tripDates(data.trip.starts_on, data.trip.ends_on)}`, C.muted, C.ink);
    row("Created", created, C.muted, C.ink);
    row("People", String(data.members.length), C.muted, C.ink);

    rule();
    row("Spent", rupees(total), C.ink, C.ink, 17, 28);

    rule();
    body({ C, row, rule, label });

    // the stamp: green when everyone's square, red while money is still owed
    y += 54;
    const owing = data.settlement.length > 0, stamp = owing ? "SETTLE UP" : "ALL SQUARE", sc = owing ? C.neg : C.pos;
    ctx.save();
    ctx.translate(W / 2, y);
    ctx.rotate(-9 * Math.PI / 180);
    font(22, 800, DISPLAY);
    const sw = ctx.measureText(stamp).width + 32;
    ctx.strokeStyle = sc; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(-sw / 2, -22, sw, 40, 7); ctx.stroke();
    text(stamp, 0, 6, sc, 22, 800, "center", DISPLAY);
    ctx.restore();
    y += 28;

    rule();
    // A barcode made from the tab's code: decoration only, the same bars every time for the same tab.
    y += 12;
    let seed = [...code].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
    ctx.fillStyle = C.ink;
    for (let x = W / 2 - 120; x < W / 2 + 118;) {
      const bw = 1 + Math.floor(rnd() * 3);
      ctx.fillRect(x, y, bw, 46);
      x += bw + 1 + Math.floor(rnd() * 3);
    }
    y += 46 + 18;
    text(`* ${code} *`, W / 2, y, C.muted, 11, 400, "center");
    y += 28;
    text("Thank you for splitting with quitz", W / 2, y, C.ink, 13, 400, "center");
    y += 19;
    text("quitz.tech", W / 2, y, C.muted, 11, 400, "center");
    return y + 34 + D + M;
  };
  const H = draw(el("canvas").getContext("2d"), 0);
  const canvas = el("canvas", { width: W * 2, height: H * 2 }); // 2x, sharp on phones
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  draw(ctx, H);
  return canvas;
}

async function saveImage(button, make, suffix) {
  button.disabled = true;
  try {
    const canvas = await make();
    await saveFile(await new Promise((resolve) => canvas.toBlob(resolve, "image/png")), "png", "image/png", suffix);
  } catch (err) {
    alert(`Couldn't make the image: ${err.message || err}`);
  } finally {
    button.disabled = false;
  }
}

$("download-png").onclick = (ev) => saveImage(ev.currentTarget, () => receiptCanvas("Split it. Settle it. Call it quits.", ({ C, row, rule, label }) => {
  const payments = data.expenses.filter((e) => !e.deleted && e.kind === "payment").reverse();
  label(data.settlement.length ? "SETTLE UP" : "NOBODY OWES ANYTHING");
  for (const p of data.settlement) {
    row(`${nameOf(p.from)} pays ${nameOf(p.to)}`, rupees(p.amount_paise), C.ink, C.ink, 14, 23, p.from === identity.me || p.to === identity.me);
  }
  // money already handed over, with how it was paid on the right
  if (!payments.length) return;
  rule();
  label("TRANSFERS");
  for (const p of payments) {
    row(`${nameOf(p.paid_by)} paid ${nameOf(Number(Object.keys(p.shares)[0]))}`, `${rupees(p.amount_paise)} · ${payMethod(p)}`, C.ink, C.muted);
  }
}));

// ---------- trip recap ----------

// Where the money went: by category (biggest first), by day (oldest first) and the biggest expense.
// Expenses carry the time they were added, not a date of their own, so that is the day they count under.
function recapOf() {
  const all = liveExpenses().reverse(), sum = (list) => list.reduce((t, e) => t + e.amount_paise, 0);
  const cats = CATS.map(([k, name]) => [name, sum(all.filter((e) => (e.category || "other") === k))]).filter(([, p]) => p).sort((a, b) => b[1] - a[1]);
  const first = calDay(data.trip.starts_on), after = calDay(data.trip.ends_on);
  after.setDate(after.getDate() + 1);
  const days = new Map();
  for (const e of all) {
    const d = new Date(e.created_at * 1000);
    const day = d < first ? "Before the trip" : d >= after ? "After the trip" : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    days.set(day, [...(days.get(day) || []), e]);
  }
  return { total: sum(all), cats, days: [...days].map(([day, list]) => [day, sum(list), list]), count: all.length,
    biggest: all.reduce((a, e) => (e.amount_paise > a.amount_paise ? e : a)) };
}

const recapCanvas = () => receiptCanvas("Trip recap", ({ C, row, rule, label }) => {
  const r = recapOf();
  label("WHERE IT WENT");
  for (const [name, paise] of r.cats) row(name, `${rupees(paise)} · ${Math.round((100 * paise) / r.total)}%`);
  rule();
  label("DAY BY DAY");
  for (const [day, paise, list] of r.days) {
    row(day, rupees(paise), C.ink, C.ink, 14, 28);
    if (r.count <= 60) for (const e of list) row(`  ${e.description} · ${nameOf(e.paid_by)}`, rupees(e.amount_paise), C.muted); // more than that and it's a CSV
  }
  rule();
  label("BIGGEST EXPENSE");
  row(`${r.biggest.description} · ${nameOf(r.biggest.paid_by)} paid`, rupees(r.biggest.amount_paise));
});

$("recap-card").onclick = async () => {
  $("recap-body").replaceChildren(await recapCanvas());
  openSheet("recap-sheet");
};
$("recap-save").onclick = (ev) => saveImage(ev.currentTarget, async () => $("recap-body").firstElementChild, " recap");

async function saveFile(blob, ext, type, suffix = "") {
  const file = new File([blob], `${data.name.replace(/[^\w -]/g, "").trim() || "quitz"}${suffix}.${ext}`, { type });
  // Phones get the share sheet (straight to WhatsApp). Laptops download, even where they could share (macOS).
  if (IS_PHONE && navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title: data.name }).catch(() => {});
  } else {
    const a = el("a", { href: URL.createObjectURL(file), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}

// One row per expense and payment with everyone's share, then the final balances.
$("download-csv").onclick = () => {
  // Names come from anyone with the link: quote them, and defuse spreadsheet formulas (=, +, -, @).
  const text = (v) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const amount = (p) => (p < 0 ? "-" : "") + plainAmount(Math.abs(p));
  const cat = (e) => (data.trip ? [text(e.kind === "expense" ? catOf(e)[1] : "")] : []); // trips get a Category column
  const rows = [["Date", "Type", ...(data.trip ? ["Category"] : []), "Description", "Paid by", "Amount (₹)", ...data.members.map((m) => m.name)].map(text)];
  for (const e of data.expenses.filter((x) => !x.deleted).reverse()) {
    rows.push([
      text(new Date(e.created_at * 1000).toLocaleString("en-IN")), text(e.kind), ...cat(e), text(e.description), text(nameOf(e.paid_by)),
      amount(e.amount_paise), ...data.members.map((m) => (e.shares[m.id] ? amount(e.shares[m.id]) : "")),
    ]);
  }
  rows.push([], [text("Balance (+ gets back, - owes)"), "", "", "", "", ...cat({}).map(() => ""), ...data.members.map((m) => amount(data.balances[m.id] || 0))]);
  // BOM so Excel reads ₹ and non-English names as UTF-8.
  saveFile(new Blob(["﻿" + rows.map((r) => r.join(",")).join("\r\n")], { type: "text/csv" }), "csv", "text/csv");
};

$("ended-png").onclick = $("download-png").onclick;
$("ended-csv").onclick = $("download-csv").onclick;

// Opening a tab signed in ties it to your account: tabs you made, opened from a link, or had from before.
load().then(() => data && claim());
// ponytail: 15s polling for "live" updates, switch to SSE if it ever feels laggy
setInterval(() => { if (!document.hidden && data) load(); }, 15000);
window.addEventListener("online", load); // signal's back: send what's waiting now, not at the next poll

// The page itself without signal (sw.js). The first visit loaded before the worker was there, so hand it what this page used.
navigator.serviceWorker?.register("/sw.js").then(async () => {
  const kept = await caches.open("quitz-1");
  if (await kept.match("/g/")) return;
  const used = performance.getEntriesByType("resource").map((r) => new URL(r.name)).filter((u) => u.origin === location.origin && u.pathname.startsWith("/static/"));
  await Promise.all([...new Set(used.map((u) => u.pathname))].map((p) => kept.add(p)));
  await kept.put("/g/", await fetch(location.pathname));
}).catch(() => {}); // not over https, or switched off: everything else still works

// The join code in Share: "K7M 4QX", typed in the app. Only the admin sees the switch, and the code while it's off
function renderCode() {
  const on = data.code_on && !data.ended;
  $("link-box").hidden = data.private; // people are added to a trip or group, so it has no link to send and no code
  $("code-card").hidden = !data.code || data.group || !!data.trip || (!on && !isAdmin());
  if ($("code-card").hidden) return;
  $("code-text").replaceChildren(...[...data.code].map((ch) => el("i", { textContent: ch })));
  $("code-text").setAttribute("aria-label", [...data.code].join(" "));
  $("code-card").classList.toggle("off", !on);
  $("code-sub").textContent = data.ended ? "This tab has closed" : !on ? "Switched off: only the link opens this tab" : "Type it in the app, under Join with code";
  $("copy-code").hidden = !on;
  $("code-switch-row").hidden = !isAdmin() || data.ended;
  $("code-switch").checked = data.code_on;
}
$("copy-code").onclick = (ev) => copyText(data.code, ev.currentTarget);
$("code-switch").onchange = async (ev) => {
  try {
    await adminApi("PUT", `${base}/code`, { on: ev.target.checked });
    await load();
  } catch {
    ev.target.checked = !ev.target.checked;
  }
};
