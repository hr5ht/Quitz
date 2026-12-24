const $ = (id) => document.getElementById(id);
const MIN = 2, MAX = 50; // same cap as the server
let people = MIN;
const size = () => people;

// One numbered line per other person on the guest list, kept in step with the headcount. Typed names survive resizing.
const pad = (n) => String(n).padStart(2, "0");
function syncNames() {
  const box = $("members");
  while (box.children.length < size() - 1) {
    const no = box.children.length + 2;
    box.append(el("li", { className: "g-row" }, el("span", { className: "no", textContent: pad(no) }),
      el("input", { type: "text", placeholder: `Person ${no}`, maxLength: 40, className: "m-name", ariaLabel: `Person ${no}'s name` })));
  }
  while (box.children.length > size() - 1) box.lastChild.remove();
  countNames();
}
function countNames() {
  const named = 1 + [...document.querySelectorAll(".m-name")].filter((i) => i.value.trim()).length;
  $("g-count").textContent = `${named} of ${people} named`;
}
function openNames() {
  $("g-you").textContent = $("my-name").value.trim();
  $("names-go").firstChild.textContent = $("protect").checked || isTrip() ? "Next" : "Open tab"; // the password or dates come after
  $("names-error").textContent = "";
  countNames();
  $("names-sheet").showModal();
  (document.querySelector(".m-name:placeholder-shown") || $("names-go")).focus();
}
$("members").oninput = countNames;
// Enter moves down the list; on the last name it opens the tab.
$("members").onkeydown = (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const next = e.target.closest("li").nextElementSibling;
  next ? next.querySelector("input").focus() : $("names-go").click();
};
$("names-close").onclick = $("names-back").onclick = () => $("names-sheet").close();

// The admin password window. It opens on top of the names, so Back lands on them again.
const pwOk = () => $("admin-password").value.length >= 4;
function openPw() {
  $("pw-admin").textContent = $("my-name").value.trim();
  $("pw-go").firstChild.textContent = isTrip() ? "Next" : "Open tab"; // a trip's dates come after
  $("pw-error").textContent = "";
  $("pw-sheet").showModal();
  $("admin-password").focus();
}
$("admin-password").oninput = () => { $("pw-hint").classList.toggle("ok", pwOk()); $("pw-error").textContent = ""; };
$("admin-password").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("pw-go").click(); } };
$("pw-show").onclick = (e) => {
  const show = $("admin-password").type === "password";
  $("admin-password").type = show ? "text" : "password";
  e.currentTarget.textContent = show ? "Hide" : "Show";
  e.currentTarget.setAttribute("aria-pressed", show);
};
$("pw-close").onclick = $("pw-back").onclick = () => $("pw-sheet").close();
for (const d of [$("names-sheet"), $("pw-sheet")]) d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); // the dimmed backdrop

function setSize(n) {
  people = Math.min(MAX, Math.max(MIN, n));
  $("size").textContent = people;
  $("size-down").disabled = people === MIN;
  $("size-up").disabled = people === MAX;
  syncNames();
  preview();
}

// The receipt on the right fills in as you go: your name and the headcount.
$("r-when").textContent = new Date().toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
function preview() {
  $("r-name").textContent = $("my-name").value.trim() || "You";
  $("r-size").textContent = people;
  const trip = isTrip();
  $("r-trip-row").hidden = $("r-dates-row").hidden = !trip;
  $("r-trip").textContent = $("trip-name").value.trim() || "Your trip";
  $("r-dates").textContent = to ? `${tripDates(from, to)} · ${tripDays(from, to)}d` : "Pick the dates";
}
$("my-name").oninput = $("trip-name").oninput = preview;

// Trip or quick tab: asked first, unless the link says which (/new?kind=trip). Trips need an account, so without one it's a quick tab.
let kind = null;
const isTrip = () => kind === "trip";
function setKind(k) {
  kind = k;
  $("kind").hidden = !!k;
  $("create").hidden = $("top-go").hidden = !k; // Open tab sits top right on a computer
  if (!k) return;
  const trip = isTrip();
  $("trip-fields").hidden = !trip;
  $("trip-name").required = trip;
  $("form-eyebrow").textContent = trip ? "New trip" : "Quick tab";
  $("form-title").textContent = trip ? "Open a tab for the trip" : "Open a tab for the group";
  $("form-note").textContent = trip
    ? "No account needed. Open until a week after the last day, read-only for a day, then deleted."
    : "No account needed. Open for 48 hours, read-only for a day, then deleted.";
  preview();
  (trip ? $("trip-name") : $("my-name")).focus();
}
document.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => setKind(b.dataset.kind)));
$("kind-back").onclick = () => setKind(null);

// ---------- the trip's dates: a calendar, last step before the tab opens ----------
// Tap the first day, then the last. Tapping before the first day, or once both are set, starts again.
// Days run from 2 months back (a trip already under way) to a year ahead, and a trip is at most 60 days.
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (s, n) => { const d = calDay(s); d.setDate(d.getDate() + n); return iso(d); };
const TODAY = iso(new Date()), FIRST = addDays(TODAY, -60), LAST = addDays(TODAY, 365 + 59), MAX_DAYS = 60;
let from = TODAY, to = addDays(TODAY, 2), view = calDay(TODAY);
view.setDate(1);

function drawCal() {
  const y = view.getFullYear(), mo = view.getMonth(), days = new Date(y, mo + 1, 0).getDate();
  $("cal-month").textContent = view.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  $("cal-prev").disabled = iso(view) <= FIRST.slice(0, 8) + "01";
  $("cal-next").disabled = iso(new Date(y, mo + 1, 1)) > LAST;
  const cells = Array.from({ length: view.getDay() }, () => el("span"));
  for (let d = 1; d <= days; d++) {
    const day = iso(new Date(y, mo, d));
    const tooLong = !to && day > from && tripDays(from, day) > MAX_DAYS;
    const b = el("button", {
      type: "button", disabled: day < FIRST || day > LAST || tooLong,
      className: [day === TODAY && "today", day === from && "start", day === (to || from) && "end",
        to && day > from && day < to && "in"].filter(Boolean).join(" "),
      ariaLabel: calDay(day).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
      ariaPressed: String(day === from || day === to || (to && day > from && day < to)),
    }, el("span", { textContent: d }));
    b.onclick = () => pickDay(day);
    cells.push(b);
  }
  $("cal-grid").replaceChildren(...cells);
  $("cal-range").textContent = to ? tripDates(from, to) : `${tripDates(from, from)} – pick the last day`;
  $("cal-days").textContent = to ? `${tripDays(from, to)} day${tripDays(from, to) === 1 ? "" : "s"}` : "";
  $("dates-go").disabled = !to;
  preview();
}
function pickDay(day) {
  if (to || day < from) [from, to] = [day, null]; // start again
  else to = day; // the last day; the first day again makes it a one-day trip
  $("dates-error").textContent = "";
  drawCal();
}
$("cal-prev").onclick = () => { view.setMonth(view.getMonth() - 1); drawCal(); };
$("cal-next").onclick = () => { view.setMonth(view.getMonth() + 1); drawCal(); };
function openDates() {
  $("dates-error").textContent = "";
  view = calDay(from);
  view.setDate(1);
  drawCal();
  $("dates-sheet").showModal();
  $("cal-grid").querySelector(".start, .today, button:not(:disabled)")?.focus();
}
$("dates-close").onclick = $("dates-back").onclick = () => $("dates-sheet").close();
$("dates-sheet").addEventListener("click", (e) => { if (e.target === $("dates-sheet")) $("dates-sheet").close(); });
function tripError() {
  if (!to) return "Tap the last day of the trip.";
  if (tripDays(from, to) > MAX_DAYS) return "A trip can be up to 60 days long.";
  return "";
}
$("size-down").onclick = () => setSize(people - 1);
$("size-up").onclick = () => setSize(people + 1);
$("add-names").onchange = (e) => {
  $("names-sub").textContent = e.target.checked ? "You'll type them after you tap Open tab" : "Or everyone adds themselves from the link";
};
function showProtect() {
  const on = $("protect").checked;
  $("protect-sub").textContent = on ? "Everyone signs in with their own password" : "Off: anyone can pick any name";
  preview();
}
$("protect").onchange = showProtect;
$("my-name").value = new URLSearchParams(location.search).get("name") || ""; // from a /new?name= link
showProtect();
setSize(MIN);
const asked = new URLSearchParams(location.search).get("kind");
$("kind-back").hidden = !signedIn();
setKind(!signedIn() ? "quick" : ["trip", "quick"].includes(asked) ? asked : null);

$("create").onsubmit = async (e) => {
  e.preventDefault();
  // "Add names now" and "Password protect" each ask in their own window first; the last window's button opens the tab.
  // A trip's dates come last of all. Each window's button moves on to the next one.
  const go = e.submitter, protect = $("protect").checked, later = (...btns) => btns.some((b) => go === $(b));
  const error = $("dates-sheet").open ? $("dates-error") : $("pw-sheet").open ? $("pw-error") : $("names-sheet").open ? $("names-error") : $("error");
  $("error").textContent = $("names-error").textContent = $("pw-error").textContent = $("dates-error").textContent = "";
  if ($("add-names").checked && !later("names-go", "pw-go", "dates-go")) return openNames();
  if (protect && !later("pw-go", "dates-go")) return openPw();
  if (protect && !pwOk()) { error.textContent = "Use at least 4 characters."; $("admin-password").focus(); return; }
  if (isTrip() && go !== $("dates-go")) return openDates();
  if (isTrip() && tripError()) return (error.textContent = tripError());
  // You go first: the server makes the first member the admin. Anyone left out joins from the link.
  const others = $("add-names").checked ? [...document.querySelectorAll(".m-name")].map((i) => i.value.trim()).filter(Boolean) : [];
  const button = go;
  button.disabled = true;
  try {
    const { slug, admin_token, admin_id } = await api("POST", "/api/splits", {
      members: [{ name: $("my-name").value.trim() }, ...others.map((name) => ({ name }))],
      size: size(),
      admin_password: protect ? $("admin-password").value : null,
      website: $("website").value,
      name: isTrip() ? $("trip-name").value.trim() : "Quick Tab",
      trip: isTrip() ? {
        starts_on: from, ends_on: to,
      } : null,
    });
    // No passwords: this device opens the split as you. Protected: you sign in with your password like everyone.
    if (!protect) saveIdentity(slug, { me: admin_id, adminToken: admin_token });
    const share = `${ORIGIN}/g/${slug}`;
    $("share-link").textContent = share;
    $("created-note").textContent = protect
      ? "Everyone opens the same link, picks their name and creates a password. Yours asks for the one you just set."
      : "Everyone opens the same link and picks their name.";
    $("copy-share").onclick = (ev) => copyText(share, ev.currentTarget);
    $("open-tab").href = share;
    // The phone's share sheet (WhatsApp, Telegram…). Without one, as on most laptops: WhatsApp Web.
    $("share").onclick = async () => {
      const text = isTrip() ? `Add what you pay on ${$("trip-name").value.trim()} to quitz, we'll settle up with UPI.`
        : "Add what you paid on quitz, we'll settle up with UPI.";
      if (navigator.share) {
        try { await navigator.share({ title: "quitz", text, url: share }); } catch { /* closed the sheet */ }
      } else {
        window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${share}`)}`, "_blank", "noopener");
      }
    };
    $("dates-sheet").close();
    $("pw-sheet").close();
    $("names-sheet").close();
    $("create").hidden = $("top-go").hidden = true;
    $("created").hidden = false;
    $("slip").classList.add("opened"); // stamp the receipt
  } catch (err) {
    error.textContent = err.message;
    button.disabled = false;
  }
};
