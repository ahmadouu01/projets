/* =========================================================
   LingeTrace — Traçabilité du linge en blanchisserie industrielle
   Application 100 % navigateur : données dans localStorage,
   fonctionne hors connexion (service worker).
   ========================================================= */
'use strict';

/* ---------------------------------------------------------
   1. Référentiels
   --------------------------------------------------------- */
const STORE_KEY = 'lingetrace.v1';

// Cycle du linge, dans l'ordre du circuit.
const ETAPES = [
  { id: 'stock',    label: 'Stock usine',        court: 'Stock',    color: '#64748b' },
  { id: 'client',   label: 'Chez le client',     court: 'Client',   color: '#0ea5e9' },
  { id: 'collecte', label: 'Collecté',           court: 'Collecté', color: '#f59e0b' },
  { id: 'tri',      label: 'Tri',                court: 'Tri',      color: '#a855f7' },
  { id: 'lavage',   label: 'Lavage',             court: 'Lavage',   color: '#3b82f6' },
  { id: 'sechage',  label: 'Séchage',            court: 'Séchage',  color: '#06b6d4' },
  { id: 'finition', label: 'Repassage / Pliage', court: 'Finition', color: '#14b8a6' },
  { id: 'pret',     label: 'Prêt à livrer',      court: 'Prêt',     color: '#22c55e' },
];
const ETATS = {
  perdu:   { id: 'perdu',   label: 'Perdu',   court: 'Perdu',   color: '#ef4444' },
  reforme: { id: 'reforme', label: 'Réformé', court: 'Réformé', color: '#78716c' },
};
// Étapes « en usine ou en transit » (le linge est sous notre responsabilité).
const EN_CIRCUIT = ['collecte', 'tri', 'lavage', 'sechage', 'finition', 'pret'];

// Étape(s) attendue(s) juste avant chaque action : sinon, alerte « saut d'étape ».
const ATTENDU = {
  collecte: ['client'],
  tri:      ['collecte'],
  lavage:   ['tri', 'sechage', 'finition'],      // sechage / finition = relavage
  sechage:  ['lavage'],
  finition: ['sechage'],
  pret:     ['finition'],
  client:   ['pret', 'stock'],
  stock:    ['pret', 'finition', 'stock'],
};

// Actions disponibles au poste de scan.
const SCAN_ACTIONS = [
  { id: 'collecte', label: 'Collecte',      ico: '🚚', desc: 'Ramassage du linge sale chez le client', client: 'verif' },
  { id: 'tri',      label: 'Tri',           ico: '🧺', desc: 'Tri du linge sale à l\'arrivée' },
  { id: 'lavage',   label: 'Lavage',        ico: '🫧', desc: 'Compte +1 lavage pour chaque article' },
  { id: 'sechage',  label: 'Séchage',       ico: '🌬️', desc: 'Sortie séchoir' },
  { id: 'finition', label: 'Finition',      ico: '👔', desc: 'Repassage, calandre, pliage' },
  { id: 'pret',     label: 'Prêt à livrer', ico: '📦', desc: 'Contrôle qualité OK, emballé' },
  { id: 'client',   label: 'Livraison',     ico: '🏨', desc: 'Remise du linge propre au client', client: 'requis' },
  { id: 'stock',    label: 'Retour stock',  ico: '🗄️', desc: 'Rangement en réserve usine' },
  { id: 'perdu',    label: 'Perdu',         ico: '❓', desc: 'Article introuvable (facturable)', danger: true },
  { id: 'reforme',  label: 'Réformer',      ico: '✂️', desc: 'Article abîmé ou usé, retiré', danger: true },
];

const ACTION_LABEL = {
  creation: 'Création', stock: 'Retour en stock', client: 'Livraison', collecte: 'Collecte',
  tri: 'Tri', lavage: 'Lavage', sechage: 'Séchage', finition: 'Repassage / Pliage',
  pret: 'Prêt à livrer', perdu: 'Déclaré perdu', reforme: 'Réformé', retrouve: 'Retrouvé',
  affectation: 'Réaffectation', reactivation: 'Réactivation',
};

const SECTEURS = ['Hôtellerie', 'Santé', 'Restauration', 'Industrie', 'Collectivité', 'Autre'];

/* ---------------------------------------------------------
   2. Outils
   --------------------------------------------------------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const now = () => Date.now();
const DAY = 864e5;
const fmtN = (n) => new Intl.NumberFormat('fr-FR').format(n);
const fmtF = (n) => fmtN(Math.round(n || 0)) + ' FCFA';
const fmtD = (t) => new Date(t).toLocaleDateString('fr-FR');
const fmtDT = (t) => new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const ageJours = (t) => Math.floor((now() - t) / DAY);
const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const pad = (n, l = 6) => String(n).padStart(l, '0');

/* ---------------------------------------------------------
   3. Données
   --------------------------------------------------------- */
function blank() {
  return {
    version: 1,
    settings: { entreprise: 'Ma Blanchisserie', alerteJours: 30, seuilFinVie: 90 },
    types: [], clients: [], items: [], lots: [], journal: [], seq: {},
  };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.version === 1) return Object.assign(blank(), s, { settings: Object.assign(blank().settings, s.settings) });
  } catch (e) { /* données illisibles : on repart de zéro */ }
  return blank();
}
let S = load();
let IDX = new Map();
function reindex() { IDX = new Map(S.items.map((i) => [i.code, i])); }
reindex();

let saveTimer = null;
function saveNow() {
  clearTimeout(saveTimer);
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
  catch (e) { toast('Mémoire de l\'appareil pleine : exportez une sauvegarde (Paramètres).', 'err'); }
}
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 200); }
window.addEventListener('beforeunload', saveNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

const typeById = (id) => S.types.find((t) => t.id === id);
const clientById = (id) => S.clients.find((c) => c.id === id);
const typeOf = (it) => typeById(it.typeId) || { nom: 'Type supprimé', code: '?', lavagesMax: 1, prix: 0 };
const clientName = (id) => (id ? (clientById(id)?.nom || 'Client supprimé') : '—');
const etapeInfo = (id) => ETAPES.find((e) => e.id === id) || ETATS[id] || { court: id, label: id, color: '#999' };
const statusOf = (it) => (it.etat === 'actif' ? etapeInfo(it.etape) : ETATS[it.etat]);
const badge = (info) => `<span class="badge" style="--c:${info.color}">${esc(info.court)}</span>`;

function isFinVie(it) { return it.etat === 'actif' && it.lavages >= typeOf(it).lavagesMax * (S.settings.seuilFinVie / 100); }
function isDormant(it) { return it.etat === 'actif' && it.etape === 'client' && now() - it.majLe > S.settings.alerteJours * DAY; }

function logEvent(it, action, extra = {}) {
  const ev = { t: now(), a: action, c: it.clientId || null };
  if (extra.n) ev.n = extra.n;
  it.historique.push(ev);
  if (it.historique.length > 40) it.historique.splice(0, it.historique.length - 40);
  S.journal.push({ t: ev.t, code: it.code, a: action, c: ev.c });
  if (S.journal.length > 3000) S.journal.splice(0, S.journal.length - 3000);
  it.majLe = ev.t;
}

/** Crée `qte` articles d'un type, avec des codes uniques consécutifs. */
function creerArticles(typeId, qte, clientId) {
  const ty = typeById(typeId);
  const debut = (S.seq[ty.code] || 0) + 1;
  const lot = { id: uid(), typeId, de: '', a: '', qte, t: now(), clientId: clientId || null };
  for (let k = 0; k < qte; k++) {
    let n = debut + k;
    let code = `${ty.code}-${pad(n)}`;
    while (IDX.has(code)) { n++; code = `${ty.code}-${pad(n)}`; }
    S.seq[ty.code] = n;
    const it = {
      code, typeId, clientId: clientId || null, etape: clientId ? 'client' : 'stock',
      etat: 'actif', lavages: 0, creeLe: now(), majLe: now(), lot: lot.id, historique: [],
    };
    logEvent(it, 'creation', { n: clientId ? 'Affecté à ' + clientName(clientId) : 'Entrée en stock' });
    S.items.push(it);
    IDX.set(code, it);
    if (!lot.de) lot.de = code;
    lot.a = code;
  }
  S.lots.push(lot);
  save();
  return lot;
}

/** Applique une action de scan à un article. */
function applyScan(code, action, clientId) {
  const it = IDX.get(code);
  if (!it) return { ok: false, msg: `Code inconnu : ${code}` };
  const warn = [];

  if (it.etat === 'reforme' && action !== 'reforme') return { ok: false, msg: `${code} est réformé (retiré du circuit)` };
  if (it.etat === action) return { ok: false, msg: `${code} est déjà ${ETATS[action].label.toLowerCase()}` };

  if (action === 'perdu' || action === 'reforme') {
    it.etat = action;
    logEvent(it, action);
    return { ok: true, warn, item: it };
  }

  if (it.etat === 'perdu') {
    it.etat = 'actif';
    logEvent(it, 'retrouve');
    warn.push('Article déclaré perdu : retrouvé et remis en circuit');
  }

  if (!(ATTENDU[action] || []).includes(it.etape)) {
    warn.push(`Saut d'étape : était « ${etapeInfo(it.etape).label} »`);
  }
  if (action === 'collecte' && clientId && it.clientId && it.clientId !== clientId) {
    warn.push(`Appartient à ${clientName(it.clientId)}`);
  }
  if (action === 'client') {
    if (it.clientId && it.clientId !== clientId) warn.push(`Transféré depuis ${clientName(it.clientId)}`);
    it.clientId = clientId;
  }
  if (action === 'stock') it.clientId = null;
  if (action === 'lavage') {
    it.lavages++;
    if (it.lavages >= typeOf(it).lavagesMax) warn.push(`Fin de vie atteinte (${it.lavages} lavages) : à réformer`);
  }
  it.etape = action;
  logEvent(it, action);
  return { ok: true, warn, item: it };
}

function stats() {
  const s = { total: S.items.length, actifs: 0, parEtape: {}, circuit: 0, perdus: 0, reformes: 0, valeurPerdue: 0, finVie: [], dormants: [] };
  ETAPES.forEach((e) => { s.parEtape[e.id] = 0; });
  for (const it of S.items) {
    if (it.etat === 'perdu') { s.perdus++; s.valeurPerdue += typeOf(it).prix || 0; continue; }
    if (it.etat === 'reforme') { s.reformes++; continue; }
    s.actifs++;
    s.parEtape[it.etape]++;
    if (EN_CIRCUIT.includes(it.etape)) s.circuit++;
    if (isFinVie(it)) s.finVie.push(it);
    if (isDormant(it)) s.dormants.push(it);
  }
  s.finVie.sort((a, b) => b.lavages / typeOf(b).lavagesMax - a.lavages / typeOf(a).lavagesMax);
  s.dormants.sort((a, b) => a.majLe - b.majLe);
  const d0 = startOfDay();
  s.jour = {};
  for (let i = S.journal.length - 1; i >= 0 && S.journal[i].t >= d0; i--) {
    s.jour[S.journal[i].a] = (s.jour[S.journal[i].a] || 0) + 1;
  }
  return s;
}

function statsClient(clientId) {
  const rows = {};
  const r = { chez: 0, circuit: 0, perdus: 0, valeur: 0, dormants: [], rows };
  for (const it of S.items) {
    if (it.clientId !== clientId) continue;
    const row = rows[it.typeId] || (rows[it.typeId] = { chez: 0, circuit: 0, perdus: 0, valeur: 0 });
    if (it.etat === 'perdu') { row.perdus++; r.perdus++; row.valeur += typeOf(it).prix; r.valeur += typeOf(it).prix; continue; }
    if (it.etat !== 'actif') continue;
    if (it.etape === 'client') { row.chez++; r.chez++; }
    else if (EN_CIRCUIT.includes(it.etape)) { row.circuit++; r.circuit++; }
    if (isDormant(it)) r.dormants.push(it);
  }
  r.dormants.sort((a, b) => a.majLe - b.majLe);
  return r;
}

/* ---------------------------------------------------------
   4. Interface : toasts, fenêtre modale, impression, sons
   --------------------------------------------------------- */
function toast(msg, kind = '', action) {
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { action.fn(); t.remove(); };
    t.appendChild(b);
  }
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), action ? 9000 : 3800);
}
function openModal(html) { $('#modal-body').innerHTML = html; $('#modal').hidden = false; $('#modal-body input, #modal-body select')?.focus(); }
function closeModal() { $('#modal').hidden = true; $('#modal-body').innerHTML = ''; if (current === 'scan') $('#scan-input')?.focus(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

function printHTML(html) {
  $('#print-area').innerHTML = html;
  setTimeout(() => window.print(), 50);
}
function printHeader(titre, sous = '') {
  return `<div class="p-head"><div><strong>${esc(S.settings.entreprise)}</strong><br><span>${esc(sous)}</span></div>
    <div class="p-title">${esc(titre)}<br><small>${fmtDT(now())}</small></div></div>`;
}

let audioCtx = null;
function beep(kind) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = kind === 'err' ? 'square' : 'sine';
    o.frequency.value = kind === 'ok' ? 880 : kind === 'warn' ? 560 : 200;
    g.gain.value = 0.07;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + (kind === 'ok' ? 0.08 : 0.25));
  } catch (e) { /* pas de son disponible */ }
  if (navigator.vibrate) navigator.vibrate(kind === 'ok' ? 35 : [90, 60, 90]);
}

/* ---------------------------------------------------------
   5. Vues
   --------------------------------------------------------- */
let current = 'tableau';

const VIEWS = {
  tableau:    { title: 'Tableau de bord',  render: vTableau },
  scan:       { title: 'Poste de scan',    render: vScan, after: afterScan },
  linge:      { title: 'Linge',            render: vLinge, actions: () => btnCreer() },
  clients:    { title: 'Clients',          render: vClients, actions: () => `<button class="btn primary" data-act="client-form">+ Nouveau client</button>` },
  articles:   { title: 'Types d\'articles', render: vArticles, actions: () => `<button class="btn primary" data-act="type-form">+ Nouveau type</button>` },
  etiquettes: { title: 'Étiquettes',       render: vEtiquettes },
  parametres: { title: 'Paramètres',       render: vParametres },
  plus:       { title: 'Plus',             render: vPlus },
};
const btnCreer = () => (S.types.length ? `<button class="btn primary" data-act="creer-form">+ Créer des articles</button>` : '');

function route() {
  const [name, arg] = location.hash.slice(1).split('/');
  current = VIEWS[name] ? name : 'tableau';
  const v = VIEWS[current];
  stopCamera();
  $('#view-title').textContent = current === 'clients' && arg ? 'Fiche client' : v.title;
  $('#topbar-actions').innerHTML = v.actions && !arg ? v.actions() : '';
  $('#view').innerHTML = v.render(arg ? decodeURIComponent(arg) : undefined);
  if (v.after) v.after();
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === current || (a.dataset.nav === 'plus' && ['articles', 'etiquettes', 'parametres'].includes(current));
    a.classList.toggle('active', on);
  });
  $('#brand-company').textContent = S.settings.entreprise;
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
const rerender = () => route();

/* ----- Tableau de bord ----- */
function vTableau() {
  if (!S.items.length) {
    return `<section class="card welcome">
      <h2>Bienvenue dans LingeTrace 👋</h2>
      <p>Chaque article de linge reçoit un code-barres unique. À chaque étape (collecte, tri, lavage, séchage, finition, livraison), il est scanné : vous savez à tout moment <strong>où est votre linge, chez quel client, combien de fois il a été lavé et ce qui a été perdu</strong>.</p>
      <ol class="steps">
        <li><strong>Types d'articles</strong> : draps, serviettes, blouses… avec leur prix et leur durée de vie.</li>
        <li><strong>Clients</strong> : hôtels, cliniques, restaurants, industries.</li>
        <li><strong>Créer les articles</strong> et imprimer les étiquettes code-barres.</li>
        <li><strong>Scanner</strong> le linge à chaque étape.</li>
      </ol>
      <div class="row-btns">
        <button class="btn primary" data-act="demo">Essayer avec des données de démonstration</button>
        <a class="btn" href="#articles">Commencer avec mes propres données</a>
      </div>
    </section>`;
  }
  const s = stats();
  const maxE = Math.max(1, ...Object.values(s.parEtape));
  const kpi = (lbl, val, sub = '', cls = '') => `<div class="kpi ${cls}"><span>${lbl}</span><strong>${val}</strong><small>${sub}</small></div>`;

  const clientsRows = S.clients.map((c) => ({ c, r: statsClient(c.id) }))
    .sort((a, b) => (b.r.chez + b.r.circuit) - (a.r.chez + a.r.circuit))
    .map(({ c, r }) => `<tr data-href="#clients/${c.id}"><td><strong>${esc(c.nom)}</strong><br><small>${esc(c.secteur)}</small></td>
      <td class="num">${fmtN(r.chez)}</td><td class="num">${fmtN(r.circuit)}</td>
      <td class="num ${r.dormants.length ? 'warn-t' : ''}">${fmtN(r.dormants.length)}</td>
      <td class="num ${r.perdus ? 'err-t' : ''}">${fmtN(r.perdus)}</td><td class="num">${fmtF(r.valeur)}</td></tr>`).join('');

  const recent = S.journal.slice(-12).reverse().map((j) => {
    const it = IDX.get(j.code);
    return `<li data-item="${esc(j.code)}"><span class="mono">${esc(j.code)}</span> <span>${esc(ACTION_LABEL[j.a] || j.a)}</span>
      <small>${it ? esc(typeOf(it).nom) : ''}${j.c ? ' · ' + esc(clientName(j.c)) : ''} · ${fmtDT(j.t)}</small></li>`;
  }).join('');

  return `
  <section class="kpis">
    ${kpi('Articles actifs', fmtN(s.actifs), `${fmtN(s.reformes)} réformés au total`)}
    ${kpi('Chez les clients', fmtN(s.parEtape.client), pct(s.parEtape.client, s.actifs) + ' du parc')}
    ${kpi('En circuit usine', fmtN(s.circuit), 'collecté → prêt')}
    ${kpi('Prêts à livrer', fmtN(s.parEtape.pret), 'à charger en tournée', 'ok')}
    ${kpi('Lavés aujourd\'hui', fmtN(s.jour.lavage || 0), `${fmtN(s.jour.client || 0)} livrés · ${fmtN(s.jour.collecte || 0)} collectés`)}
    ${kpi('Perdus', fmtN(s.perdus), fmtF(s.valeurPerdue) + ' à refacturer', s.perdus ? 'err' : '')}
  </section>

  <section class="card">
    <div class="card-head"><h2>Où est le linge ?</h2><a href="#linge" class="link">Voir tout →</a></div>
    <div class="pipeline">
      ${ETAPES.map((e) => `<a class="pipe" href="#linge" data-act="filtre-etape" data-id="${e.id}">
        <span class="pipe-lbl">${esc(e.label)}</span>
        <span class="pipe-bar"><i style="width:${(s.parEtape[e.id] / maxE) * 100}%;background:${e.color}"></i></span>
        <span class="pipe-n">${fmtN(s.parEtape[e.id])}</span></a>`).join('')}
    </div>
  </section>

  <div class="grid-2">
    <section class="card">
      <div class="card-head"><h2>⏳ Linge dormant chez les clients</h2><span class="pill warn">${fmtN(s.dormants.length)}</span></div>
      <p class="hint">Chez le client depuis plus de ${S.settings.alerteJours} jours sans retour : risque de perte.</p>
      ${listeAlerte(s.dormants, (it) => `${esc(clientName(it.clientId))} · ${ageJours(it.majLe)} j`, 'dormant')}
    </section>
    <section class="card">
      <div class="card-head"><h2>♻️ Fin de vie proche</h2><span class="pill">${fmtN(s.finVie.length)}</span></div>
      <p class="hint">Articles à ${S.settings.seuilFinVie} % ou plus de leur nombre de lavages maximal : prévoir le remplacement.</p>
      ${listeAlerte(s.finVie, (it) => `${it.lavages} / ${typeOf(it).lavagesMax} lavages`, 'finvie')}
    </section>
  </div>

  <div class="grid-2">
    <section class="card">
      <div class="card-head"><h2>Par client</h2><a href="#clients" class="link">Clients →</a></div>
      <div class="table-wrap"><table class="table clickable">
        <thead><tr><th>Client</th><th class="num">Chez lui</th><th class="num">En usine</th><th class="num">Dormants</th><th class="num">Perdus</th><th class="num">Pertes</th></tr></thead>
        <tbody>${clientsRows || '<tr><td colspan="6" class="empty">Aucun client</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="card">
      <div class="card-head"><h2>Derniers mouvements</h2></div>
      <ul class="feed">${recent || '<li class="empty">Aucun mouvement</li>'}</ul>
    </section>
  </div>`;
}
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0) + ' %';

function listeAlerte(items, info, filtre) {
  if (!items.length) return '<p class="empty">Rien à signaler 👍</p>';
  return `<ul class="alert-list">${items.slice(0, 6).map((it) => `<li data-item="${esc(it.code)}">
      <span class="mono">${esc(it.code)}</span><span>${esc(typeOf(it).nom)}</span><small>${info(it)}</small></li>`).join('')}</ul>
    ${items.length > 6 ? `<button class="btn small" data-act="filtre-alerte" data-id="${filtre}">Voir les ${fmtN(items.length)} articles</button>` : ''}`;
}

/* ----- Poste de scan ----- */
let SESSION = { action: 'collecte', clientId: '', entries: [], codes: new Set() };

function vScan() {
  if (!S.items.length) return emptyState('Aucun article à scanner', 'Créez d\'abord vos articles, ou chargez la démonstration.', '<button class="btn primary" data-act="demo">Charger la démonstration</button>');
  const A = SCAN_ACTIONS.find((a) => a.id === SESSION.action);
  return `
  <div class="scan-layout">
    <section class="card">
      <h2 class="step-t"><b>1</b> Choisir l'étape</h2>
      <div class="action-grid">
        ${SCAN_ACTIONS.map((a) => `<button class="action-btn ${a.id === SESSION.action ? 'active' : ''} ${a.danger ? 'danger' : ''}" data-act="scan-action" data-id="${a.id}">
          <span class="a-ico">${a.ico}</span><span>${esc(a.label)}</span></button>`).join('')}
      </div>
      <p class="hint">${esc(A.desc)}</p>
      ${A.client ? `<label class="field"><span>${A.client === 'requis' ? 'Client livré (obligatoire)' : 'Client collecté (pour vérifier)'}</span>
        <select id="scan-client" data-act-change="scan-client">
          <option value="">— Choisir —</option>
          ${S.clients.map((c) => `<option value="${c.id}" ${c.id === SESSION.clientId ? 'selected' : ''}>${esc(c.nom)}</option>`).join('')}
        </select></label>` : ''}
    </section>

    <section class="card scan-card">
      <h2 class="step-t"><b>2</b> Scanner les articles</h2>
      <form data-form="scan" class="scan-form" autocomplete="off">
        <input id="scan-input" name="code" placeholder="Scannez ou tapez un code, puis Entrée" autocapitalize="characters" spellcheck="false" inputmode="text">
        <button class="btn primary" type="submit">OK</button>
      </form>
      <button class="btn block" data-act="camera" id="cam-btn">📷 Scanner avec la caméra</button>
      <video id="cam" hidden playsinline muted></video>
      <div id="scan-feedback" class="feedback idle">Prêt à scanner : <strong>${esc(A.label)}</strong></div>
      <p class="hint">Une douchette code-barres ou un lecteur RFID en mode « clavier » fonctionne directement dans ce champ.</p>
    </section>

    <section class="card" id="session-panel"></section>
  </div>`;
}
function afterScan() {
  if (!S.items.length) return;
  renderSession();
  $('#scan-input').focus();
}

function renderSession() {
  const el = $('#session-panel');
  if (!el) return;
  const A = SCAN_ACTIONS.find((a) => a.id === SESSION.action);
  const parType = {};
  SESSION.entries.forEach((e) => { parType[e.typeId] = (parType[e.typeId] || 0) + 1; });
  const nbWarn = SESSION.entries.filter((e) => e.warn.length).length;
  el.innerHTML = `
    <div class="card-head"><h2 class="step-t"><b>3</b> Lot en cours · ${esc(A.label)}</h2><span class="pill big">${fmtN(SESSION.entries.length)}</span></div>
    ${SESSION.clientId ? `<p class="hint">Client : <strong>${esc(clientName(SESSION.clientId))}</strong></p>` : ''}
    ${SESSION.entries.length ? `
      <table class="table compact"><tbody>
        ${Object.entries(parType).map(([tid, n]) => `<tr><td>${esc(typeById(tid)?.nom || '?')}</td><td class="num"><strong>${fmtN(n)}</strong></td></tr>`).join('')}
      </tbody></table>
      ${nbWarn ? `<p class="warn-t small">⚠ ${nbWarn} article(s) avec alerte</p>` : ''}
      <ul class="scan-list">${SESSION.entries.slice(0, 50).map((e) => `<li class="${e.warn.length ? 'w' : ''}" data-item="${esc(e.code)}">
        <span class="mono">${esc(e.code)}</span><small>${esc(typeById(e.typeId)?.nom || '')}</small>
        ${e.warn.length ? `<em>${e.warn.map(esc).join(' · ')}</em>` : ''}
        <button class="x" data-act="annuler-scan" data-code="${esc(e.code)}" title="Retirer du lot">✕</button></li>`).join('')}</ul>
      <div class="row-btns">
        <button class="btn primary" data-act="print-bon">🖨️ Imprimer le bon</button>
        <button class="btn" data-act="nouveau-lot">Terminer le lot</button>
      </div>` : '<p class="empty">Aucun article scanné dans ce lot.</p>'}`;
}

function feedback(kind, html) {
  const el = $('#scan-feedback');
  if (!el) return;
  el.className = 'feedback ' + kind;
  el.innerHTML = html;
  el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
}

function handleCode(raw) {
  const code = String(raw).trim().toUpperCase();
  if (!code) return;
  const A = SCAN_ACTIONS.find((a) => a.id === SESSION.action);
  if (A.client === 'requis' && !SESSION.clientId) {
    feedback('err', 'Choisissez d\'abord le <strong>client livré</strong>.'); beep('err'); return;
  }
  if (SESSION.codes.has(code)) { feedback('warn', `<strong>${esc(code)}</strong> est déjà dans ce lot.`); beep('warn'); return; }
  const r = applyScan(code, SESSION.action, SESSION.clientId);
  if (!r.ok) { feedback('err', `✕ ${esc(r.msg)}`); beep('err'); return; }
  SESSION.codes.add(code);
  SESSION.entries.unshift({ code, typeId: r.item.typeId, warn: r.warn, prev: null });
  save();
  const kind = r.warn.length ? 'warn' : 'ok';
  feedback(kind, `${kind === 'ok' ? '✓' : '⚠'} <strong>${esc(code)}</strong> · ${esc(typeOf(r.item).nom)} → ${esc(A.label)}
    ${r.item.etape === 'lavage' ? ` <small>(${r.item.lavages} lavages)</small>` : ''}
    ${r.warn.length ? '<br><small>' + r.warn.map(esc).join('<br>') + '</small>' : ''}`);
  beep(kind);
  renderSession();
}

function resetSession(action) {
  SESSION = { action: action || SESSION.action, clientId: SESSION.clientId, entries: [], codes: new Set() };
}

function printBon() {
  const A = SCAN_ACTIONS.find((a) => a.id === SESSION.action);
  const titre = { client: 'Bon de livraison', collecte: 'Bon de collecte' }[SESSION.action] || `Fiche de lot — ${A.label}`;
  const parType = {};
  SESSION.entries.forEach((e) => { (parType[e.typeId] = parType[e.typeId] || []).push(e.code); });
  const num = 'N° ' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + uid().slice(-4).toUpperCase();
  printHTML(`<div class="p-doc">
    ${printHeader(titre, num)}
    ${SESSION.clientId ? `<p class="p-client">Client : <strong>${esc(clientName(SESSION.clientId))}</strong><br>${esc(clientById(SESSION.clientId)?.adresse || '')}</p>` : ''}
    <table class="p-table"><thead><tr><th>Article</th><th class="num">Quantité</th></tr></thead><tbody>
      ${Object.entries(parType).map(([tid, codes]) => `<tr><td>${esc(typeById(tid)?.nom || '?')}</td><td class="num">${codes.length}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td class="num">${SESSION.entries.length}</td></tr></tbody></table>
    <p class="p-codes"><strong>Détail des codes :</strong> ${SESSION.entries.map((e) => esc(e.code)).join(', ')}</p>
    <div class="p-sign"><div>Signature ${SESSION.action === 'client' || SESSION.action === 'collecte' ? 'chauffeur' : 'opérateur'}</div><div>${SESSION.clientId ? 'Signature et cachet client' : 'Visa superviseur'}</div></div>
  </div>`);
}

/* Caméra (BarcodeDetector : Chrome / Edge sur Android) */
let CAM = null;
async function toggleCamera() {
  if (CAM) { stopCamera(); return; }
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices) {
    toast('Scan par caméra indisponible sur ce navigateur (utilisez Chrome sur Android, en https). La douchette et la saisie fonctionnent toujours.', 'err');
    return;
  }
  try {
    const wanted = ['code_128', 'qr_code', 'code_39', 'ean_13'];
    const supported = await BarcodeDetector.getSupportedFormats();
    const det = new BarcodeDetector({ formats: wanted.filter((f) => supported.includes(f)) });
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = $('#cam');
    video.srcObject = stream; video.hidden = false; await video.play();
    CAM = { stream, last: '', lastT: 0, timer: null };
    $('#cam-btn').textContent = '⏹ Arrêter la caméra';
    const loop = async () => {
      if (!CAM) return;
      try {
        for (const c of await det.detect(video)) {
          const v = c.rawValue.trim().toUpperCase();
          if (v && (v !== CAM.last || now() - CAM.lastT > 3000)) { CAM.last = v; CAM.lastT = now(); handleCode(v); }
        }
      } catch (e) { /* image non prête */ }
      if (CAM) CAM.timer = setTimeout(loop, 250);
    };
    loop();
  } catch (e) {
    stopCamera();
    toast('Impossible d\'ouvrir la caméra (autorisation refusée ?)', 'err');
  }
}
function stopCamera() {
  if (!CAM) return;
  clearTimeout(CAM.timer);
  CAM.stream.getTracks().forEach((t) => t.stop());
  CAM = null;
  const v = $('#cam');
  if (v) { v.hidden = true; v.srcObject = null; }
  const b = $('#cam-btn');
  if (b) b.textContent = '📷 Scanner avec la caméra';
}

/* ----- Liste du linge ----- */
let LF = { q: '', type: '', client: '', statut: '', alerte: '' };

function filtrerLinge() {
  const q = LF.q.trim().toUpperCase();
  return S.items.filter((it) => {
    if (q && !it.code.includes(q)) return false;
    if (LF.type && it.typeId !== LF.type) return false;
    if (LF.client === '_aucun' ? it.clientId : LF.client && it.clientId !== LF.client) return false;
    if (LF.statut) {
      if (ETATS[LF.statut]) { if (it.etat !== LF.statut) return false; }
      else if (it.etat !== 'actif' || it.etape !== LF.statut) return false;
    }
    if (LF.alerte === 'finvie' && !isFinVie(it)) return false;
    if (LF.alerte === 'dormant' && !isDormant(it)) return false;
    return true;
  });
}

function vLinge() {
  if (!S.types.length) return emptyState('Aucun type d\'article', 'Commencez par définir vos types d\'articles (drap, serviette, blouse…).', '<a class="btn primary" href="#articles">Créer les types d\'articles</a> <button class="btn" data-act="demo">Démonstration</button>');
  const opt = (v, l, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`;
  return `
  <section class="filters card">
    <input type="search" placeholder="🔍 Rechercher un code…" value="${esc(LF.q)}" data-filter="q">
    <select data-filter="type">${opt('', 'Tous les articles', LF.type)}${S.types.map((t) => opt(t.id, t.nom, LF.type)).join('')}</select>
    <select data-filter="client">${opt('', 'Tous les clients', LF.client)}${opt('_aucun', 'Sans client (stock)', LF.client)}${S.clients.map((c) => opt(c.id, c.nom, LF.client)).join('')}</select>
    <select data-filter="statut">${opt('', 'Toutes les étapes', LF.statut)}${ETAPES.map((e) => opt(e.id, e.label, LF.statut)).join('')}${opt('perdu', 'Perdus', LF.statut)}${opt('reforme', 'Réformés', LF.statut)}</select>
    <select data-filter="alerte">${opt('', 'Sans filtre d\'alerte', LF.alerte)}${opt('dormant', '⏳ Dormants chez client', LF.alerte)}${opt('finvie', '♻️ Fin de vie proche', LF.alerte)}</select>
    <button class="btn small" data-act="reset-filtres">Réinitialiser</button>
  </section>
  <section class="card" id="linge-results">${renderLingeTable()}</section>`;
}

function renderLingeTable() {
  const list = filtrerLinge().sort((a, b) => b.majLe - a.majLe);
  if (!list.length) return '<p class="empty">Aucun article ne correspond.</p>';
  const MAX = 300;
  return `<div class="card-head"><h2>${fmtN(list.length)} article(s)</h2>
      <button class="btn small" data-act="etiquettes-filtre">🖨️ Étiquettes de cette sélection</button></div>
    <div class="table-wrap"><table class="table clickable">
      <thead><tr><th>Code</th><th>Article</th><th>Client</th><th>Étape</th><th>Lavages</th><th>Dernier mouvement</th></tr></thead>
      <tbody>${list.slice(0, MAX).map((it) => {
        const ty = typeOf(it);
        const p = Math.min(100, (it.lavages / ty.lavagesMax) * 100);
        return `<tr data-item="${esc(it.code)}"><td class="mono">${esc(it.code)}</td><td>${esc(ty.nom)}</td><td>${esc(clientName(it.clientId))}</td>
          <td>${badge(statusOf(it))}${isDormant(it) ? ' <span title="Dormant">⏳</span>' : ''}</td>
          <td><div class="wear ${p >= S.settings.seuilFinVie ? 'hot' : ''}"><i style="width:${p}%"></i></div><small>${it.lavages}/${ty.lavagesMax}</small></td>
          <td><small>${fmtDT(it.majLe)}</small></td></tr>`;
      }).join('')}</tbody></table></div>
    ${list.length > MAX ? `<p class="hint">Affichage des ${MAX} premiers. Affinez la recherche pour voir les autres.</p>` : ''}`;
}

function modalArticle(code) {
  const it = IDX.get(code);
  if (!it) return;
  const ty = typeOf(it);
  const st = statusOf(it);
  openModal(`
    <div class="item-head"><div><h2 class="mono">${esc(it.code)}</h2><p>${esc(ty.nom)}</p></div>${badge(st)}</div>
    <div class="barcode-box">${Code128.svg(it.code, { height: 46 })}</div>
    <dl class="dl">
      <dt>Client</dt><dd>${esc(clientName(it.clientId))}</dd>
      <dt>Étape</dt><dd>${esc(etapeInfo(it.etape).label)}${it.etat !== 'actif' ? ` <strong class="err-t">(${esc(st.label)})</strong>` : ''}</dd>
      <dt>Lavages</dt><dd>${it.lavages} / ${ty.lavagesMax} ${isFinVie(it) ? '<span class="pill warn">fin de vie proche</span>' : ''}</dd>
      <dt>Valeur</dt><dd>${fmtF(ty.prix)}</dd>
      <dt>Mis en service</dt><dd>${fmtD(it.creeLe)}</dd>
      <dt>Dernier mouvement</dt><dd>${fmtDT(it.majLe)} (il y a ${ageJours(it.majLe)} j)</dd>
    </dl>
    <form data-form="affecter" class="inline-form" data-code="${esc(it.code)}">
      <select name="clientId"><option value="">— Aucun client (stock) —</option>${S.clients.map((c) => `<option value="${c.id}" ${c.id === it.clientId ? 'selected' : ''}>${esc(c.nom)}</option>`).join('')}</select>
      <button class="btn small">Réaffecter</button>
    </form>
    <div class="row-btns">
      ${it.etat === 'actif' ? `<button class="btn small danger" data-act="etat" data-code="${esc(it.code)}" data-id="perdu">❓ Déclarer perdu</button>
        <button class="btn small danger" data-act="etat" data-code="${esc(it.code)}" data-id="reforme">✂️ Réformer</button>`
      : `<button class="btn small" data-act="etat" data-code="${esc(it.code)}" data-id="actif">↩️ Remettre en circuit</button>`}
      <button class="btn small" data-act="print-one" data-code="${esc(it.code)}">🖨️ Étiquette</button>
    </div>
    <h3>Historique</h3>
    <ol class="timeline">${it.historique.slice().reverse().map((h) => `<li><strong>${esc(ACTION_LABEL[h.a] || h.a)}</strong>
      <small>${fmtDT(h.t)}${h.c ? ' · ' + esc(clientName(h.c)) : ''}${h.n ? ' · ' + esc(h.n) : ''}</small></li>`).join('')}</ol>`);
}

function modalCreer() {
  openModal(`<h2>Créer des articles</h2>
    <p class="hint">Chaque article reçoit un code unique (ex. DRP-000124). Vous pourrez ensuite imprimer les étiquettes du lot.</p>
    <form data-form="creer" class="form">
      <label class="field"><span>Type d'article</span><select name="typeId" required>${S.types.map((t) => `<option value="${t.id}">${esc(t.nom)} (${esc(t.code)})</option>`).join('')}</select></label>
      <label class="field"><span>Quantité</span><input name="qte" type="number" min="1" max="2000" value="50" required></label>
      <label class="field"><span>Affectation</span><select name="clientId"><option value="">Stock usine</option>${S.clients.map((c) => `<option value="${c.id}">Directement chez ${esc(c.nom)}</option>`).join('')}</select></label>
      <button class="btn primary block">Créer les articles</button>
    </form>`);
}

/* ----- Clients ----- */
function vClients(id) {
  if (id) return vClient(id);
  if (!S.clients.length) return emptyState('Aucun client', 'Ajoutez vos clients : hôtels, cliniques, restaurants, industries…', '<button class="btn primary" data-act="client-form">+ Nouveau client</button>');
  return `<div class="cards">${S.clients.map((c) => {
    const r = statsClient(c.id);
    return `<a class="card client-card" href="#clients/${c.id}">
      <div class="card-head"><h2>${esc(c.nom)}</h2><span class="pill">${esc(c.secteur)}</span></div>
      <p class="hint">${esc(c.adresse || '')}${c.tel ? ' · ' + esc(c.tel) : ''}</p>
      <div class="mini-kpis">
        <div><strong>${fmtN(r.chez)}</strong><span>chez lui</span></div>
        <div><strong>${fmtN(r.circuit)}</strong><span>en usine</span></div>
        <div class="${r.dormants.length ? 'warn-t' : ''}"><strong>${fmtN(r.dormants.length)}</strong><span>dormants</span></div>
        <div class="${r.perdus ? 'err-t' : ''}"><strong>${fmtN(r.perdus)}</strong><span>perdus</span></div>
      </div></a>`;
  }).join('')}</div>`;
}

function vClient(id) {
  const c = clientById(id);
  if (!c) return emptyState('Client introuvable', '', '<a class="btn" href="#clients">← Retour aux clients</a>');
  const r = statsClient(id);
  const rows = Object.entries(r.rows).map(([tid, x]) => `<tr><td>${esc(typeById(tid)?.nom || '?')}</td>
    <td class="num">${fmtN(x.chez)}</td><td class="num">${fmtN(x.circuit)}</td><td class="num">${fmtN(x.chez + x.circuit)}</td>
    <td class="num ${x.perdus ? 'err-t' : ''}">${fmtN(x.perdus)}</td><td class="num">${fmtF(x.valeur)}</td></tr>`).join('');
  return `
  <a href="#clients" class="link">← Tous les clients</a>
  <section class="card">
    <div class="card-head"><div><h2>${esc(c.nom)}</h2><p class="hint">${esc(c.secteur)} · ${esc(c.adresse || 'Adresse non renseignée')}${c.tel ? ' · ' + esc(c.tel) : ''}</p></div>
      <div class="row-btns">
        <button class="btn small" data-act="client-form" data-id="${c.id}">Modifier</button>
        <button class="btn small primary" data-act="print-client" data-id="${c.id}">🖨️ Rapport de parc</button>
        <button class="btn small" data-act="voir-linge-client" data-id="${c.id}">Voir le linge</button>
      </div></div>
    <div class="kpis small">
      <div class="kpi"><span>Chez le client</span><strong>${fmtN(r.chez)}</strong></div>
      <div class="kpi"><span>En usine</span><strong>${fmtN(r.circuit)}</strong></div>
      <div class="kpi ${r.dormants.length ? 'warn' : ''}"><span>Dormants (+${S.settings.alerteJours} j)</span><strong>${fmtN(r.dormants.length)}</strong></div>
      <div class="kpi ${r.perdus ? 'err' : ''}"><span>Perdus</span><strong>${fmtN(r.perdus)}</strong><small>${fmtF(r.valeur)} à refacturer</small></div>
    </div>
  </section>
  <section class="card">
    <h2>Parc de linge par article</h2>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Article</th><th class="num">Chez le client</th><th class="num">En usine</th><th class="num">Parc total</th><th class="num">Perdus</th><th class="num">Valeur pertes</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6" class="empty">Aucun linge affecté à ce client</td></tr>'}</tbody></table></div>
  </section>
  <section class="card">
    <div class="card-head"><h2>⏳ Linge dormant</h2><span class="pill warn">${fmtN(r.dormants.length)}</span></div>
    ${listeAlerte(r.dormants, (it) => `${ageJours(it.majLe)} jours chez le client`, 'dormant')}
  </section>
  <p><button class="btn small danger" data-act="client-del" data-id="${c.id}">Supprimer ce client</button></p>`;
}

function modalClient(id) {
  const c = id ? clientById(id) : { nom: '', secteur: 'Hôtellerie', tel: '', adresse: '' };
  openModal(`<h2>${id ? 'Modifier le client' : 'Nouveau client'}</h2>
    <form data-form="client" class="form" data-id="${id || ''}">
      <label class="field"><span>Nom</span><input name="nom" required value="${esc(c.nom)}" placeholder="Ex. Hôtel Baobab Bleu"></label>
      <label class="field"><span>Secteur</span><select name="secteur">${SECTEURS.map((s) => `<option ${s === c.secteur ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <label class="field"><span>Téléphone / WhatsApp</span><input name="tel" value="${esc(c.tel)}" placeholder="+221 77 000 00 00"></label>
      <label class="field"><span>Adresse</span><input name="adresse" value="${esc(c.adresse)}" placeholder="Quartier, ville"></label>
      <button class="btn primary block">Enregistrer</button>
    </form>`);
}

function printClient(id) {
  const c = clientById(id);
  const r = statsClient(id);
  const rows = Object.entries(r.rows).map(([tid, x]) => `<tr><td>${esc(typeById(tid)?.nom || '?')}</td><td class="num">${x.chez}</td><td class="num">${x.circuit}</td><td class="num">${x.chez + x.circuit}</td><td class="num">${x.perdus}</td><td class="num">${fmtF(x.valeur)}</td></tr>`).join('');
  const perdus = S.items.filter((it) => it.clientId === id && it.etat === 'perdu');
  printHTML(`<div class="p-doc">
    ${printHeader('Rapport de parc de linge', c.nom)}
    <table class="p-table"><thead><tr><th>Article</th><th class="num">Chez vous</th><th class="num">En blanchisserie</th><th class="num">Parc total</th><th class="num">Perdus</th><th class="num">Valeur pertes</th></tr></thead>
      <tbody>${rows}<tr class="tot"><td>Total</td><td class="num">${r.chez}</td><td class="num">${r.circuit}</td><td class="num">${r.chez + r.circuit}</td><td class="num">${r.perdus}</td><td class="num">${fmtF(r.valeur)}</td></tr></tbody></table>
    ${perdus.length ? `<h3>Articles perdus (facturables)</h3><p class="p-codes">${perdus.map((it) => `${esc(it.code)} (${esc(typeOf(it).nom)})`).join(', ')}</p>` : ''}
    ${r.dormants.length ? `<h3>Articles chez vous depuis plus de ${S.settings.alerteJours} jours</h3><p class="p-codes">Merci de nous les remettre lors de la prochaine collecte : ${r.dormants.map((it) => `${esc(it.code)} (${ageJours(it.majLe)} j)`).join(', ')}</p>` : ''}
    <div class="p-sign"><div>Pour ${esc(S.settings.entreprise)}</div><div>Pour ${esc(c.nom)}</div></div>
  </div>`);
}

/* ----- Types d'articles ----- */
function vArticles() {
  if (!S.types.length) return emptyState('Aucun type d\'article', 'Un type = une famille de linge : drap 2 places, serviette de bain, blouse médicale… Le code (3 lettres) sert de début aux codes-barres.', '<button class="btn primary" data-act="type-form">+ Nouveau type</button> <button class="btn" data-act="demo">Démonstration</button>');
  const count = {};
  S.items.forEach((it) => { if (it.etat !== 'reforme') count[it.typeId] = (count[it.typeId] || 0) + 1; });
  return `<section class="card"><div class="table-wrap"><table class="table">
    <thead><tr><th>Code</th><th>Article</th><th class="num">Lavages max</th><th class="num">Prix de remplacement</th><th class="num">Poids</th><th class="num">En parc</th><th></th></tr></thead>
    <tbody>${S.types.map((t) => `<tr><td class="mono">${esc(t.code)}</td><td>${esc(t.nom)}</td><td class="num">${fmtN(t.lavagesMax)}</td>
      <td class="num">${fmtF(t.prix)}</td><td class="num">${t.poids ? String(t.poids).replace('.', ',') + ' kg' : '—'}</td><td class="num">${fmtN(count[t.id] || 0)}</td>
      <td class="right"><button class="btn small" data-act="type-form" data-id="${t.id}">Modifier</button></td></tr>`).join('')}</tbody>
  </table></div></section>
  <p class="hint">Le prix de remplacement sert à calculer la valeur du linge perdu, à refacturer au client. Le poids servira au suivi des kilos traités.</p>`;
}

function modalType(id) {
  const t = id ? typeById(id) : { code: '', nom: '', lavagesMax: 150, prix: 0, poids: '' };
  const locked = id && S.items.some((it) => it.typeId === id);
  openModal(`<h2>${id ? 'Modifier le type' : 'Nouveau type d\'article'}</h2>
    <form data-form="type" class="form" data-id="${id || ''}">
      <label class="field"><span>Code (2 à 4 lettres)</span><input name="code" required pattern="[A-Za-z]{2,4}" maxlength="4" value="${esc(t.code)}" ${locked ? 'readonly' : ''} placeholder="DRP">
        ${locked ? '<small>Non modifiable : des articles utilisent déjà ce code.</small>' : ''}</label>
      <label class="field"><span>Nom</span><input name="nom" required value="${esc(t.nom)}" placeholder="Drap 2 places"></label>
      <label class="field"><span>Nombre de lavages maximal</span><input name="lavagesMax" type="number" min="1" required value="${t.lavagesMax}"></label>
      <label class="field"><span>Prix de remplacement (FCFA)</span><input name="prix" type="number" min="0" step="50" required value="${t.prix}"></label>
      <label class="field"><span>Poids unitaire (kg, facultatif)</span><input name="poids" type="number" min="0" step="0.05" value="${t.poids}"></label>
      <button class="btn primary block">Enregistrer</button>
      ${id && !locked ? `<button type="button" class="btn danger block" data-act="type-del" data-id="${id}">Supprimer ce type</button>` : ''}
    </form>`);
}

/* ----- Étiquettes ----- */
function vEtiquettes() {
  const lots = S.lots.slice().reverse();
  return `
  <section class="card">
    <h2>Lots créés</h2>
    ${lots.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>Date</th><th>Article</th><th>Codes</th><th class="num">Quantité</th><th>Affectation</th><th></th></tr></thead>
      <tbody>${lots.map((l) => `<tr><td>${fmtDT(l.t)}</td><td>${esc(typeById(l.typeId)?.nom || '?')}</td><td class="mono small">${esc(l.de)} → ${esc(l.a)}</td>
        <td class="num">${fmtN(l.qte)}</td><td>${l.clientId ? esc(clientName(l.clientId)) : 'Stock'}</td>
        <td class="right"><button class="btn small primary" data-act="print-lot" data-id="${l.id}">🖨️ Imprimer</button></td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="empty">Aucun lot pour l\'instant. Créez des articles depuis la page Linge.</p>'}
  </section>
  <section class="card">
    <h2>Réimprimer des étiquettes précises</h2>
    <p class="hint">Collez une liste de codes (un par ligne ou séparés par des virgules), par exemple pour remplacer des étiquettes abîmées.</p>
    <form data-form="print-codes" class="form">
      <textarea name="codes" rows="4" placeholder="DRP-000012&#10;SRV-000045"></textarea>
      <button class="btn primary">🖨️ Imprimer</button>
    </form>
  </section>
  <p class="hint">Format : planche A4 de 24 étiquettes (3 × 8, 70 × 37 mm). Pour le linge, utilisez des étiquettes textiles thermocollantes, ou des puces RFID UHF pour une lecture sans contact.</p>`;
}

function printLabels(codes) {
  const items = codes.map((c) => IDX.get(c)).filter(Boolean);
  if (!items.length) { toast('Aucun code valide à imprimer', 'err'); return; }
  printHTML(`<div class="labels">${items.map((it) => `<div class="label">
      <div class="l-top"><span>${esc(S.settings.entreprise)}</span><span>${esc(typeOf(it).nom)}</span></div>
      ${Code128.svg(it.code, { height: 40 })}
      <div class="l-code">${esc(it.code)}</div></div>`).join('')}</div>`);
}

/* ----- Paramètres ----- */
function vParametres() {
  const st = S.settings;
  let taille = 0;
  try { taille = (localStorage.getItem(STORE_KEY) || '').length; } catch (e) { /* ignore */ }
  return `
  <section class="card">
    <h2>Entreprise et alertes</h2>
    <form data-form="settings" class="form">
      <label class="field"><span>Nom de l'entreprise (imprimé sur les étiquettes et les bons)</span><input name="entreprise" required value="${esc(st.entreprise)}"></label>
      <label class="field"><span>Alerte « linge dormant » après (jours chez le client)</span><input name="alerteJours" type="number" min="1" value="${st.alerteJours}"></label>
      <label class="field"><span>Alerte « fin de vie » à (% du nombre de lavages max)</span><input name="seuilFinVie" type="number" min="10" max="100" value="${st.seuilFinVie}"></label>
      <button class="btn primary">Enregistrer</button>
    </form>
  </section>
  <section class="card">
    <h2>Sauvegarde des données</h2>
    <p class="hint">Les données restent sur cet appareil (${fmtN(S.items.length)} articles, ${Math.round(taille / 1024)} Ko). Exportez une sauvegarde chaque semaine, ou pour transférer vers un autre appareil.</p>
    <div class="row-btns">
      <button class="btn primary" data-act="export-json">⬇️ Exporter la sauvegarde</button>
      <label class="btn">⬆️ Importer une sauvegarde<input type="file" accept=".json,application/json" data-act-change="import-json" hidden></label>
      <button class="btn" data-act="export-csv">📄 Exporter le linge (Excel / CSV)</button>
    </div>
  </section>
  <section class="card">
    <h2>Démonstration et remise à zéro</h2>
    <div class="row-btns">
      <button class="btn" data-act="demo">Charger les données de démonstration</button>
      <button class="btn danger" data-act="reset">Tout effacer</button>
    </div>
  </section>`;
}

function vPlus() {
  return `<div class="plus-grid">
    <a class="card plus-item" href="#articles"><span>🏷️</span><strong>Types d'articles</strong><small>Draps, serviettes, blouses…</small></a>
    <a class="card plus-item" href="#etiquettes"><span>🖨️</span><strong>Étiquettes</strong><small>Imprimer les codes-barres</small></a>
    <a class="card plus-item" href="#parametres"><span>⚙️</span><strong>Paramètres</strong><small>Entreprise, alertes, sauvegarde</small></a>
  </div>`;
}

function emptyState(titre, texte, btns) {
  return `<section class="card empty-state"><h2>${esc(titre)}</h2><p>${esc(texte)}</p><div class="row-btns">${btns}</div></section>`;
}

/* ---------------------------------------------------------
   6. Actions (délégation d'événements)
   --------------------------------------------------------- */
function download(name, content, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const ACTS = {
  'close-modal': closeModal,
  demo() {
    if (S.items.length && !confirm('Remplacer toutes les données actuelles par la démonstration ?')) return;
    S = demoData(); reindex(); saveNow(); resetSession('collecte');
    toast('Données de démonstration chargées', 'ok');
    location.hash === '#tableau' ? rerender() : (location.hash = '#tableau');
  },
  reset() {
    if (!confirm('Effacer définitivement toutes les données de cet appareil ?')) return;
    if (!confirm('Dernière confirmation : tout sera supprimé. Continuer ?')) return;
    S = blank(); reindex(); saveNow(); resetSession('collecte');
    toast('Données effacées'); location.hash = '#tableau'; rerender();
  },
  'scan-action'(el) {
    if (el.dataset.id === SESSION.action) return;
    const n = SESSION.entries.length;
    resetSession(el.dataset.id); rerender();
    if (n) toast(`Lot précédent terminé (${n} article${n > 1 ? 's' : ''})`, 'ok');
  },
  camera: toggleCamera,
  'print-bon': printBon,
  'nouveau-lot'() { resetSession(); rerender(); toast('Lot terminé', 'ok'); },
  'annuler-scan'(el, e) {
    e.stopPropagation();
    // Retire seulement du lot affiché : le mouvement reste dans l'historique de l'article.
    SESSION.entries = SESSION.entries.filter((x) => x.code !== el.dataset.code);
    SESSION.codes.delete(el.dataset.code);
    renderSession();
    toast('Retiré du lot (le mouvement reste dans l\'historique de l\'article)');
  },
  'filtre-etape'(el, e) { e.preventDefault(); LF = { q: '', type: '', client: '', statut: el.dataset.id, alerte: '' }; location.hash = '#linge'; },
  'filtre-alerte'(el) { LF = { q: '', type: '', client: '', statut: '', alerte: el.dataset.id }; closeModal(); location.hash = '#linge'; if (current === 'linge') rerender(); },
  'voir-linge-client'(el) { LF = { q: '', type: '', client: el.dataset.id, statut: '', alerte: '' }; location.hash = '#linge'; },
  'reset-filtres'() { LF = { q: '', type: '', client: '', statut: '', alerte: '' }; rerender(); },
  'creer-form': modalCreer,
  'client-form'(el) { modalClient(el.dataset.id); },
  'type-form'(el) { modalType(el.dataset.id); },
  'type-del'(el) {
    if (!confirm('Supprimer ce type d\'article ?')) return;
    S.types = S.types.filter((t) => t.id !== el.dataset.id); save(); closeModal(); rerender();
  },
  'client-del'(el) {
    const id = el.dataset.id;
    const n = S.items.filter((it) => it.clientId === id && it.etat === 'actif').length;
    if (!confirm(n ? `${n} articles actifs sont rattachés à ce client. Ils seront remis « sans client ». Supprimer quand même ?` : 'Supprimer ce client ?')) return;
    S.items.forEach((it) => { if (it.clientId === id) it.clientId = null; });
    S.clients = S.clients.filter((c) => c.id !== id); save(); location.hash = '#clients';
  },
  'print-client'(el) { printClient(el.dataset.id); },
  etat(el) {
    const it = IDX.get(el.dataset.code);
    const v = el.dataset.id;
    if (v === 'actif') { it.etat = 'actif'; logEvent(it, 'reactivation'); }
    else {
      if (!confirm(v === 'perdu' ? `Déclarer ${it.code} perdu ? Sa valeur (${fmtF(typeOf(it).prix)}) sera comptée dans les pertes du client.` : `Réformer ${it.code} ? Il sera retiré du circuit.`)) return;
      it.etat = v; logEvent(it, v);
    }
    save(); modalArticle(it.code); refreshBehindModal();
  },
  'print-one'(el) { printLabels([el.dataset.code]); },
  'print-lot'(el) { printLabels(S.items.filter((it) => it.lot === el.dataset.id).map((it) => it.code)); },
  'etiquettes-filtre'() {
    const list = filtrerLinge();
    if (list.length > 480 && !confirm(`Imprimer ${list.length} étiquettes (${Math.ceil(list.length / 24)} pages) ?`)) return;
    printLabels(list.map((it) => it.code));
  },
  'export-json'() {
    download(`lingetrace-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(S), 'application/json');
    toast('Sauvegarde exportée', 'ok');
  },
  'export-csv'() {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Code', 'Article', 'Client', 'Étape', 'État', 'Lavages', 'Lavages max', 'Valeur (FCFA)', 'Mis en service', 'Dernier mouvement'].map(q).join(';')];
    S.items.forEach((it) => {
      const ty = typeOf(it);
      lines.push([it.code, ty.nom, clientName(it.clientId), etapeInfo(it.etape).label, it.etat === 'actif' ? 'Actif' : ETATS[it.etat].label, it.lavages, ty.lavagesMax, ty.prix, fmtD(it.creeLe), fmtDT(it.majLe)].map(q).join(';'));
    });
    download(`lingetrace-linge-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  },
};

// Après une modification dans la fenêtre modale, on rafraîchit la page en dessous.
function refreshBehindModal() {
  const body = $('#modal-body').innerHTML;
  const open = !$('#modal').hidden;
  rerender();
  if (open) { $('#modal-body').innerHTML = body; $('#modal').hidden = false; }
}

const CHANGES = {
  'scan-client'(el) { SESSION.clientId = el.value; renderSession(); $('#scan-input')?.focus(); },
  'import-json'(el) {
    const f = el.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const d = JSON.parse(rd.result);
        if (d.version !== 1 || !Array.isArray(d.items) || !Array.isArray(d.types)) throw new Error('format');
        if (!confirm(`Remplacer les données actuelles par cette sauvegarde (${d.items.length} articles) ?`)) return;
        S = Object.assign(blank(), d); reindex(); saveNow(); toast('Sauvegarde importée', 'ok'); rerender();
      } catch (e) { toast('Fichier invalide : ce n\'est pas une sauvegarde LingeTrace', 'err'); }
    };
    rd.readAsText(f);
  },
};

const FORMS = {
  scan(f) { const v = f.code.value; f.code.value = ''; handleCode(v); f.code.focus(); },
  creer(f, d) {
    const qte = Math.max(1, Math.min(2000, parseInt(d.get('qte'), 10) || 0));
    const lot = creerArticles(d.get('typeId'), qte, d.get('clientId'));
    closeModal(); rerender();
    toast(`${qte} articles créés (${lot.de} → ${lot.a})`, 'ok', { label: '🖨️ Étiquettes', fn: () => ACTS['print-lot']({ dataset: { id: lot.id } }) });
  },
  client(f, d) {
    const data = { nom: d.get('nom').trim(), secteur: d.get('secteur'), tel: d.get('tel').trim(), adresse: d.get('adresse').trim() };
    if (f.dataset.id) Object.assign(clientById(f.dataset.id), data);
    else S.clients.push({ id: uid(), ...data });
    save(); closeModal(); rerender(); toast('Client enregistré', 'ok');
  },
  type(f, d) {
    const code = d.get('code').trim().toUpperCase();
    const id = f.dataset.id;
    if (S.types.some((t) => t.code === code && t.id !== id)) { toast(`Le code ${code} est déjà utilisé`, 'err'); return; }
    const data = { code, nom: d.get('nom').trim(), lavagesMax: +d.get('lavagesMax'), prix: +d.get('prix'), poids: d.get('poids') ? +d.get('poids') : '' };
    if (id) Object.assign(typeById(id), data);
    else S.types.push({ id: uid(), ...data });
    save(); closeModal(); rerender(); toast('Type enregistré', 'ok');
  },
  affecter(f, d) {
    const it = IDX.get(f.dataset.code);
    const cid = d.get('clientId') || null;
    if (cid === it.clientId) return;
    it.clientId = cid;
    logEvent(it, 'affectation', { n: cid ? 'Vers ' + clientName(cid) : 'Sans client' });
    save(); modalArticle(it.code); refreshBehindModal(); toast('Article réaffecté', 'ok');
  },
  settings(f, d) {
    S.settings.entreprise = d.get('entreprise').trim() || 'Ma Blanchisserie';
    S.settings.alerteJours = Math.max(1, +d.get('alerteJours') || 30);
    S.settings.seuilFinVie = Math.min(100, Math.max(10, +d.get('seuilFinVie') || 90));
    save(); rerender(); toast('Paramètres enregistrés', 'ok');
  },
  'print-codes'(f, d) {
    printLabels(d.get('codes').split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter(Boolean));
  },
};

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]');
  if (a && ACTS[a.dataset.act]) { ACTS[a.dataset.act](a, e); return; }
  const item = e.target.closest('[data-item]');
  if (item) { modalArticle(item.dataset.item); return; }
  const row = e.target.closest('[data-href]');
  if (row) location.hash = row.dataset.href;
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-act-change]');
  if (el && CHANGES[el.dataset.actChange]) CHANGES[el.dataset.actChange](el, e);
});
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-filter]');
  if (!el) return;
  LF[el.dataset.filter] = el.value;
  $('#linge-results').innerHTML = renderLingeTable();
});
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (!f.dataset.form || !FORMS[f.dataset.form]) return;
  e.preventDefault();
  FORMS[f.dataset.form](f, new FormData(f));
});

/* ---------------------------------------------------------
   7. Données de démonstration (entreprises fictives)
   --------------------------------------------------------- */
function demoData() {
  const d = blank();
  d.settings.entreprise = 'Blanchisserie Téranga Pro';
  const T = (code, nom, lavagesMax, prix, poids) => { const t = { id: uid(), code, nom, lavagesMax, prix, poids }; d.types.push(t); return t; };
  const drp = T('DRP', 'Drap 2 places', 200, 9000, 0.9);
  const hct = T('HCT', 'Housse de couette', 200, 15000, 1.2);
  const tai = T('TAI', 'Taie d\'oreiller', 250, 2500, 0.2);
  const srv = T('SRV', 'Serviette de bain', 150, 6000, 0.6);
  const pgn = T('PGN', 'Peignoir', 120, 18000, 1.3);
  const blm = T('BLM', 'Blouse médicale', 150, 8500, 0.4);
  const tcu = T('TCU', 'Tenue de cuisine', 120, 12000, 0.7);
  const nap = T('NAP', 'Nappe de restaurant', 180, 7000, 0.5);

  const C = (nom, secteur, adresse, tel, parc) => { const c = { id: uid(), nom, secteur, adresse, tel }; d.clients.push(c); return { c, parc }; };
  const plan = [
    C('Hôtel Baobab Bleu', 'Hôtellerie', 'Saly Portudal', '+221 77 000 00 01', [[drp, 60], [hct, 30], [tai, 60], [srv, 50], [pgn, 15]]),
    C('Clinique Sainte-Aïda', 'Santé', 'Dakar Plateau', '+221 77 000 00 02', [[drp, 40], [tai, 30], [blm, 45]]),
    C('Résidence Les Filaos', 'Hôtellerie', 'Ngor, Dakar', '+221 77 000 00 03', [[drp, 30], [tai, 30], [srv, 30]]),
    C('Restaurant Le Thiof d\'Or', 'Restauration', 'Mermoz, Dakar', '+221 77 000 00 04', [[nap, 35], [tcu, 12]]),
    C('Conserverie du Cap-Vert', 'Industrie', 'Rufisque', '+221 77 000 00 05', [[tcu, 40]]),
  ];

  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const pick = (weights) => { let r = Math.random() * weights.reduce((s, w) => s + w[1], 0); for (const [v, w] of weights) { if ((r -= w) <= 0) return v; } return weights[0][0]; };
  const t0 = now();
  const etapesPoids = [['client', 58], ['collecte', 5], ['tri', 5], ['lavage', 5], ['sechage', 4], ['finition', 6], ['pret', 12]];
  const seq = {};

  const mk = (ty, clientId, etape) => {
    seq[ty.code] = (seq[ty.code] || 0) + 1;
    const creeLe = t0 - rnd(20, 420) * DAY;
    const ageMax = Math.max(1, Math.floor((t0 - creeLe) / DAY));
    // Usure : la plupart en milieu de vie, quelques-uns proches de la fin.
    const lavages = Math.random() < 0.07 ? rnd(Math.floor(ty.lavagesMax * 0.9), ty.lavagesMax) : rnd(0, Math.min(Math.floor(ty.lavagesMax * 0.8), ageMax));
    let majLe = t0 - rnd(0, etape === 'client' ? 9 : 2) * DAY - rnd(0, 8) * 36e5;
    if (etape === 'client' && Math.random() < 0.06) majLe = t0 - rnd(32, 80) * DAY;
    const it = { code: `${ty.code}-${pad(seq[ty.code])}`, typeId: ty.id, clientId, etape, etat: 'actif', lavages, creeLe, majLe, lot: null, historique: [] };
    it.historique.push({ t: creeLe, a: 'creation', c: clientId, n: 'Mise en service' });
    // Reconstitue quelques mouvements récents cohérents avec l'étape actuelle.
    const cycle = ['client', 'collecte', 'tri', 'lavage', 'sechage', 'finition', 'pret', 'client'];
    const end = etape === 'stock' ? -1 : cycle.lastIndexOf(etape);
    if (end > 0) {
      let t = majLe - (end + 1) * 3 * 36e5;
      for (let k = 1; k <= end; k++) {
        t += 3 * 36e5;
        it.historique.push({ t: k === end ? majLe : t, a: cycle[k], c: clientId });
      }
    }
    d.items.push(it);
    return it;
  };

  for (const { c, parc } of plan) {
    for (const [ty, n] of parc) {
      for (let k = 0; k < n; k++) {
        const it = mk(ty, c.id, pick(etapesPoids));
        if (Math.random() < 0.025) { it.etat = 'perdu'; it.etape = 'client'; it.historique.push({ t: it.majLe, a: 'perdu', c: c.id }); }
      }
    }
  }
  // Réserve en stock usine.
  [[drp, 25], [srv, 20], [tai, 20], [blm, 10], [tcu, 10]].forEach(([ty, n]) => { for (let k = 0; k < n; k++) mk(ty, null, 'stock'); });
  // Quelques articles réformés.
  d.items.slice(0, 400).filter((_, i) => i % 97 === 5).forEach((it) => { it.etat = 'reforme'; it.historique.push({ t: it.majLe, a: 'reforme', c: it.clientId }); });

  // Lots d'origine (un par type) pour la page Étiquettes.
  d.types.forEach((ty) => {
    const its = d.items.filter((it) => it.typeId === ty.id);
    if (!its.length) return;
    const lot = { id: uid(), typeId: ty.id, de: its[0].code, a: its[its.length - 1].code, qte: its.length, t: Math.min(...its.map((i) => i.creeLe)), clientId: null };
    its.forEach((it) => { it.lot = lot.id; });
    d.lots.push(lot);
  });

  d.seq = seq;
  d.journal = d.items.flatMap((it) => it.historique.filter((h) => h.a !== 'creation').map((h) => ({ t: h.t, code: it.code, a: h.a, c: h.c })))
    .filter((j) => j.t > t0 - 14 * DAY && j.t <= t0).sort((a, b) => a.t - b.t).slice(-3000);
  return d;
}

/* ---------------------------------------------------------
   8. Démarrage
   --------------------------------------------------------- */
route();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* hors ligne non disponible */ });
}
