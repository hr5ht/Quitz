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
  $("names-go").firstChild.textContent = $("protect").checked ? "Next" : "Open tab"; // the password comes after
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

// The receipt on the right fills in as you go: your name, the headcount as seats, and how people join.
function preview() {
  const name = $("my-name").value.trim();
  $("r-name").textContent = name || "You";
  $("r-size").textContent = people;
  $("r-join").textContent = $("protect").checked ? "Name + password" : "Pick a name";
  const seats = $("r-seats"), shown = Math.min(people, 12);
  if (seats.dataset.n != people) { // rebuild only when the headcount changes, so typing doesn't replay the pop-in
    seats.dataset.n = people;
    seats.replaceChildren(
      el("span", { className: "seat you" }),
      ...Array.from({ length: shown - 1 }, () => el("span", { className: "seat" })),
      ...(people > shown ? [el("span", { className: "seat more", textContent: `+${people - shown}` })] : []),
    );
  }
  seats.firstChild.textContent = name ? initials(name) : "You";
}
$("my-name").oninput = preview;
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

$("create").onsubmit = async (e) => {
  e.preventDefault();
  // "Add names now" and "Password protect" each ask in their own window first; the last window's button opens the tab.
  const go = e.submitter, protect = $("protect").checked;
  if ($("add-names").checked && go !== $("names-go") && go !== $("pw-go")) return openNames();
  if (protect && go !== $("pw-go")) return openPw();
  const error = $("pw-sheet").open ? $("pw-error") : $("names-sheet").open ? $("names-error") : $("error");
  $("error").textContent = $("names-error").textContent = $("pw-error").textContent = "";
  if (protect && !pwOk()) { error.textContent = "Use at least 4 characters."; $("admin-password").focus(); return; }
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
      name: "Quick Tab",
    });
    // No passwords: this device opens the split as you. Protected: you sign in with your password like everyone.
    if (!protect) saveIdentity(slug, { me: admin_id, adminToken: admin_token });
    const share = `${location.origin}/g/${slug}`;
    $("share-link").textContent = share;
    $("created-note").textContent = protect
      ? "Everyone opens the same link, picks their name and creates a password. Yours asks for the one you just set."
      : "Everyone opens the same link and picks their name.";
    $("copy-share").onclick = (ev) => copyText(share, ev.currentTarget);
    $("open-tab").href = share;
    // The phone's share sheet (WhatsApp, Telegram…). Without one, as on most laptops: WhatsApp Web.
    $("share").onclick = async () => {
      const text = "Add what you paid on quitz, we'll settle up with UPI.";
      if (navigator.share) {
        try { await navigator.share({ title: "quitz", text, url: share }); } catch { /* closed the sheet */ }
      } else {
        window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${share}`)}`, "_blank", "noopener");
      }
    };
    $("pw-sheet").close();
    $("names-sheet").close();
    $("create").hidden = true;
    $("created").hidden = false;
    $("slip").classList.add("opened"); // stamp the receipt
  } catch (err) {
    error.textContent = err.message;
    button.disabled = false;
  }
};
