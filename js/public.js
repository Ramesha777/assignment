import {
  collection,
  getDocs,
  orderBy,
  query,
  where
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db, escapeHtml, isFirebaseConfigured, accountName } from "./firebase.js";

function animateCounter(element, target) {
  const duration = 1600;
  const start = performance.now();
  const tick = (now) => {
    const p = Math.min(1, (now - start) / duration);
    element.textContent = Math.floor(target * p).toLocaleString();
    if (p < 1) requestAnimationFrame(tick);
    else element.textContent = Number(target).toLocaleString();
  };
  requestAnimationFrame(tick);
}

async function loadStats() {
  const mount = document.getElementById("dynamic-stats");
  if (!mount || !db) return;
  const snap = await getDocs(query(collection(db, "stats"), orderBy("order")));
  if (snap.empty) return;
  mount.innerHTML = snap.docs.map((d) => {
    const s = d.data();
    const flag = s.flag
      ? `<img src="${escapeHtml(s.flag)}" alt="" class="country-flag" style="width:100px;height:auto;">`
      : "";
    return `<div class="stat-card">
      ${flag}
      <h3>${escapeHtml(s.title || "")}</h3>
      <div class="stat-number" data-count="${Number(s.count || 0)}">0</div>
      <p>${escapeHtml(s.caption || "Assignments Reviewed")}</p>
    </div>`;
  }).join("");
  mount.querySelectorAll(".stat-number").forEach((el) => animateCounter(el, el.getAttribute("data-count")));
}

function expertInitials(name) {
  return String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "EM";
}

function expertsHtml(heads, experts) {
  return heads.map((heading) => {
    const cards = experts
      .filter((x) => x.headingId === heading.id)
      .map((x) => {
        const photoUrl = String(x.photo || "").trim();
        const photo = /^https?:\/\//i.test(photoUrl)
          ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(x.name || "")}" class="photo-placeholder" referrerpolicy="no-referrer">`
          : `<div class="photo-placeholder">${escapeHtml((photoUrl && photoUrl.length <= 4 ? photoUrl : "") || expertInitials(x.name))}</div>`;
        return `<div class="team-card">
          ${photo}
          <h3>${escapeHtml(x.name)}</h3>
          <p class="qualification">${escapeHtml(x.qualification || "")}</p>
          <p class="location">${escapeHtml(x.location || "")}</p>
          ${x.school ? `<p class="location">${escapeHtml(x.school)}</p>` : ""}
        </div>`;
      })
      .join("");
    return `<div class="team-category">
      <h3 class="category-title">${escapeHtml(heading.title)}</h3>
      <div class="team-grid">${cards || `<p class="muted">Tutors for this subject will appear here.</p>`}</div>
    </div>`;
  }).join("");
}

async function loadExperts() {
  const mounts = [...document.querySelectorAll(".experts-mount, #dynamic-experts")];
  if (!mounts.length || !db) return;
  const [heads, members] = await Promise.all([
    getDocs(query(collection(db, "expertHeadings"), orderBy("order"))),
    getDocs(query(collection(db, "experts"), orderBy("order")))
  ]);
  if (heads.empty) return;
  const experts = members.docs.map((d) => ({ id: d.id, ...d.data() }));
  const html = expertsHtml(
    heads.docs.map((h) => ({ id: h.id, ...h.data() })),
    experts
  );
  if (!html.trim()) return;
  mounts.forEach((mount) => {
    mount.innerHTML = html;
  });
}

async function loadRatings() {
  const mount = document.getElementById("dynamic-ratings");
  if (!mount || !db) return;
  const snap = await getDocs(query(collection(db, "ratings"), where("visible", "==", true)));
  if (snap.empty) {
    mount.innerHTML = `<p class="section-subtitle">Be the first to rate us — open Student Corner after signing in.</p>`;
    return;
  }
  const list = snap.docs
    .map((d) => d.data())
    .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
  const avg = list.reduce((s, r) => s + (r.stars || 0), 0) / list.length;
  mount.innerHTML = `
    <p class="section-subtitle">Average ${avg.toFixed(1)} / 5 from ${list.length} student rating(s)</p>
    <div class="details-row" style="margin-top:20px">
      ${list
        .slice(0, 9)
        .map(
          (r) => `<div class="detail-card">
            <h4>${"★".repeat(r.stars || 0)}${"☆".repeat(5 - (r.stars || 0))}</h4>
            <p>${escapeHtml(r.comment || "Rated the website")}</p>
            <p style="margin-top:8px;color:#888">${escapeHtml(accountName(r))}</p>
          </div>`
        )
        .join("")}
    </div>`;
}

async function loadOffers() {
  const mount = document.getElementById("dynamic-offers");
  const section = document.getElementById("offers");
  if (!mount || !db) return;
  const snap = await getDocs(collection(db, "offers"));
  const list = snap.docs
    .map((d) => d.data())
    .filter((o) => o.active !== false)
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  if (!list.length) {
    if (section) section.style.display = "none";
    return;
  }
  if (section) section.style.display = "";
  mount.innerHTML = `<div class="offers-row">${list
    .map((o) => {
      const img = /^https?:\/\//i.test(o.imageUrl || "")
        ? `<img src="${escapeHtml(o.imageUrl)}" alt="${escapeHtml(o.title || "Offer")}">`
        : "";
      const href = escapeHtml(o.link || "contact.html");
      const btn = escapeHtml(o.buttonText || "Claim offer");
      const badge = o.badge ? `<span class="offer-badge">${escapeHtml(o.badge)}</span>` : "";
      const tone = offerButtonTone(o);
      return `<article class="offer-card">
        ${img}
        <div class="offer-body">
          ${badge}
          <h3>${escapeHtml(o.title || "Offer")}</h3>
          <p>${escapeHtml(o.description || "")}</p>
          <a href="${href}" class="cta-button ${tone}">${btn}</a>
        </div>
      </article>`;
    })
    .join("")}</div>`;
  mount.querySelectorAll(".offer-card").forEach((card) => {
    const p = card.querySelector(".offer-body p");
    const link = card.querySelector(".cta-button");
    if (!p || p.scrollHeight <= p.clientHeight + 8) return;
    const more = document.createElement("button");
    more.type = "button";
    more.className = "offer-more";
    more.textContent = "Read more";
    more.addEventListener("click", () => {
      const open = card.classList.toggle("is-open");
      more.textContent = open ? "Show less" : "Read more";
    });
    link?.before(more);
  });
}

function offerButtonTone(offer) {
  const text = `${offer.badge || ""} ${offer.title || ""} ${offer.buttonText || ""}`.toLowerCase();
  if (/emergenc|donat|relief|help nepal/.test(text)) return "tone-crimson";
  if (/limited|double|refer/.test(text)) return "tone-gold";
  if (/permanent|first|off/.test(text)) return "tone-forest";
  return "";
}

async function start() {
  if (!isFirebaseConfigured() || !db) return;
  await Promise.all([loadOffers(), loadStats(), loadExperts(), loadRatings()]);
}

start().catch(() => {});
