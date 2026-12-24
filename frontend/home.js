const $ = (id) => document.getElementById(id);

// Home. Signed out: the tabs this browser opened, with who you are in each, so this list is the account.
// Signed in: your account's groups and tabs, the same on every device.

function savedSlugs() {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith("quitz:")).map((k) => k.slice(6));
  } catch {
    return [];
  }
}

const listNames = (names) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", "));
const hoursLeft = (t) => Math.max(0, Math.round((t - Date.now() / 1000) / 3600));

// One group or tab, as a card: a coloured, torn-off top with its name and time left, then where you stand and who's in it.
function row({ slug, name, group, ended, hours, people, members, balance }) {
  const left = group ? (ended ? "deleted" : "group") : ended ? "closed" : hours >= 48 ? `${Math.round(hours / 24)} days left` : `${hours}h left`;
  const stand = el("span", { className: "stand" },
    el("small", { textContent: balance == null ? "Not picked yet" : balance > 0 ? "You get back" : balance < 0 ? "You owe" : "You're all settled" }),
    el("b", { className: balance > 0 ? "pos" : balance < 0 ? "neg" : "", textContent: balance == null ? "Who are you?" : rupees(Math.abs(balance)) }));
  return el("a", { className: `item${ended ? " closed" : ""}`, href: `/g/${slug}` },
    el("span", { className: `item-top ${tint(slug)}` }, el("span", { className: "name", textContent: name }), el("span", { className: "sub", textContent: people }), el("span", { className: "left", textContent: left })),
    el("span", { className: "item-body" }, stand, el("span", { className: "faces", "aria-hidden": "true" }, ...members.slice(0, 3).map((n) => avatar(n)), ...(members.length > 3 ? [el("span", { className: "avatar more", textContent: `+${members.length - 3}` })] : []))));
}

function show(rows, empty, box = "list", count = "n-list") {
  $(count).textContent = rows.length || "";
  $(box).replaceChildren(rows.length ? el("div", { className: "cards" }, ...rows, ...(document.body.classList.contains("landing") ? [el("a", { className: "item new", href: "/new" }, icon("plus"), "Open another tab")] : [])) : el("div", { className: "empty" },
    el("span", { className: "sq-ic" }, icon("receipt")), el("h3", { textContent: empty[0] }), el("p", { textContent: empty[1] })));
}

// ---------- signed out: this browser's tabs ----------

async function localTabs() {
  const tabs = (await Promise.all(savedSlugs().map((slug) =>
    api("GET", `/api/splits/${encodeURIComponent(slug)}`).then((t) => ({ slug, t })).catch((err) => {
      // gone for good: forget it too, unless expenses added offline never made it (its page still shows those)
      if (err.status === 404) try {
        if (!localStorage.getItem(`offline:queue:${slug}`)) for (const k of [`quitz:${slug}`, `offline:tab:${slug}`]) localStorage.removeItem(k);
      } catch {}
      return null;
    })))).filter(Boolean);
  return tabs.map(({ slug, t }) => {
    const me = t.members.find((m) => m.id === loadIdentity(slug).me);
    return row({ slug, name: t.name, ended: t.ended, hours: hoursLeft(t.expires_at),
      members: t.members.map((m) => m.name), people: me ? `You're ${me.name}${me.id === t.admin_id ? " · admin" : ""}` : "Pick your name",
      balance: me ? t.balances[me.id] || 0 : null });
  });
}

// ---------- signed in: your account's ----------

// Tabs this browser opened before you signed in join your account first; tabs opened elsewhere teach it who you are.
// ponytail: a tab that can't be added (someone else's account took that name) is retried on every visit
async function accountTabs() {
  let tabs = await authed("GET", "/api/tabs");
  const linked = new Set(tabs.map((t) => t.slug));
  const claims = savedSlugs().filter((slug) => !linked.has(slug) && loadIdentity(slug).me != null).map((slug) => {
    const { me, token } = loadIdentity(slug);
    return authed("POST", `/api/splits/${encodeURIComponent(slug)}/claim`, { member_id: me }, token ? { "X-Member-Token": token } : {});
  });
  if (claims.length) {
    await Promise.allSettled(claims);
    tabs = await authed("GET", "/api/tabs");
  }
  for (const t of tabs) if (loadIdentity(t.slug).me !== t.me) saveIdentity(t.slug, { me: t.me, token: t.token, adminToken: t.admin_token });
  return tabs;
}

let friendList = []; // for New group

// Signed in, Home is just your groups and tabs.
async function loadAccount() {
  $("list-title").textContent = "Tabs";
  const [groups, tabs] = await Promise.all([authed("GET", "/api/groups"), accountTabs()]);
  const g = groups.map((g) => row({ slug: g.slug, name: g.name, group: true, ended: g.ended, members: g.members, people: `${listNames(g.members)} · ${rupees(g.spent)}`, balance: g.balance }));
  const t = tabs.map((t) => row({ slug: t.slug, name: t.name, ended: t.ended, hours: hoursLeft(t.expires_at), members: t.members, people: `${listNames(t.members)} · ${rupees(t.spent)}`, balance: t.balance }));
  const none = !g.length && !t.length;
  $("groups-sec").hidden = !g.length;
  show(g, [], "groups", "n-groups");
  $("list-title").hidden = none;
  show(t, none ? ["Nothing to split yet", "Tap + to open a tab or start a group. They're kept on your account, on every device."]
    : ["No tabs open", "Tap + to open one for a dinner or a night out."]);
  friendList = (await authed("GET", "/api/friends")).friends;
}

// ---------- new group ----------

function openGroupSheet() {
  $("new-sheet").close();
  $("group-error").textContent = "";
  showPeople([]);
  $("group-sheet").showModal();
  $("group-name").focus();
}
$("open-group").onclick = openGroupSheet;

// The people picked so far, as chips you can take off again.
let people = [];
function showPeople(list) {
  people = list;
  $("group-people").replaceChildren(...people.map((p) => el("span", { className: "chip" }, avatar(p.name), p.name,
    el("button", { type: "button", className: "icon-btn", ariaLabel: `Remove ${p.name}`, onclick: () => showPeople(people.filter((x) => x !== p)) }, icon("x")))));
}
$("group-add-people").onclick = () => pickPeople({ friends: friendList, chosen: people, onDone: showPeople });

$("group-form").onsubmit = async (ev) => {
  ev.preventDefault();
  $("group-error").textContent = "";
  $("group-save").disabled = true;
  try {
    const friend_ids = people.filter((p) => p.friend_id).map((p) => p.friend_id);
    const emails = people.filter((p) => p.email).map((p) => p.email);
    const { slug } = await authed("POST", "/api/groups", { name: $("group-name").value.trim(), friend_ids, emails });
    location.href = `/g/${slug}`;
  } catch (err) {
    $("group-error").textContent = err.status === 422 ? "One of those emails doesn't look right." : err.message;
    $("group-save").disabled = false;
  }
};

// ---------- start ----------

(async () => {
  if (signedIn()) {
    $("bar").hidden = false;
    document.querySelector("main").classList.add("with-bar");
    try {
      await loadAccount();
      if (location.hash === "#new-group") {
        history.replaceState(null, "", "/");
        openGroupSheet();
      }
      return;
    } catch (err) {
      if (err.status !== 401) return ($("error").textContent = err.message);
      remember(false); // the session lapsed: this browser's own list, until you sign in again
      $("bar").hidden = $("groups-sec").hidden = true;
      $("list-title").hidden = false;
      document.querySelector("main").classList.remove("with-bar");
    }
  }
  // Signed out, Home is a plain landing page (no bottom bar), with the tabs this browser opened under it.
  for (const id of ["landing", "landing-more", "landing-graph", "landing-trust", "landing-faq", "landing-groups"]) $(id).hidden = false;
  document.body.classList.add("landing");
  // The ticks and the stamp play once the receipt scrolls into view (on phones it starts below the fold).
  new IntersectionObserver((seen, obs) => {
    if (seen[0].isIntersecting) { $("printer").classList.add("printing"); obs.disconnect(); }
  }, { threshold: 0.4 }).observe($("printer"));
  $("list-title").textContent = "Your tabs";
  const rows = await localTabs();
  $("list-sec").hidden = !rows.length;
  show(rows, []);
})();

// The demo button: a fresh tab filled with a sample trip, opened with admin rights on this device.
document.getElementById("demo-btn")?.addEventListener("click", async (ev) => {
  const b = ev.currentTarget, label = b.lastChild;
  b.disabled = true; label.textContent = "Opening…";
  try {
    const d = await api("POST", "/api/demo");
    saveIdentity(d.slug, { me: d.admin_id, adminToken: d.admin_token });
    location.href = `/g/${d.slug}`;
  } catch (err) {
    b.disabled = false; label.textContent = err.status === 429 ? "Busy, try in a minute" : "Try again";
  }
});

// In-page links (How it works, Questions...) scroll to their section without putting #… in the address bar.
// Smooth scrolling and the header offset come from the CSS (scroll-behavior, scroll-padding-top).
document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener("click", (e) => {
  const target = document.querySelector(a.getAttribute("href"));
  if (!target) return;
  e.preventDefault();
  target.scrollIntoView();
}));

// Accounts aren't open yet: Sign in and Create an account say so, then the note slips away on its own
let soonTimer;
document.querySelectorAll("[data-soon]").forEach((b) => (b.onclick = () => {
  const note = $("soon");
  note.hidden = true;
  void note.offsetWidth; // restart the pop and the countdown on a second click
  note.hidden = false;
  clearTimeout(soonTimer);
  soonTimer = setTimeout(() => (note.hidden = true), 3200);
}));

// Join with a code: the server swaps it for the tab's link. After a wrong code it may want Cloudflare's bot check first
if ($("code-join")) {
  let check = null;
  const msg = (text, bad) => {
    $("code-msg").textContent = text;
    $("code-msg").classList.toggle("bad", !!bad);
  };
  $("join-code").oninput = (ev) => {
    ev.target.value = ev.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 6);
    msg("");
  };
  $("code-join").onsubmit = async (ev) => {
    ev.preventDefault();
    const code = $("join-code").value;
    if (code.length !== 6) return msg("A code is 6 letters and numbers.", true);
    msg("Opening…");
    const res = await fetch("/api/code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, check }) }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    check = null; // a token works once
    if (res?.ok) return location.assign(`/g/${body.slug}`);
    if (res?.status === 428) return botCheck(body.challenge);
    msg(res ? body.detail || "Something went wrong. Try again." : "Couldn't reach quitz. Check your connection.", true);
  };
  async function botCheck(sitekey) {
    msg("One quick check that you're a person…");
    if (!window.turnstile) {
      await new Promise((ok, fail) => document.head.append(Object.assign(document.createElement("script"), {
        src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", onload: ok, onerror: fail,
      }))).catch(() => null);
    }
    if (!window.turnstile) return msg("The check didn't load. Try again in a bit.", true);
    $("code-check").hidden = false;
    $("code-check").replaceChildren();
    window.turnstile.render($("code-check"), {
      sitekey,
      theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
      callback: (token) => {
        check = token;
        $("code-check").hidden = true;
        $("code-join").requestSubmit();
      },
    });
  }
  // The app sends people here with ?code= when the bot check is needed, since it can't show one itself
  const pre = new URLSearchParams(location.search).get("code");
  if (pre) {
    $("code-join").hidden = false;
    $("join-code").value = pre.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 6);
    $("code-join").requestSubmit();
  }
}
