/* Bar Badminton Club – application (prototype v0.1)
 * Une seule page, sans outil de construction : ce fichier est servi tel quel.
 */
'use strict';

const CFG = window.BAR_CONFIG || {};
const VERSION = '0.14.0';
const LIEUX = ['Thuin', 'Thuillies'];
const K = { session: 'bar.session', cache: 'bar.cache', queue: 'bar.queue', failed: 'bar.failed', draft: 'bar.draft' };

/* ---------------- État ---------------- */

const S = {
  screen: 'loading',          // loading | login | pending | blocked | main | config
  session: lire(K.session),
  user: null,
  data: lire(K.cache),        // dernier chargement (produits, clients, stocks…)
  queue: lire(K.queue) || [], // ventes validées pas encore reçues par le serveur
  failed: lire(K.failed) || [], // ventes refusées par le serveur (à refaire)
  sale: venteAuDemarrage(),
  view: 'home',               // home | sale : on arrive toujours sur le menu
  ui: { category: null, search: '', clientSearch: '', cartOpen: false, menuOpen: false, modal: null, busy: false, loginError: '' },
  netFail: false,
  envoyees: [],               // ventes envoyées depuis le dernier chargement (stock affiché)
  toast: null,
  installPrompt: null,
  ardoises: null,             // liste chargée depuis le serveur (écran Ardoises)
  hist: { list: null, loading: false, error: '', search: '', loc: 'Tous', periode: '7', shown: 40, open: null },
  edit: null,
  acc: { tab: 'users', users: null, settings: null, loading: false, error: '', search: '' },
  prod: { list: null, categories: [], loading: false, error: '', search: '', cat: '', inactifs: false, form: null },
  conf: { info: null, loading: false, error: '', resultat: null, pay: null, key: '', env: null },
  qr: null,                   // paiement QR Bancontact en cours                 // vente en cours de modification (depuis l'historique)
  st: { tab: 'etat', inactifs: false, search: '', cat: null, alertes: false, mode: 'entree', location: null, from: 'Thuin', to: 'Thuillies', date: null, comment: '', items: {} },
  ard: { search: '', loc: 'Tous', open: null, selected: {}, payment: null, loading: false, error: '' },
};

// Le vendredi, on est à Thuillies ; les autres jours, à Thuin.
function lieuParDefaut(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d).getDay() === 5 ? 'Thuillies' : 'Thuin';
}

// Reprend la vente commencée seulement si le panier contient quelque chose ;
// sinon, nouvelle vente à la date du jour.
function venteAuDemarrage() {
  const v = lire(K.draft);
  return v && v.items && Object.keys(v.items).length ? v : nouvelleVente();
}

function nouvelleVente() {
  const date = jourDuBar();
  return {
    date: date,
    location: lieuParDefaut(date),
    clientId: null,
    items: {},
    payment: null,
    step: 'details',
  };
}

/* ---------------- Outils ---------------- */

function lire(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
function ecrire(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage plein */ } }
function aujourdhui() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
// « Journée du bar » : de 8h00 à 8h00 le lendemain. Avant 8h du matin, on est encore dans la soirée de la veille.
function jourDuBar() {
  const d = new Date(Date.now() - 8 * 3600000); // 8h = fin de la soirée
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function soireeEnCours(iso) { return iso === jourDuBar() && iso !== aujourdhui(); }
const JOURS_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function noteSoiree(iso) {
  if (!soireeEnCours(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `<p class="small note">🌙 Soirée du ${JOURS_FR[new Date(y, m - 1, d).getDay()]} ${dateFr(iso)} : après minuit, la vente compte pour la soirée (jusqu'à 8h).</p>`;
}
const fmtEuro = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
function euro(n) { return fmtEuro.format(n || 0); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function sansAccent(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function dateFr(iso) { const [y, m, d] = iso.split('-'); return d + '/' + m + '/' + y; }
function idVente() { return 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8); }
function enLigne() { return navigator.onLine && !S.netFail; }
const ROLES = { master: 'Administrateur Master', admin: 'Administrateur', volunteer: 'Serveur / Bénévole', pending: 'En attente' };

function sauverVente() { if (!S.edit) ecrire(K.draft, S.sale); } // une modification n'écrase pas la vente en cours
function client() { return S.data && S.data.clients.find(c => c.id === S.sale.clientId) || null; }
function estExterne(c) { return !!c && (c.id === 'c_ext' || sansAccent(c.name) === 'externe'); }
function produit(id) { return S.data && S.data.products.find(p => p.id === id); }
function prix(p) {
  // En modification, un produit déjà présent garde son prix d'origine (sauf changement de tarif)
  if (S.edit && S.edit.prix[p.id] !== undefined && estExterne(client()) === S.edit.externeOrig) return S.edit.prix[p.id];
  return estExterne(client()) ? p.price2 : p.price1;
}
function actifIci(p) { return S.sale.location === 'Thuin' ? p.activeThuin : p.activeThuillies; }
function stockDe(id) {
  const s = S.data && S.data.stock && S.data.stock[id];
  if (!s) return null;
  const lieu = S.sale.location;
  const min = lieu === 'Thuin' ? s.minThuin : s.minThuillies;
  // Stock du serveur, moins les ventes faites sur cet appareil depuis le dernier chargement
  let qte = s[lieu] || 0;
  S.envoyees.concat(S.queue).forEach(v => {
    if (v.location === lieu) v.lines.forEach(l => { if (l.product_id === id) qte -= l.quantity; });
  });
  return { qte: qte, bas: min != null && qte < min };
}
function lignesPanier() {
  return Object.keys(S.sale.items).filter(id => S.sale.items[id] > 0 && produit(id)).map(id => {
    const p = produit(id), q = S.sale.items[id];
    return { p: p, q: q, st: Math.round(prix(p) * q * 100) / 100 };
  });
}
function totalPanier() { return Math.round(lignesPanier().reduce((t, l) => t + l.st, 0) * 100) / 100; }
function nbArticles() { return lignesPanier().reduce((t, l) => t + l.q, 0); }

/* ---------------- Serveur ---------------- */

class ErreurApi extends Error { constructor(code, message) { super(message); this.code = code; } }

async function api(action, corps, delai) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), delai || 25000);
  let rep, data;
  try {
    rep = await fetch(CFG.API_URL, {
      method: 'POST',
      // text/plain : évite une vérification préalable que Apps Script ne sait pas gérer
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action: action, session: S.session }, corps || {})),
      signal: ctrl.signal,
      redirect: 'follow',
    });
    data = await rep.json();
  } catch (e) {
    S.netFail = true;
    throw new ErreurApi('NETWORK', 'Pas de réseau');
  } finally {
    clearTimeout(t);
  }
  S.netFail = false;
  if (data.session) { S.session = data.session; ecrire(K.session, data.session); }
  if (data.user) S.user = data.user;
  if (!data.ok) throw new ErreurApi(data.error || 'SERVER', data.message || 'Erreur du serveur');
  return data;
}

function erreurSession(e) {
  if (e.code === 'AUTH_REQUIRED' || e.code === 'AUTH_EXPIRED' || e.code === 'AUTH_INVALID') {
    S.session = null; ecrire(K.session, null); S.screen = 'login';
    S.ui.loginError = e.message; render(); return true;
  }
  if (e.code === 'BLOCKED') { S.session = null; ecrire(K.session, null); S.screen = 'blocked'; render(); return true; }
  if (e.code === 'PENDING') { S.screen = 'pending'; render(); return true; }
  return false;
}

async function charger(silencieux) {
  try {
    const d = await api('bootstrap');
    if (d.pending) { S.screen = 'pending'; render(); return; }
    S.data = d; S.envoyees = []; ecrire(K.cache, S.data); S.erreurServeur = null;
    if (S.screen !== 'main') S.screen = 'main';
    if (!S.ui.category || S.data.categories.indexOf(S.ui.category) < 0) S.ui.category = S.data.categories[0] || null;
    render();
  } catch (e) {
    if (erreurSession(e)) return;
    // Le serveur a répondu mais refuse : on le dit clairement (jamais d'échec silencieux)
    S.erreurServeur = e.code === 'NETWORK' ? null : { code: e.code, message: e.message };
    if (S.data) { S.screen = 'main'; render(); } // on continue avec le dernier chargement
    else if (!silencieux) { S.screen = 'main'; render(); }
  }
}

/* ---------------- Connexion Google ---------------- */

function preparerGoogle(essai) {
  const zone = document.getElementById('gbtn');
  if (!zone) return;
  if (!(window.google && google.accounts && google.accounts.id)) {
    if ((essai || 0) > 50) { S.ui.loginError = 'Impossible de charger la connexion Google. Vérifiez le réseau.'; render(); return; }
    setTimeout(() => preparerGoogle((essai || 0) + 1), 200);
    return;
  }
  google.accounts.id.initialize({
    client_id: CFG.GOOGLE_CLIENT_ID,
    callback: surIdentifiantGoogle,
    ux_mode: 'popup',
    cancel_on_tap_outside: true,
  });
  google.accounts.id.renderButton(zone, { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'fr', width: 260 });
}

async function surIdentifiantGoogle(r) {
  S.ui.busy = true; S.ui.loginError = ''; render();
  try {
    const d = await api('login', { idToken: r.credential });
    S.session = d.session; ecrire(K.session, d.session); S.user = d.user;
    S.ui.busy = false; S.view = 'home';
    if (d.user.role === 'pending') { S.screen = 'pending'; render(); return; }
    S.screen = S.data ? 'main' : 'loading'; render();
    await charger();
    envoyerFile();
  } catch (e) {
    S.ui.busy = false;
    if (e.code === 'BLOCKED') { S.screen = 'blocked'; render(); return; }
    S.ui.loginError = e.code === 'NETWORK' ? 'Pas de réseau : la connexion demande Internet.' : e.message;
    render();
  }
}

function deconnecter(force) {
  if (S.queue.length && !force) {
    S.ui.modal = { type: 'logout' }; S.ui.menuOpen = false; render(); return;
  }
  S.session = null; S.user = null; ecrire(K.session, null);
  try { google.accounts.id.disableAutoSelect(); } catch (e) { /* pas chargé */ }
  S.ui.modal = null; S.ui.menuOpen = false; S.screen = 'login'; render();
}

/* ---------------- Ventes ---------------- */

function estPaiementQr(m) { return sansAccent(m).indexOf('qr') >= 0; }
// QR dynamique : activé, en ligne, nouvelle vente (pas une modification)
function qrDynamiqueDispo() { return !!(S.data && S.data.qrDynamique) && !S.edit && enLigne() && estPaiementQr(S.sale.payment); }

async function validerVente(opts) {
  if (S.edit) return enregistrerModif();
  const c = client();
  const lignes = lignesPanier();
  if (!c || !lignes.length || !S.sale.payment || S.ui.busy) return;
  const vente = (opts && opts.vente) || {
    id: idVente(), date: S.sale.date, location: S.sale.location, client_id: c.id,
    payment_method: S.sale.payment, lines: lignes.map(l => ({ product_id: l.p.id, quantity: l.q })),
    total: totalPanier(), client_name: c.name,
  };
  if (!(opts && (opts.vente || opts.sansQr)) && qrDynamiqueDispo()) return lancerQr(vente);
  S.ui.busy = true; render();
  try {
    await api('createSale', { sale: vente });
    S.envoyees.push(vente);
    ajouterArdoiseLocale(vente);
    finVente(vente, (vente.bancontact_payment_id ? '✓ Paiement Bancontact reçu · ' : 'Vente enregistrée · ') + euro(vente.total), 'ok');
    setTimeout(() => charger(true), 1500);
  } catch (e) {
    if (e.code === 'NETWORK' || e.code === 'BUSY' || e.code === 'SCRIPT_AUTH' || ['AUTH_REQUIRED', 'AUTH_EXPIRED', 'AUTH_INVALID'].indexOf(e.code) >= 0) {
      // Filet de sécurité : la vente est gardée sur l'appareil et renvoyée automatiquement.
      vente.offline = e.code === 'NETWORK';
      S.queue.push(vente); ecrire(K.queue, S.queue); ajouterArdoiseLocale(vente);
      if (e.code === 'SCRIPT_AUTH') S.erreurServeur = { code: e.code, message: e.message };
      finVente(vente, e.code === 'NETWORK' || e.code === 'BUSY' || e.code === 'SCRIPT_AUTH'
        ? (e.code === 'SCRIPT_AUTH' ? 'Serveur à réautoriser : vente gardée sur l\'appareil, envoi automatique dès que c\'est réglé' : 'Pas de réseau : vente gardée sur l\'appareil, envoi automatique dès que possible')
        : 'Session expirée : vente gardée sur l\'appareil, reconnectez-vous pour l\'envoyer', 'warn');
      erreurSession(e);
    } else {
      S.ui.busy = false;
      if (!erreurSession(e)) notifier(e.message, 'error');
    }
  }
}

/* ---------------- QR code Bancontact ---------------- */

let minuterieQr = null, sondageQr = null;
const TEXTES_QR = {
  PENDING: 'En attente du scan…', IDENTIFIED: 'QR scanné : le client confirme le paiement…', AUTHORIZED: 'Paiement autorisé, finalisation…',
  SUCCEEDED: 'Paiement reçu ✓', PENDING_MERCHANT_ACKNOWLEDGEMENT: 'Paiement reçu ✓',
  AUTHORIZATION_FAILED: 'Paiement refusé par la banque du client.', FAILED: 'Le paiement a échoué.',
  CANCELLED: 'Paiement annulé.', EXPIRED: 'QR expiré (2 minutes).',
};
const QR_FINAL_KO = ['AUTHORIZATION_FAILED', 'FAILED', 'CANCELLED', 'EXPIRED', 'VOIDED'];

function arreterQr() { clearInterval(minuterieQr); clearInterval(sondageQr); minuterieQr = sondageQr = null; }

async function lancerQr(vente) {
  arreterQr();
  S.qr = { vente: vente, status: 'CREATING', error: '' };
  S.ui.modal = { type: 'qr' }; render();
  try {
    const d = await api('qrCreate', { sale: vente });
    Object.assign(S.qr, { paymentId: d.paymentId, img: d.qr, total: d.total, status: d.status || 'PENDING',
      fin: d.expiresAt ? Date.parse(d.expiresAt) : Date.now() + 120000 });
    vente.total = d.total; // montant calculé par le serveur
    minuterieQr = setInterval(() => { if (S.ui.modal && S.ui.modal.type === 'qr') render(); }, 1000);
    sondageQr = setInterval(sonderQr, 2500);
  } catch (e) {
    if (erreurSession(e)) { S.qr = null; return; }
    S.qr.status = 'ERROR'; S.qr.error = e.code === 'NETWORK' ? 'Pas de réseau : impossible de créer le QR.' : e.message;
  }
  render();
}

async function sonderQr() {
  const q = S.qr;
  if (!q || !q.paymentId || q.enCours) return;
  q.enCours = true;
  try {
    const d = await api('qrStatus', { paymentId: q.paymentId });
    if (S.qr !== q) return;
    q.status = d.status; q.reseau = '';
    if (d.status === 'SUCCEEDED' || d.status === 'PENDING_MERCHANT_ACKNOWLEDGEMENT') {
      arreterQr();
      S.ui.modal = null; S.qr = null;
      if (q.kind === 'ardoise') { await reglerArdoises({ sel: q.sel, bancontact: { paymentId: q.paymentId, reference: q.reference } }); return; }
      q.vente.bancontact_payment_id = q.paymentId;
      await validerVente({ vente: q.vente });
      return;
    }
    if (QR_FINAL_KO.indexOf(d.status) >= 0 || (d.status === 'PENDING' && Date.now() > q.fin + 5000)) {
      if (d.status === 'PENDING') q.status = 'EXPIRED';
      arreterQr();
    }
  } catch (e) {
    if (S.qr === q) q.reseau = e.code === 'NETWORK' ? 'Connexion perdue, nouvel essai…' : e.message;
  } finally {
    q.enCours = false;
    if (S.qr === q) render();
  }
}

function fermerQr(annuler) {
  const q = S.qr;
  arreterQr();
  if (annuler && q && q.paymentId && ['PENDING', 'IDENTIFIED'].indexOf(q.status) >= 0) api('qrCancel', { paymentId: q.paymentId }).catch(() => {});
  S.qr = null; S.ui.modal = null;
}

function vueQr() {
  const q = S.qr;
  if (!q) return '';
  const reste = q.fin ? Math.max(0, Math.round((q.fin - Date.now()) / 1000)) : 0;
  const fini = QR_FINAL_KO.indexOf(q.status) >= 0 || q.status === 'ERROR';
  return `<h2>Paiement Bancontact</h2>
    <div class="qrbox">
      ${q.kind === 'ardoise' ? `<div class="small muted">Ardoise de ${esc(q.sel.c.clientName)}</div>` : ''}
      <div class="qrmontant">${euro(q.total != null ? q.total : q.vente.total)}</div>
      ${q.status === 'CREATING' ? '<div class="spinner"></div><p class="muted">Création du QR code…</p>'
        : q.img && !fini ? `<img class="qrimg" src="${esc(q.img)}" alt="QR code Bancontact" width="260" height="260">
          <p class="qrstatus ${q.status === 'IDENTIFIED' || q.status === 'AUTHORIZED' ? 'go' : ''}">${esc(TEXTES_QR[q.status] || q.status)}</p>
          <p class="small muted">Valable encore ${Math.floor(reste / 60)}:${String(reste % 60).padStart(2, '0')}${q.reseau ? ' · ' + esc(q.reseau) : ''}</p>`
        : `<p class="note ${q.status === 'ERROR' ? 'error' : 'warn'}">${esc(q.error || TEXTES_QR[q.status] || q.status)}</p>`}
    </div>
    <div class="row end gap wrap">
      ${fini ? '<button class="btn primary" data-act="qrretry">Nouveau QR</button>' : ''}
      <button class="btn ghost" data-act="qrclose">${fini ? 'Retour au panier' : 'Annuler'}</button>
    </div>
    <button class="link small" data-act="qrmanual">Le client a payé autrement (QR du comptoir…) : enregistrer sans vérification</button>`;
}

function ajouterArdoiseLocale(v) {
  if (!S.data || sansAccent(v.payment_method) !== 'impaye') return;
  S.data.ardoises = S.data.ardoises || {};
  S.data.ardoises[v.client_id] = Math.round(((S.data.ardoises[v.client_id] || 0) + v.total) * 100) / 100;
}
function ardoiseDe(c) { return c && S.data && S.data.ardoises ? (S.data.ardoises[c.id] || 0) : 0; }

/* ---------------- Ardoises ---------------- */

async function chargerArdoises() {
  S.ard.loading = true; S.ard.error = ''; render();
  try {
    const d = await api('ardoises');
    S.ardoises = d.ardoises;
    // Met aussi à jour les totaux affichés dans l'écran de vente
    if (S.data) { S.data.ardoises = {}; d.ardoises.forEach(c => { S.data.ardoises[c.clientId] = c.total; }); }
  } catch (e) {
    if (erreurSession(e)) return;
    S.ard.error = e.code === 'NETWORK' ? 'Les ardoises demandent une connexion Internet.' : e.message;
  }
  S.ard.loading = false; render();
}

function ventesVisibles(c) {
  return S.ard.loc === 'Tous' ? c.sales : c.sales.filter(v => v.location === S.ard.loc);
}

function ouvrirArdoise(clientId) {
  if (S.ard.open === clientId) { S.ard.open = null; return; }
  const c = S.ardoises.find(x => x.clientId === clientId);
  S.ard.open = clientId; S.ard.payment = null; S.ard.selected = {};
  ventesVisibles(c).forEach(v => { S.ard.selected[v.id] = true; }); // toutes cochées par défaut
  rafraichirArdoiseOuverte(); // la liste a pu changer sur un autre appareil
}

/** Recharge les ardoises sans fermer celle qui est ouverte ; signale ce qui a été ajouté ou réglé ailleurs. */
async function rafraichirArdoiseOuverte(forcerMessage) {
  const ouvert = S.ard.open;
  const avant = S.ardoises && S.ardoises.find(x => x.clientId === ouvert);
  const idsAvant = {};
  if (avant) avant.sales.forEach(v => { idsAvant[v.id] = true; });
  let d;
  try { d = await api('ardoises'); } catch (e) { if (!erreurSession(e)) S.ard.error = ''; return; }
  S.ardoises = d.ardoises;
  if (S.data) { S.data.ardoises = {}; d.ardoises.forEach(c => { S.data.ardoises[c.clientId] = c.total; }); }
  const apres = S.ardoises.find(x => x.clientId === ouvert);
  if (S.ard.open !== ouvert) { render(); return; }
  if (!apres) { S.ard.open = null; notifier('Cette ardoise vient d\'être réglée sur un autre appareil.', 'info'); render(); return; }
  const nouvelles = ventesVisibles(apres).filter(v => !idsAvant[v.id]);
  nouvelles.forEach(v => { S.ard.selected[v.id] = true; });
  Object.keys(S.ard.selected).forEach(id => { if (!apres.sales.some(v => v.id === id)) delete S.ard.selected[id]; });
  if (forcerMessage) notifier(forcerMessage, 'error'); // message du serveur (ex. « l'ardoise a changé : + Sweat 25 € »)
  else if (nouvelles.length) notifier('Ardoise mise à jour : + ' + nouvelles.map(v => resumeLignes(v.lines) + ' ' + euro(v.total)).join(' ; '), 'warn');
  render();
}

function selection() {
  const c = S.ardoises && S.ardoises.find(x => x.clientId === S.ard.open);
  if (!c) return { ventes: [], total: 0 };
  const ventes = ventesVisibles(c).filter(v => S.ard.selected[v.id]);
  return { c: c, ventes: ventes, total: Math.round(ventes.reduce((t, v) => t + v.total, 0) * 100) / 100 };
}

async function reglerArdoises(opts) {
  opts = opts || {};
  const sel = opts.sel || selection();
  if (!sel.ventes.length || !S.ard.payment || S.ui.busy) return;
  const seen = sel.c.sales.map(v => v.id); // tout ce que l'appareil affichait : le serveur refuse si l'ardoise a changé
  if (!opts.bancontact && !opts.sansQr && S.data && S.data.qrDynamique && enLigne() && estPaiementQr(S.ard.payment)) return lancerQrArdoise(sel, seen);
  S.ui.busy = true; render();
  try {
    const corps = { saleIds: sel.ventes.map(v => v.id), payment_method: S.ard.payment, seen: seen };
    if (opts.bancontact) { corps.bancontact_payment_id = opts.bancontact.paymentId; corps.reference = opts.bancontact.reference; }
    const d = await api('settleArdoises', corps);
    S.ui.busy = false; S.ard.open = null;
    const reste = (d.remaining || []).find(x => x.clientName === sel.c.clientName);
    notifier((opts.bancontact ? '✓ Paiement Bancontact reçu · ' : '') + 'Ardoise de ' + sel.c.clientName + ' réglée : ' + euro(d.total) +
      (reste ? ' · il reste ' + euro(reste.total) + ' sur son ardoise' : ''), reste ? 'warn' : 'ok');
    await chargerArdoises();
  } catch (e) {
    S.ui.busy = false;
    if (erreurSession(e)) return;
    if (e.code === 'ARDOISE_CHANGED') { await rafraichirArdoiseOuverte(e.message); return; }
    notifier(e.code === 'NETWORK' ? 'Pas de réseau : règlement non enregistré. Réessayez quand le réseau revient.' : e.message, 'error');
    render();
  }
}

async function lancerQrArdoise(sel, seen) {
  arreterQr();
  S.qr = { kind: 'ardoise', sel: sel, seen: seen, total: sel.total, status: 'CREATING', error: '' };
  S.ui.modal = { type: 'qr' }; render();
  try {
    const d = await api('qrCreateArdoise', { saleIds: sel.ventes.map(v => v.id), seen: seen });
    Object.assign(S.qr, { paymentId: d.paymentId, reference: d.reference, img: d.qr, total: d.total, status: d.status || 'PENDING',
      fin: d.expiresAt ? Date.parse(d.expiresAt) : Date.now() + 120000 });
    minuterieQr = setInterval(() => { if (S.ui.modal && S.ui.modal.type === 'qr') render(); }, 1000);
    sondageQr = setInterval(sonderQr, 2500);
  } catch (e) {
    if (erreurSession(e)) { S.qr = null; return; }
    if (e.code === 'ARDOISE_CHANGED') { S.qr = null; S.ui.modal = null; await rafraichirArdoiseOuverte(e.message); return; }
    S.qr.status = 'ERROR'; S.qr.error = e.code === 'NETWORK' ? 'Pas de réseau : impossible de créer le QR.' : e.message;
  }
  render();
}

function resumeLignes(lines) {
  return lines.map(l => l.quantity + '× ' + l.name).join(', ');
}

/* ---------------- Montant dû ajouté à la main (maillot du club…) ---------------- */

function ouvrirDette() {
  const d = jourDuBar();
  S.dette = { clientId: '', search: '', amount: '', comm: '', date: d, location: lieuParDefaut(d) };
  S.ui.modal = { type: 'dette' }; render();
  setTimeout(() => { const i = document.getElementById('dt-search'); if (i) i.focus(); }, 0);
}

function vueDette() {
  const f = S.dette, c = f.clientId ? (S.data.clients || []).find(x => x.id === f.clientId) : null;
  const q = sansAccent(f.search);
  const choix = !c && q.length >= 1 ? (S.data.clients || []).filter(x => sansAccent(x.name).indexOf(q) >= 0).slice(0, 6) : [];
  return `<h2>Ajouter un montant dû</h2>
    <p class="small muted">Pour une somme due au club en dehors du bar (maillot, cotisation d'un stage…). Elle s'ajoute à l'ardoise du client et se règle avec elle. Pas de stock, pas de chiffre d'affaires du bar.</p>
    ${c ? `<div class="field"><span>Client</span><div class="row gap"><strong>${esc(c.name)}</strong><button class="link small" data-act="detteclient" data-id="">Changer</button></div></div>`
      : `<label class="field"><span>Client</span><input id="dt-search" type="search" value="${esc(f.search)}" data-input="dt-search" placeholder="Rechercher un client…" autocomplete="off"></label>
        <div class="dtchoix">${choix.map(x => `<button class="btn small" data-act="detteclient" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>`}
    <label class="field"><span>Montant (€)</span><input id="dt-amount" type="text" inputmode="decimal" value="${esc(f.amount)}" data-input="dt-amount" placeholder="ex. 35" autocomplete="off"></label>
    <label class="field"><span>Communication <em>(obligatoire)</em></span><input id="dt-comm" type="text" maxlength="120" value="${esc(f.comm)}" data-input="dt-comm" placeholder="ex. Maillot du club taille M" autocomplete="off"></label>
    <div class="grid2"><label class="field"><span>Date</span><input id="dt-date" type="date" value="${esc(f.date)}" data-change="dtdate"></label>
      <div class="field"><span>Lieu</span><div class="seg">${LIEUX.map(l => `<button class="${f.location === l ? 'on' : ''}" data-act="detteloc" data-v="${l}">${l}</button>`).join('')}</div></div></div>
    <div class="row end gap"><button class="btn ghost" data-act="closemodal">Annuler</button>
      <button class="btn primary" data-act="dettesave" ${S.ui.busy ? 'disabled' : ''}>${S.ui.busy ? 'Enregistrement…' : 'Ajouter à l\'ardoise'}</button></div>`;
}

async function enregistrerDette() {
  const f = S.dette;
  if (!f || S.ui.busy) return;
  const montant = Number(String(f.amount).trim().replace(',', '.'));
  if (!f.clientId) return notifier('Choisissez le client', 'error');
  if (!(montant > 0)) return notifier('Indiquez un montant', 'error');
  if (String(f.comm).trim().length < 3) return notifier('La communication est obligatoire (ex. « Maillot du club taille M »)', 'error');
  if (!enLigne()) return notifier('Pas de réseau : rien n\'a été enregistré.', 'error');
  S.ui.busy = true; render();
  try {
    const d = await api('addDebt', { debt: { id: idVente(), client_id: f.clientId, amount: String(montant), communication: f.comm, date: f.date, location: f.location } });
    S.ui.modal = null; S.dette = null; S.ui.busy = false;
    notifier('Montant dû ajouté : ' + euro(d.total), 'ok');
    chargerArdoises(); charger(true);
  } catch (e) {
    S.ui.busy = false;
    if (!erreurSession(e)) notifier(e.code === 'NETWORK' ? 'Pas de réseau.' : e.message, 'error');
    render();
  }
}

function vueArdoises() {
  const dette = S.data.permissions && S.data.permissions.montantsDus;
  const titre = `<div class="pagehead"><button class="btn ghost small" data-act="home">← Menu</button><h2>Ardoises en cours</h2>
    <span class="row gap">${dette ? '<button class="btn primary small" data-act="detteouvrir">＋ Montant dû</button>' : ''}
    <button class="btn ghost small" data-act="reloadard" ${S.ard.loading ? 'disabled' : ''}>Actualiser</button></span></div>`;
  if (S.ard.loading && !S.ardoises) return titre + '<div class="spinner"></div>';
  if (S.ard.error && !S.ardoises) return titre + `<div class="card"><p class="note error">${esc(S.ard.error)}</p><button class="btn primary" data-act="reloadard">Réessayer</button></div>`;
  const q = sansAccent(S.ard.search);
  const liste = (S.ardoises || []).map(c => {
    const ventes = ventesVisibles(c);
    return { c: c, ventes: ventes, total: Math.round(ventes.reduce((t, v) => t + v.total, 0) * 100) / 100 };
  }).filter(x => x.ventes.length && (!q || sansAccent(x.c.clientName).indexOf(q) >= 0));
  const totalGeneral = liste.reduce((t, x) => t + x.total, 0);
  const nb = liste.reduce((t, x) => t + x.ventes.length, 0);
  const sel = selection();
  const modes = (S.data.paymentMethods || []).filter(m => sansAccent(m) !== 'impaye');
  // Par défaut (ancien serveur sans réglage), tout le monde peut régler
  const peutRegler = !(S.data.permissions && S.data.permissions.reglerArdoises === false);
  return titre + `
    <div class="ardsum"><div><span class="muted small">À encaisser</span><strong>${euro(totalGeneral)}</strong></div>
      <div><span class="muted small">Ardoises</span><strong>${nb}</strong></div><div><span class="muted small">Clients</span><strong>${liste.length}</strong></div></div>
    <div class="toolbar">
      <input type="search" id="f-ardsearch" placeholder="Rechercher un client…" value="${esc(S.ard.search)}" data-input="ardsearch" autocomplete="off">
      <div class="seg small">${['Tous'].concat(LIEUX).map(l => `<button class="${S.ard.loc === l ? 'on' : ''}" data-act="ardloc" data-v="${l}">${l}</button>`).join('')}</div>
    </div>
    ${S.ard.error ? `<p class="note error">${esc(S.ard.error)}</p>` : ''}
    <div class="ardlist">
    ${liste.map(x => {
      const ouvert = S.ard.open === x.c.clientId;
      return `<div class="ardclient ${ouvert ? 'open' : ''}">
        <button class="ardhead" data-act="ardopen" data-id="${esc(x.c.clientId)}">
          <span><strong>${esc(x.c.clientName)}</strong><span class="muted small">${x.ventes.length} ardoise${x.ventes.length > 1 ? 's' : ''}</span></span>
          <span class="ardtot">${euro(x.total)}<span class="chev">${ouvert ? '▴' : '▾'}</span></span>
        </button>
        ${ouvert ? `<div class="ardbody">
          ${x.ventes.map(v => `<label class="ardsale ${peutRegler ? '' : 'readonly'}">
            ${peutRegler ? `<input type="checkbox" data-ardcheck="${esc(v.id)}" ${S.ard.selected[v.id] ? 'checked' : ''}>` : '<span></span>'}
            <span class="ardinfo"><span><strong>${dateFr(v.date)}</strong> · ${esc(v.location)}</span><span class="muted small">${esc(resumeLignes(v.lines))}</span></span>
            <span class="ardamt">${euro(v.total)}</span></label>`).join('')}
          ${peutRegler ? `<div class="pay"><span class="small muted">Paiement du règlement</span>
            <div class="paygrid">${modes.map(m => `<button class="${S.ard.payment === m ? 'on' : ''}" data-act="ardpay" data-v="${esc(m)}">${esc(m)}</button>`).join('')}</div></div>
          <button class="btn primary big full" data-act="ardsettle" ${sel.ventes.length && S.ard.payment && !S.ui.busy && enLigne() ? '' : 'disabled'}>
            ${S.ui.busy ? 'Enregistrement…' : !sel.ventes.length ? 'Cochez au moins une ardoise' : !S.ard.payment ? 'Choisissez le paiement' : (S.data.qrDynamique && estPaiementQr(S.ard.payment) ? 'Afficher le QR Bancontact · ' : 'Régler ') + euro(sel.total) + ' (' + sel.ventes.length + ' ardoise' + (sel.ventes.length > 1 ? 's' : '') + ')'}</button>
          ${enLigne() ? '' : '<p class="small muted">Le règlement demande une connexion Internet.</p>'}` : '<p class="note warn">Le règlement des ardoises est réservé à un administrateur.</p>'}
        </div>` : ''}
      </div>`;
    }).join('') || '<p class="muted empty">Aucune ardoise en cours. 🎉</p>'}
    </div>`;
}

/* ---------------- Historique ---------------- */

function peutModifierVentes() { return !!(S.data && S.data.permissions && S.data.permissions.modifierVentes); }
// Ancien serveur sans ce réglage : menu visible pour tous
function peutVoirHistorique() { return !(S.data && S.data.permissions && S.data.permissions.voirHistorique === false); }

async function chargerHistorique() {
  S.hist.loading = true; S.hist.error = ''; render();
  try {
    const d = await api('history');
    S.hist.list = d.sales;
  } catch (e) {
    if (erreurSession(e)) return;
    S.hist.error = e.code === 'NETWORK' ? 'L\'historique demande une connexion Internet.' : e.message;
  }
  S.hist.loading = false; render();
}

function venteDe(id) { return S.hist.list && S.hist.list.find(v => v.id === id); }

function ventesFiltrees() {
  const q = sansAccent(S.hist.search);
  let min = null;
  if (S.hist.periode !== 'tout') {
    const d = new Date(); d.setDate(d.getDate() - (Number(S.hist.periode) - 1));
    min = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  return (S.hist.list || []).filter(v =>
    (S.hist.loc === 'Tous' || v.location === S.hist.loc) && (!min || v.date >= min) &&
    (!q || sansAccent(v.clientName + ' ' + v.seller + ' ' + v.lines.map(l => l.name).join(' ')).indexOf(q) >= 0));
}

function tagPaiement(v) {
  if (v.cancelled) return '<span class="tag grey">Annulée</span>';
  if (sansAccent(v.payment) === 'impaye') return '<span class="tag amber">impayé</span>';
  return `<span class="tag">${esc(v.payment)}</span>` + (v.bancontact ? ' <span class="tag green" title="Paiement vérifié auprès de Bancontact">✓ Bancontact</span>' : '');
}

function vueHistorique() {
  const titre = `<div class="pagehead"><button class="btn ghost small" data-act="home">← Menu</button><h2>Historique</h2>
    <button class="btn ghost small" data-act="reloadhist" ${S.hist.loading ? 'disabled' : ''}>Actualiser</button></div>`;
  if (S.hist.loading && !S.hist.list) return titre + '<div class="spinner"></div>';
  if (S.hist.error && !S.hist.list) return titre + `<div class="card"><p class="note error">${esc(S.hist.error)}</p><button class="btn primary" data-act="reloadhist">Réessayer</button></div>`;
  const liste = ventesFiltrees();
  const valides = liste.filter(v => !v.cancelled);
  const total = valides.reduce((t, v) => t + v.total, 0);
  const modif = peutModifierVentes();
  const periodes = [['1', 'Aujourd\'hui'], ['7', '7 jours'], ['30', '30 jours'], ['tout', 'Tout']];
  return titre + `
    <div class="toolbar">
      <input type="search" id="f-histsearch" placeholder="Client, vendeur ou produit…" value="${esc(S.hist.search)}" data-input="histsearch" autocomplete="off">
      <div class="seg small">${['Tous'].concat(LIEUX).map(l => `<button class="${S.hist.loc === l ? 'on' : ''}" data-act="histloc" data-v="${l}">${l}</button>`).join('')}</div>
      <div class="seg small">${periodes.map(([k, t]) => `<button class="${S.hist.periode === k ? 'on' : ''}" data-act="histper" data-v="${k}">${t}</button>`).join('')}</div>
    </div>
    <p class="muted small">${valides.length} vente${valides.length > 1 ? 's' : ''} · ${euro(total)}${liste.length > valides.length ? ' · ' + (liste.length - valides.length) + ' annulée(s)' : ''}</p>
    ${S.queue.length ? `<div class="note warn">${S.queue.length} vente(s) de cet appareil pas encore envoyée(s) : elles apparaîtront ici après l'envoi.</div>` : ''}
    <div class="ardlist">
    ${liste.slice(0, S.hist.shown).map(v => {
      const ouvert = S.hist.open === v.id;
      return `<div class="ardclient ${ouvert ? 'open' : ''} ${v.cancelled ? 'cancelled' : ''}">
        <button class="ardhead" data-act="histopen" data-id="${esc(v.id)}">
          <span><strong>${esc(v.clientName)}</strong><span class="muted small">${dateFr(v.date)} · ${esc(v.location)}</span></span>
          <span class="ardtot">${tagPaiement(v)} ${euro(v.total)}<span class="chev">${ouvert ? '▴' : '▾'}</span></span>
        </button>
        ${ouvert ? `<div class="ardbody">
          <ul class="lines">${v.lines.map(l => `<li><div class="lname">${esc(l.name)}<span class="muted small">${euro(l.unit_price)} × ${l.quantity}</span></div><div></div><div class="lsub">${v.cancelled ? '' : euro(l.subtotal)}</div></li>`).join('')}</ul>
          <p class="small muted">Encodée par ${esc(v.seller)}</p>
          ${v.cancelled ? '<p class="note">Vente annulée (détail et motif éventuel dans l\'onglet Journal du Sheet).</p>'
            : modif ? `<div class="row gap wrap">
                ${v.lines.some(l => l.product_id === 'divers') ? '<span class="small muted">Montant dû ajouté à la main : pour le corriger, annulez-le puis ajoutez-en un nouveau.</span>'
                  : `<button class="btn" data-act="histedit" data-id="${esc(v.id)}" ${enLigne() ? '' : 'disabled'}>✏️ Modifier</button>`}
                <button class="btn danger" data-act="histcancel" data-id="${esc(v.id)}" ${enLigne() ? '' : 'disabled'}>Annuler la vente</button></div>`
            : '<p class="small muted">La modification des ventes est réservée à un administrateur.</p>'}
        </div>` : ''}
      </div>`;
    }).join('') || '<p class="muted empty">Aucune vente pour ces critères.</p>'}
    </div>
    ${liste.length > S.hist.shown ? `<div class="row" style="justify-content:center;margin-top:1rem"><button class="btn" data-act="histmore">Afficher plus (${liste.length - S.hist.shown} restantes)</button></div>` : ''}`;
}

function commencerModif(id) {
  const v = venteDe(id);
  if (!v) return;
  const items = {}, prixOrig = {};
  v.lines.forEach(l => { items[l.product_id] = (items[l.product_id] || 0) + l.quantity; prixOrig[l.product_id] = l.unit_price; });
  const c = S.data.clients.find(x => x.id === v.clientId);
  S.edit = { saleId: v.id, version: v.version, backup: S.sale, prix: prixOrig, externeOrig: estExterne(c || { id: v.clientId, name: v.clientName }),
    label: dateFr(v.date) + ' · ' + v.clientName + ' · ' + euro(v.total), bancontact: !!v.bancontact, totalOrig: v.total };
  S.sale = { date: v.date, location: v.location, clientId: v.clientId, items: items, payment: v.payment, step: 'catalog' };
  S.view = 'sale'; S.ui.cartOpen = false; window.scrollTo(0, 0);
}

function quitterModif(retour) {
  if (!S.edit) return;
  S.sale = S.edit.backup; S.edit = null;
  S.view = retour || 'historique'; S.ui.cartOpen = false;
}

async function enregistrerModif() {
  const c = client(), lignes = lignesPanier();
  if (!c || !lignes.length || !S.sale.payment || S.ui.busy) return;
  S.ui.busy = true; render();
  try {
    const d = await api('editSale', { saleId: S.edit.saleId, version: S.edit.version, changes: {
      date: S.sale.date, location: S.sale.location, client_id: c.id, payment_method: S.sale.payment,
      lines: lignes.map(l => ({ product_id: l.p.id, quantity: l.q })) } });
    S.ui.busy = false;
    quitterModif('historique');
    S.hist.list = null; // évite d'afficher l'ancienne version le temps du rechargement
    notifier('Vente modifiée · nouveau total ' + euro(d.total), 'ok');
    chargerHistorique(); charger(true);
  } catch (e) {
    S.ui.busy = false;
    if (erreurSession(e)) return;
    notifier(e.code === 'NETWORK' ? 'Pas de réseau : modification non enregistrée.' : e.message, 'error');
  }
}

async function annulerVente(id, motif) {
  const v = venteDe(id);
  if (!v || S.ui.busy) return;
  S.ui.busy = true; render();
  try {
    await api('cancelSale', { saleId: v.id, version: v.version, reason: motif });
    S.ui.busy = false; S.ui.modal = null;
    notifier('Vente annulée · stock remis à jour', 'ok');
    chargerHistorique(); charger(true);
  } catch (e) {
    S.ui.busy = false;
    if (erreurSession(e)) return;
    notifier(e.code === 'NETWORK' ? 'Pas de réseau : annulation non enregistrée.' : e.message, 'error');
  }
}

/* ---------------- Configuration ---------------- */

async function chargerConfig() {
  S.conf.loading = true; S.conf.error = ''; render();
  try {
    S.conf.info = await api('seasonInfo');
    if (S.user && S.user.role === 'master') { S.conf.pay = await api('paymentConfig'); if (!S.conf.env) S.conf.env = S.conf.pay.env; }
  }
  catch (e) { if (erreurSession(e)) return; S.conf.error = e.code === 'NETWORK' ? 'La configuration demande une connexion Internet.' : e.message; }
  S.conf.loading = false; render();
}

function veille(iso) { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d - 1);
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }

function vueConfiguration() {
  const titre = `<div class="pagehead"><button class="btn ghost small" data-act="home">← Menu</button><h2>Configuration</h2>
    <button class="btn ghost small" data-act="reloadconf" ${S.conf.loading ? 'disabled' : ''}>Actualiser</button></div>`;
  const i = S.conf.info;
  if (S.conf.loading && !i) return titre + '<div class="spinner"></div>';
  if (S.conf.error && !i) return titre + `<div class="card"><p class="note error">${esc(S.conf.error)}</p><button class="btn primary" data-act="reloadconf">Réessayer</button></div>`;
  if (!i) return titre;
  const master = S.user && S.user.role === 'master';
  const aujourd = aujourdhui();
  const pct = Math.round(i.capacity.cells / i.capacity.limit * 1000) / 10;
  const res = S.conf.resultat;
  return titre + `
    ${res ? `<div class="card success"><h3>✅ Nouvelle saison créée</h3>
      <p>L'application utilise maintenant <a href="${esc(res.url)}" target="_blank" rel="noopener">${esc(res.name)}</a>, à partir du ${dateFr(res.start)}.</p>
      <ul class="small"><li>${res.stockLines} lignes de stock reportées</li><li>${res.ardoises} ardoise(s) impayée(s) reportée(s)</li>
      <li>${res.moved} vente(s) et ${res.movedMovements} mouvement(s) datés à partir du ${dateFr(res.start)} déplacés depuis l'ancien fichier</li>
      <li>${res.rapports} dates de Rapports mises à jour</li>
      ${res.removedProducts !== undefined ? `<li>${res.removedProducts} produit(s) inactif(s) retiré(s) de la liste</li>` : ''}
      ${res.keptInactive && res.keptInactive.length ? `<li>Inactifs gardés car encore en stock ou sur une ardoise : ${esc(res.keptInactive.join(', '))}</li>` : ''}</ul>
      <p class="small muted">L'ancien fichier reste disponible comme archive.</p></div>` : ''}
    <div class="card conf">
      <h3>Saison en cours</h3>
      <dl>
        <dt>Fichier</dt><dd><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.fichier)}</a></dd>
        <dt>Début</dt><dd>${i.debut ? dateFr(i.debut) : '—'}</dd>
        <dt>Fin prévue</dt><dd>${dateFr(veille(i.prochaine))}</dd>
        <dt>Prochaine saison</dt><dd>${dateFr(i.prochaine)}</dd>
        <dt>Passage automatique</dt><dd>${i.auto ? (i.declencheur ? '✅ activé : le nouveau fichier sera créé dans la nuit du ' + dateFr(i.prochaine)
          : '⚠️ activé dans Réglages, mais la vérification de nuit n\'a pas pu être programmée') : 'désactivé (onglet Réglages)'}</dd>
      </dl>
      ${master ? `<button class="btn" data-act="seasonask">Créer la nouvelle saison maintenant…</button>
        <p class="small muted">À utiliser si le passage automatique est désactivé ou si la date est dépassée. Les ventes encodées entre-temps dans l'ancien fichier sont déplacées.</p>`
        : '<p class="small muted">La création d\'une nouvelle saison est réservée au master.</p>'}
    </div>
    ${master && S.conf.pay ? vuePaiementConf() : ''}
    <div class="card conf">
      <h3>Taille du fichier</h3>
      <div class="jauge"><span style="width:${Math.min(pct, 100)}%" class="${i.capacity.warn ? 'warn' : ''}"></span></div>
      <p class="small muted">${i.capacity.cells.toLocaleString('fr-BE')} cellules sur 10 000 000 (${pct} %). Au-delà de 80 %, créez la nouvelle saison.</p>
    </div>
    <div class="card conf">
      <h3>Réglages</h3>
      <p class="small">Les droits (ardoises, stock, historique), la date de début de saison et le passage automatique se modifient dans l'onglet <strong>Réglages</strong> du fichier. Un changement prend effet en moins d'une minute.</p>
      ${master ? `<h3>Sécurité</h3><p class="small">Téléphone perdu ou bénévole qui part : déconnectez tous les appareils. Chacun devra se reconnecter avec Google.</p>
        <button class="btn danger" data-act="logoutallask">Déconnecter tous les appareils…</button>` : ''}
    </div>`;
}

function vuePaiementConf() {
  const p = S.conf.pay;
  return `<div class="card conf">
    <h3>Paiement par QR Bancontact</h3>
    <dl><dt>Clé API</dt><dd>${p.configured ? 'enregistrée (se termine par ' + esc(p.keyEnd) + ')' : 'aucune'}</dd>
      <dt>Environnement</dt><dd>${p.env === 'test' ? 'test (pré-production)' : 'production'}</dd>
      <dt>QR dynamique</dt><dd>${p.enabled ? '✅ activé : « QR code » affiche le QR avec le montant' : 'désactivé'}</dd></dl>
    <label class="field"><span>${p.configured ? 'Remplacer la clé API' : 'Clé API Bancontact Pro'}</span>
      <input id="f-paykey" type="text" class="masque" name="bc-api-key" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore data-form-type="other" value="${esc(S.conf.key)}" data-input="paykey" placeholder="Collez la clé reçue de Bancontact"></label>
    <div class="field"><span>Environnement de la clé</span><div class="seg">
      <button class="${S.conf.env !== 'test' ? 'on' : ''}" data-act="payenv" data-v="production">Production</button>
      <button class="${S.conf.env === 'test' ? 'on' : ''}" data-act="payenv" data-v="test">Test</button></div></div>
    <div class="row gap wrap">
      <button class="btn primary" data-act="paysave" ${S.ui.busy ? 'disabled' : ''}>Enregistrer</button>
      <button class="btn" data-act="paytest" ${S.ui.busy || !p.configured ? 'disabled' : ''}>Tester la clé</button>
      <button class="btn ${p.enabled ? 'danger' : ''}" data-act="paytoggle" ${S.ui.busy || !p.configured ? 'disabled' : ''}>${p.enabled ? 'Désactiver le QR dynamique' : 'Activer le QR dynamique'}</button>
    </div>
    <p class="small muted">La clé est gardée par le serveur ; elle n'est jamais affichée ni stockée dans le Sheet. Le test crée une demande de 0,01 € annulée aussitôt (rien n'est débité).</p>
  </div>`;
}

async function actionPaiement(action, corps, message) {
  if (S.ui.busy) return;
  S.ui.busy = true; render();
  try {
    const d = await api(action, corps || {});
    if (action !== 'testPaymentKey') S.conf.pay = Object.assign(S.conf.pay || {}, d);
    if (action === 'setPaymentKey') S.conf.key = '';
    notifier(d.message || message, 'ok');
    if (action === 'setQrEnabled') charger(true);
  } catch (e) {
    if (!erreurSession(e)) notifier(e.code === 'NETWORK' ? 'Pas de réseau.' : e.message, 'error');
  }
  S.ui.busy = false; render();
}

async function creerSaison(debut) {
  if (S.ui.busy) return;
  S.ui.busy = true; render();
  try {
    const d = await api('newSeason', { start: debut }, 300000);
    S.ui.busy = false; S.ui.modal = null; S.conf.resultat = d;
    notifier('Nouvelle saison créée', 'ok');
    chargerConfig(); charger(true);
  } catch (e) {
    S.ui.busy = false;
    if (erreurSession(e)) return;
    notifier(e.code === 'NETWORK' ? 'Pas de réponse du serveur. Vérifiez dans Configuration avant de réessayer.' : e.message, 'error');
  }
}

/* ---------------- Utilisateurs et accès (master) ---------------- */

const LIBELLES_ROLES = { master: 'Master', admin: 'Admin', volunteer: 'Bénévole', pending: 'En attente' };
const LIBELLES_DROITS = {
  roles_historique: 'Menu Historique (consulter les ventes)',
  roles_modification_ventes: 'Modifier ou annuler une vente',
  roles_reglement_ardoises: 'Régler une ardoise',
  roles_gestion_stock: 'Menu Stocks (état, livraisons, sorties, transferts)',
  roles_gestion_produits: 'Menu Produits (créer, modifier les prix, activer)',
  roles_montants_dus: 'Ajouter un montant dû à la main (maillot…)',
};

async function chargerAcces() {
  S.acc.loading = true; S.acc.error = ''; render();
  try {
    const [u, d] = await Promise.all([api('users'), api('accessSettings')]);
    S.acc.users = u.users; S.acc.settings = d.settings;
  } catch (e) {
    if (erreurSession(e)) return;
    S.acc.error = e.code === 'NETWORK' ? 'La gestion des accès demande une connexion Internet.' : e.message;
  }
  S.acc.loading = false; render();
}

async function majUtilisateur(email, changes, message) {
  if (S.ui.busy) return;
  S.ui.busy = true; render();
  try {
    await api('updateUser', { email: email, changes: changes });
    const u = S.acc.users.find(x => x.email === email);
    Object.assign(u, changes);
    notifier(message, 'ok');
  } catch (e) {
    if (!erreurSession(e)) notifier(e.code === 'NETWORK' ? 'Pas de réseau : rien n\'a été modifié.' : e.message, 'error');
  }
  S.ui.busy = false; render();
}

async function majDroit(cle, role, actif) {
  const d = S.acc.settings.find(x => x.key === cle);
  if (!d || S.ui.busy) return;
  const roles = d.roles.filter(x => x !== role).concat(actif ? [role] : []);
  S.ui.busy = true; render();
  try {
    const r = await api('updateAccess', { key: cle, roles: roles });
    d.roles = r.roles;
    notifier('Droit mis à jour : ' + (LIBELLES_DROITS[cle] || cle), 'ok');
    charger(true); // met à jour les menus de cet appareil
  } catch (e) {
    if (!erreurSession(e)) notifier(e.code === 'NETWORK' ? 'Pas de réseau : rien n\'a été modifié.' : e.message, 'error');
  }
  S.ui.busy = false; render();
}

async function ajouterUtilisateur(m) {
  if (S.ui.busy) return;
  S.ui.busy = true; render();
  try {
    await api('addUser', { email: m.email, name: m.name, role: m.role });
    S.ui.modal = null; S.ui.busy = false;
    notifier('Utilisateur ajouté : il pourra se connecter avec ce compte Google', 'ok');
    chargerAcces();
  } catch (e) {
    S.ui.busy = false;
    if (!erreurSession(e)) notifier(e.code === 'NETWORK' ? 'Pas de réseau.' : e.message, 'error');
    render();
  }
}

function dateHeure(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T?(\d{2})?:?(\d{2})?/.exec(String(v || ''));
  return m ? m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] + ':' + m[5] : '') : '—';
}

function vueAcces() {
  const titre = `<div class="pagehead"><button class="btn ghost small" data-act="home">← Menu</button><h2>Utilisateurs et accès</h2>
    <button class="btn ghost small" data-act="reloadacc" ${S.acc.loading ? 'disabled' : ''}>Actualiser</button></div>`;
  if (S.acc.loading && !S.acc.users) return titre + '<div class="spinner"></div>';
  if (S.acc.error && !S.acc.users) return titre + `<div class="card"><p class="note error">${esc(S.acc.error)}</p><button class="btn primary" data-act="reloadacc">Réessayer</button></div>`;
  if (!S.acc.users) return titre;
  const onglets = `<div class="seg tabsmain">
    <button class="${S.acc.tab === 'users' ? 'on' : ''}" data-act="acctab" data-v="users">Utilisateurs</button>
    <button class="${S.acc.tab === 'droits' ? 'on' : ''}" data-act="acctab" data-v="droits">Droits par rôle</button></div>`;
  return titre + onglets + (S.acc.tab === 'droits' ? vueDroits() : vueUtilisateurs()) +
    '<p class="small muted">Les modifications sont écrites dans les onglets Users et Réglages du fichier, où elles restent modifiables. Chaque changement est noté dans le Journal.</p>';
}

function vueUtilisateurs() {
  const q = sansAccent(S.acc.search);
  const moi = S.user && S.user.email;
  const ordre = { pending: 0, master: 1, admin: 2, volunteer: 3 };
  const liste = S.acc.users.filter(u => !q || sansAccent(u.name + ' ' + u.email).indexOf(q) >= 0)
    .sort((a, b) => (ordre[a.role] - ordre[b.role]) || a.name.localeCompare(b.name, 'fr'));
  const attente = S.acc.users.filter(u => u.role === 'pending' && !u.blocked).length;
  return `${attente ? `<div class="alertbar warn"><span>🔔 <strong>${attente} compte${attente > 1 ? 's' : ''} en attente de validation</strong> : choisissez un rôle pour donner l'accès.</span></div>` : ''}
    <div class="toolbar"><input type="search" id="f-accsearch" placeholder="Nom ou e-mail…" value="${esc(S.acc.search)}" data-input="accsearch" autocomplete="off">
      <button class="btn" data-act="adduserask">+ Ajouter un utilisateur</button></div>
    <div class="userlist">${liste.map(u => {
      const soi = u.email === moi;
      return `<div class="usercard ${u.blocked ? 'blocked' : ''} ${u.role === 'pending' ? 'pending' : ''}">
        <div class="uinfo"><strong>${esc(u.name || u.email)}${soi ? ' <span class="tag">vous</span>' : ''}${u.blocked ? ' <span class="tag red">bloqué</span>' : ''}</strong>
          <span class="small muted">${esc(u.email)} · dernière connexion : ${dateHeure(u.lastLogin)}</span></div>
        <div class="uactions">
          <div class="seg small roles">${['volunteer', 'admin', 'master'].concat(u.role === 'pending' ? ['pending'] : []).map(r =>
            `<button class="${u.role === r ? 'on' : ''}" data-act="setrole" data-id="${esc(u.email)}" data-v="${r}" ${soi || S.ui.busy || u.role === r ? 'disabled' : ''}>${LIBELLES_ROLES[r]}</button>`).join('')}</div>
          ${soi ? '' : `<button class="btn small ${u.blocked ? '' : 'danger'}" data-act="toggleblock" data-id="${esc(u.email)}" ${S.ui.busy ? 'disabled' : ''}>${u.blocked ? 'Débloquer' : 'Bloquer'}</button>`}
        </div></div>`;
    }).join('') || '<p class="muted">Aucun utilisateur.</p>'}</div>`;
}

function vueDroits() {
  return `<div class="card tablecard"><table class="stocktable droits">
    <thead><tr><th>Droit</th><th>Master</th><th>Admin</th><th>Bénévole</th></tr></thead>
    <tbody>${S.acc.settings.map(d => `<tr><td>${esc(LIBELLES_DROITS[d.key] || d.key)}<br><span class="small muted">${esc(d.key)}</span></td>
      <td><input type="checkbox" checked disabled title="Le master garde toujours l'accès"></td>
      ${['admin', 'volunteer'].map(r => `<td><input type="checkbox" data-droit="${esc(d.key)}" data-role="${r}" ${d.roles.indexOf(r) >= 0 ? 'checked' : ''} ${S.ui.busy ? 'disabled' : ''}></td>`).join('')}
    </tr>`).join('')}</tbody></table></div>
    <p class="small muted">Le menu Configuration est réservé aux admins et au master ; la création d'une nouvelle saison et cet écran au master.</p>`;
}

/* ---------------- Stocks ---------------- */

const MODES_STOCK = {
  entree: { titre: 'Livraison', fait: 'Livraison enregistrée', bouton: 'Enregistrer la livraison', aide: 'ex. Livraison fournisseur X le 01/01/2027' },
  sortie: { titre: 'Sortie', fait: 'Sortie enregistrée', bouton: 'Enregistrer la sortie', aide: 'ex. casse, périmé, inventaire du 02/11/2026' },
  transfert: { titre: 'Transfert', fait: 'Transfert enregistré', bouton: 'Enregistrer le transfert', aide: 'ex. réassort pour le tournoi' },
  inventaire: { titre: 'Inventaire', fait: 'Inventaire enregistré', bouton: 'Valider l\'inventaire', aide: 'ex. inventaire de fin de mois' },
};

function peutGererProduits() { return !!(S.data && S.data.permissions && S.data.permissions.gererProduits); }

/* ---------------- Produits (création, prix, activation) ---------------- */

async function chargerProduits() {
  S.prod.loading = true; S.prod.error = ''; render();
  try {
    const d = await api('productsAdmin');
    S.prod.list = d.products; S.prod.categories = d.categories;
  } catch (e) {
    if (erreurSession(e)) return;
    S.prod.error = e.code === 'NETWORK' ? 'La gestion des produits demande une connexion Internet.' : e.message;
  }
  S.prod.loading = false; render();
}

function prixTexte(v) { return v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','); }

function ouvrirProduit(id) {
  const p = id ? S.prod.list.find(x => x.id === id) : null;
  S.prod.form = p ? { id: p.id, name: p.name, category: p.category, price1: prixTexte(p.price1), price2: prixTexte(p.price2),
    purchase: prixTexte(p.purchase), activeThuin: p.activeThuin, activeThuillies: p.activeThuillies,
    minThuin: p.minThuin === null ? '' : String(p.minThuin), minThuillies: p.minThuillies === null ? '' : String(p.minThuillies) }
    : { id: '', name: '', category: S.prod.cat || S.prod.categories[0] || '', price1: '', price2: '', purchase: '',
      activeThuin: true, activeThuillies: true, minThuin: '', minThuillies: '' };
  S.ui.modal = { type: 'produit' }; render();
  setTimeout(() => { const i = document.getElementById('pf-name'); if (i && !id) i.focus(); }, 0);
}

function vueProduits() {
  const titre = `<div class="pagehead"><button class="btn ghost small" data-act="home">← Menu</button><h2>Produits</h2>
    <button class="btn primary small" data-act="prodnew" ${S.prod.list ? '' : 'disabled'}>＋ Nouveau produit</button></div>`;
  if (S.prod.loading && !S.prod.list) return titre + '<div class="spinner"></div>';
  if (S.prod.error && !S.prod.list) return titre + `<div class="card"><p class="note error">${esc(S.prod.error)}</p><button class="btn primary" data-act="reloadprod">Réessayer</button></div>`;
  if (!S.prod.list) return titre;
  const q = sansAccent(S.prod.search);
  const liste = S.prod.list.filter(p => (!S.prod.cat || p.category === S.prod.cat) && (S.prod.inactifs || p.activeThuin || p.activeThuillies)
    && (!q || sansAccent(p.name + ' ' + p.id).indexOf(q) >= 0));
  const nbInactifs = S.prod.list.filter(p => !p.activeThuin && !p.activeThuillies).length;
  const filtres = `<div class="card prodfiltres">
    <input id="f-prodsearch" type="search" placeholder="Rechercher un produit" value="${esc(S.prod.search)}" data-input="prodsearch" autocomplete="off">
    <div class="tabs"><button class="${!S.prod.cat ? 'on' : ''}" data-act="prodcat" data-v="">Toutes</button>
      ${S.prod.categories.map(c => `<button class="${S.prod.cat === c ? 'on' : ''}" data-act="prodcat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    ${nbInactifs ? `<button class="btn small ghost" data-act="prodinactifs">${S.prod.inactifs ? 'Masquer les inactifs' : 'Afficher les inactifs (' + nbInactifs + ')'}</button>` : ''}</div>`;
  const lignes = liste.map(p => `<button class="prodrow" data-act="prodedit" data-id="${esc(p.id)}">
      <span class="prodnom"><strong>${esc(p.name)}</strong><span class="small muted">${esc(p.category)} · ${esc(p.id)}${p.purchase !== null ? ' · achat ' + euro(p.purchase) : ''}</span></span>
      <span class="prodprix">${euro(p.price1)}<span class="small muted">ext. ${euro(p.price2)}</span></span>
      <span class="prodsites">${p.activeThuin ? '<span class="tag green">Thuin</span>' : '<span class="tag grey">Thuin</span>'}${p.activeThuillies ? '<span class="tag green">Thuillies</span>' : '<span class="tag grey">Thuillies</span>'}</span>
    </button>`).join('');
  return titre + filtres + `<div class="card prodliste">${lignes || '<p class="muted">Aucun produit.</p>'}</div>
    <p class="small muted">Vert = en vente sur ce site. Les changements sont écrits dans les onglets Products et StockReport et notés dans le Journal. Les ventes passées gardent leur prix d'origine. Les catégories se créent dans le Sheet.</p>`;
}

function vueFormProduit() {
  const f = S.prod.form;
  const bascule = (cle, lib) => `<div class="field"><span>${lib}</span><div class="seg">
    <button class="${f[cle] ? 'on' : ''}" data-act="pfset" data-k="${cle}" data-v="1">En vente</button>
    <button class="${!f[cle] ? 'on' : ''}" data-act="pfset" data-k="${cle}" data-v="">Inactif</button></div></div>`;
  const champ = (cle, lib, extra) => `<label class="field"><span>${lib}</span><input id="pf-${cle}" type="text" ${extra || ''} value="${esc(f[cle])}" data-input="pf-${cle}" autocomplete="off"></label>`;
  return `<h2>${f.id ? 'Modifier ' + esc(f.id) : 'Nouveau produit'}</h2>
    ${champ('name', 'Nom', 'maxlength="80" placeholder="ex. Chimay bleue"')}
    <label class="field"><span>Catégorie</span><select id="pf-category" data-input="pf-category">
      ${S.prod.categories.map(c => `<option ${c === f.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
    <div class="grid2">
      ${champ('price1', 'Prix membre (€)', 'inputmode="decimal" placeholder="ex. 2,50"')}
      ${champ('price2', 'Prix externe (€)', 'inputmode="decimal" placeholder="ex. 3,00"')}
    </div>
    ${champ('purchase', 'Prix d\'achat (€) <em>(facultatif)</em>', 'inputmode="decimal" placeholder="ex. 1,20"')}
    <div class="grid2">${bascule('activeThuin', 'Thuin')}${bascule('activeThuillies', 'Thuillies')}</div>
    <div class="grid2">
      ${champ('minThuin', 'Seuil d\'alerte Thuin <em>(facultatif)</em>', 'inputmode="numeric" placeholder="0"')}
      ${champ('minThuillies', 'Seuil d\'alerte Thuillies <em>(facultatif)</em>', 'inputmode="numeric" placeholder="0"')}
    </div>
    ${f.id ? '<p class="small muted">Un changement de prix vaut pour les ventes à venir ; les ventes passées gardent leur prix.</p>' : ''}
    <div class="row end gap"><button class="btn ghost" data-act="closemodal">Annuler</button>
      <button class="btn primary" data-act="pfsave" ${S.ui.busy ? 'disabled' : ''}>${S.ui.busy ? 'Enregistrement…' : f.id ? 'Enregistrer' : 'Créer le produit'}</button></div>`;
}

async function enregistrerProduit() {
  const f = S.prod.form;
  if (!f || S.ui.busy) return;
  const num = v => String(v || '').trim().replace(',', '.');
  if (f.name.trim().length < 2) return notifier('Indiquez le nom du produit', 'error');
  if (num(f.price1) === '' || isNaN(Number(num(f.price1))) || num(f.price2) === '' || isNaN(Number(num(f.price2)))) return notifier('Indiquez le prix membre et le prix externe', 'error');
  if (num(f.purchase) !== '' && isNaN(Number(num(f.purchase)))) return notifier('Prix d\'achat non valide', 'error');
  for (const k of ['minThuin', 'minThuillies']) if (String(f[k]).trim() !== '' && !/^\d+$/.test(String(f[k]).trim())) return notifier('Seuil d\'alerte : nombre entier', 'error');
  S.ui.busy = true; render();
  try {
    const d = await api('saveProduct', { product: { id: f.id || undefined, name: f.name, category: f.category, price1: num(f.price1), price2: num(f.price2),
      purchase: num(f.purchase), activeThuin: !!f.activeThuin, activeThuillies: !!f.activeThuillies,
      minThuin: String(f.minThuin).trim(), minThuillies: String(f.minThuillies).trim() } });
    S.ui.modal = null; S.prod.form = null; S.ui.busy = false;
    notifier(d.created ? 'Produit créé (' + d.id + ') : il est disponible à la vente' : 'Produit mis à jour', 'ok');
    chargerProduits(); charger(true); // catalogue des ventes rafraîchi
  } catch (e) {
    S.ui.busy = false;
    if (!erreurSession(e)) notifier(e.code === 'NETWORK' ? 'Pas de réseau.' : e.message, 'error');
    render();
  }
}

function peutGererStock() { return !!(S.data && S.data.permissions && S.data.permissions.gererStock); }
function peutVoirStock() { return peutGererStock(); } // accès réglé dans l'onglet Réglages du Sheet

function stockLieu(pid, lieu) {
  const s = S.data && S.data.stock && S.data.stock[pid];
  if (!s) return { qte: 0, min: null, bas: false };
  let qte = s[lieu] || 0;
  S.envoyees.concat(S.queue).forEach(v => {
    if (v.location === lieu) v.lines.forEach(l => { if (l.product_id === pid) qte -= l.quantity; });
  });
  const min = lieu === 'Thuin' ? s.minThuin : s.minThuillies;
  return { qte: qte, min: min, bas: min != null && qte < min };
}

function actifA(p, lieu) { return lieu === 'Thuin' ? !!p.activeThuin : !!p.activeThuillies; }

// Un produit inactif n'a pas d'alerte : on ne le recommande pas.
function enAlerte(p, lieu) { return actifA(p, lieu) && stockLieu(p.id, lieu).bas; }

// Produit affiché pour ces lieux : actif à l'un d'eux, ou avec du stock restant (à sortir ou transférer).
function utileParDefaut(p, lieux) { return lieux.some(l => actifA(p, l) || stockLieu(p.id, l).qte !== 0); }
function produitUtile(p, lieux) { return S.st.inactifs || utileParDefaut(p, lieux); }

function nbAlertes() {
  if (!S.data) return 0;
  let n = 0;
  S.data.products.forEach(p => LIEUX.forEach(l => { if (enAlerte(p, l)) n++; }));
  return n;
}

function ouvrirStock() {
  S.view = 'stock';
  if (!S.st.location) S.st.location = S.sale.location;
  if (!S.st.date) S.st.date = aujourdhui();
  if (!S.st.cat) S.st.cat = S.data.categories[0] || null;
  if (!peutGererStock()) S.st.tab = 'etat';
}

function lignesStock() {
  if (S.st.mode === 'inventaire') return Object.keys(S.st.counts || {}).filter(pid => produit(pid))
    .map(pid => ({ p: produit(pid), q: S.st.counts[pid], ecart: S.st.counts[pid] - stockLieu(pid, S.st.location).qte }));
  return Object.keys(S.st.items).filter(pid => S.st.items[pid] > 0 && produit(pid))
    .map(pid => ({ p: produit(pid), q: S.st.items[pid] }));
}

async function enregistrerStock() {
  const lignes = lignesStock();
  if (!lignes.length || S.ui.busy) return;
  const m = {
    id: 'mv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
    date: S.st.date, mode: S.st.mode, comment: S.st.comment,
    location: S.st.location, from: S.st.from, to: S.st.to,
    lines: lignes.map(l => S.st.mode === 'inventaire' ? { product_id: l.p.id, counted: l.q } : { product_id: l.p.id, quantity: l.q }),
  };
  if (m.mode === 'inventaire' && !confirm('Valider l\'inventaire de ' + m.location + ' ?\n\n' + lignes.length + ' produit(s) compté(s). Le stock de ces produits sera remplacé par les quantités comptées.')) return;
  S.ui.busy = true; render();
  try {
    const d = await api('stockMovement', { movement: m });
    S.data.stock = d.stock; S.envoyees = []; ecrire(K.cache, S.data);
    S.st.items = {}; S.st.counts = {}; S.st.comment = ''; S.ui.busy = false;
    notifier(m.mode === 'inventaire' ? 'Inventaire enregistré : ' + d.counted + ' produit(s) compté(s), ' + d.corrected + ' écart(s) corrigé(s)'
      : MODES_STOCK[m.mode].fait + ' : ' + lignes.length + ' produit' + (lignes.length > 1 ? 's' : ''), 'ok');
  } catch (e) {
    S.ui.busy = false;
    if (erreurSession(e)) return;
    notifier(e.code === 'NETWORK' ? 'Pas de réseau : rien n\'a été enregistré. Réessayez quand le réseau revient.' : e.message, 'error');
  }
}

function vueStock() {
  const gerer = peutGererStock();
  return `<div class="pagehead"><button class="btn ghost small" data-act="home">← Menu</button><h2>Stocks</h2>
      <button class="btn ghost small" data-act="refresh">Actualiser</button></div>
    ${gerer ? `<div class="seg tabsmain">
      <button class="${S.st.tab === 'etat' ? 'on' : ''}" data-act="sttab" data-v="etat">État des stocks</button>
      <button class="${S.st.tab === 'saisie' ? 'on' : ''}" data-act="sttab" data-v="saisie">Encoder un mouvement</button></div>` : ''}
    ${S.st.tab === 'saisie' && gerer ? vueSaisieStock() : vueEtatStock()}`;
}

function filtresProduits(prefixe, lieux) {
  const cats = S.data.categories.filter(k => S.data.products.some(p => p.category === k && produitUtile(p, lieux)));
  const caches = S.data.products.filter(p => !utileParDefaut(p, lieux)).length;
  return `<div class="toolbar">
    <div class="tabs">${(prefixe || '') + cats.map(k => `<button class="${!S.st.search && S.st.cat === k ? 'on' : ''}" data-act="stcat" data-v="${esc(k)}">${esc(k)}</button>`).join('')}</div>
    <input type="search" id="f-stsearch" placeholder="Rechercher…" value="${esc(S.st.search)}" data-input="stsearch" autocomplete="off">
    ${caches ? `<button class="btn small ghost" data-act="stinactifs">${S.st.inactifs ? 'Masquer les inactifs' : 'Afficher les inactifs (' + caches + ')'}</button>` : ''}
  </div>`;
}

function produitsFiltres(lieux) {
  const q = sansAccent(S.st.search);
  // La recherche trouve tous les produits, actifs ou non
  if (q) return S.data.products.filter(p => sansAccent(p.name).indexOf(q) >= 0);
  return S.data.products.filter(p => (S.st.cat === '*' || p.category === S.st.cat) && produitUtile(p, lieux));
}

function marqueInactif(p, lieux) {
  const inactifs = lieux.filter(l => !actifA(p, l));
  if (!inactifs.length) return '';
  return `<span class="tag grey">${inactifs.length === LIEUX.length ? 'inactif' : 'inactif à ' + inactifs.join(', ')}</span>`;
}

function vueEtatStock() {
  let produits = produitsFiltres(LIEUX);
  if (S.st.alertes) produits = S.data.products.filter(p => LIEUX.some(l => enAlerte(p, l)));
  const n = nbAlertes();
  const cellule = (p, l) => { const s = stockLieu(p.id, l);
    if (!actifA(p, l) && s.qte === 0) return '<td class="muted" title="Inactif ici">—</td>';
    return `<td class="${enAlerte(p, l) ? 'low' : ''}"><strong>${s.qte}</strong>${s.min && actifA(p, l) ? `<span class="small muted"> / min ${s.min}</span>` : ''}</td>`; };
  return `<div class="alertbar ${n ? 'warn' : 'ok'}">
      <span>${n ? `🚨 <strong>${n} alerte${n > 1 ? 's' : ''}</strong> : produit sous le seuil minimum` : '✅ Aucun produit sous le seuil minimum'}</span>
      ${n ? `<button class="btn small" data-act="stalertes">${S.st.alertes ? 'Tout afficher' : 'Voir les alertes'}</button>` : ''}</div>
    ${S.st.alertes ? '' : filtresProduits(`<button class="${!S.st.search && S.st.cat === '*' ? 'on' : ''}" data-act="stcat" data-v="*">Tous</button>`, LIEUX)}
    <div class="card tablecard"><table class="stocktable">
      <thead><tr><th>Produit</th><th>Thuin</th><th>Thuillies</th></tr></thead>
      <tbody>${produits.map(p => `<tr><td>${esc(p.name)}<span class="small muted"> · ${esc(p.category)}</span> ${marqueInactif(p, LIEUX)}</td>${cellule(p, 'Thuin')}${cellule(p, 'Thuillies')}</tr>`).join('')
        || '<tr><td colspan="3" class="muted">Aucun produit.</td></tr>'}</tbody></table></div>
    <p class="small muted">Stocks calculés à partir de l'onglet StockMovements ; seuils lus dans StockReport.</p>`;
}

function vueSaisieStock() {
  const m = S.st.mode, info = MODES_STOCK[m];
  const lieuAffiche = m === 'transfert' ? S.st.from : S.st.location;
  const lieuxConcernes = m === 'transfert' ? [S.st.from, S.st.to] : [S.st.location];
  const lignes = lignesStock();
  const enligne = enLigne();
  return `<div class="card stockform">
      <div class="seg modes">${Object.keys(MODES_STOCK).map(k => `<button class="${m === k ? 'on' : ''}" data-act="stmode" data-v="${k}">${MODES_STOCK[k].titre}</button>`).join('')}</div>
      <div class="grid2">
        ${m === 'transfert'
          ? `<div class="field"><span>Trajet</span><div class="trajet"><strong>${S.st.from}</strong><button class="btn small" data-act="stswap" title="Inverser">⇄</button><strong>${S.st.to}</strong></div></div>`
          : `<div class="field"><span>Lieu</span><div class="seg">${LIEUX.map(l => `<button class="${S.st.location === l ? 'on' : ''}" data-act="stloc" data-v="${l}">${l}</button>`).join('')}</div></div>`}
        <label class="field"><span>Date</span><input type="date" id="st-date" value="${esc(S.st.date)}" data-change="stdate"></label>
      </div>
      <label class="field"><span>Commentaire <em>(facultatif)</em></span><input id="st-comment" value="${esc(S.st.comment)}" data-input="stcomment" maxlength="200" autocomplete="off" placeholder="${esc(info.aide)}"></label>
    </div>
    ${m === 'inventaire' ? `<p class="note">Comptez les produits présents à <strong>${esc(S.st.location)}</strong> et tapez la quantité trouvée. Un produit laissé vide n'est pas modifié. À la validation, le stock de chaque produit compté devient la quantité comptée et l'écart est noté « Inventaire ».</p>` : ''}
    ${lignes.length && m === 'inventaire' ? `<div class="card recap"><div class="row gap"><strong>${lignes.length} produit(s) compté(s) · ${lignes.filter(l => l.ecart).length} écart(s)</strong><button class="link danger" data-act="stclear">Vider</button></div>
      <p>${lignes.filter(l => l.ecart).map(l => `<span class="chip">${esc(l.p.name)} : <strong>${l.ecart > 0 ? '+' : '−'}${Math.abs(l.ecart)}</strong></span>`).join(' ') || '<span class="muted small">Aucun écart pour l\'instant.</span>'}</p></div>` : ''}
    ${lignes.length && m !== 'inventaire' ? `<div class="card recap"><div class="row gap"><strong>Votre saisie</strong><button class="link danger" data-act="stclear">Vider</button></div>
      <p>${lignes.map(l => { const res = m === 'entree' ? null : stockLieu(l.p.id, lieuAffiche).qte - l.q;
        return `<span class="chip">${esc(l.p.name)} : <strong>${m === 'entree' ? '+' : '−'}${l.q}</strong>${res !== null && res < 0 ? ' <span class="error-text">(stock négatif)</span>' : ''}</span>`; }).join(' ')}</p></div>` : ''}
    ${filtresProduits('', lieuxConcernes)}
    <div class="stlist">${produitsFiltres(lieuxConcernes).map(p => { const q = S.st.items[p.id] || 0, s = stockLieu(p.id, lieuAffiche);
      if (m === 'inventaire') {
        const c = (S.st.counts || {})[p.id], compte = c !== undefined, ecart = compte ? c - s.qte : 0;
        return `<div class="strow ${compte ? 'in' : ''}"><div><strong>${esc(p.name)} ${marqueInactif(p, lieuxConcernes)}</strong><span class="small muted">Système : ${s.qte}${compte ? ' · <strong class="' + (ecart ? 'error-text' : '') + '">' + (ecart ? 'écart ' + (ecart > 0 ? '+' : '−') + Math.abs(ecart) : 'pas d\'écart ✓') + '</strong>' : ''}</span></div>
          <div class="qty inv"><input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" id="stq-${esc(p.id)}" data-stq="${esc(p.id)}" value="${compte ? c : ''}" placeholder="compté" autocomplete="off" aria-label="Quantité comptée"></div></div>`;
      }
      return `<div class="strow ${q ? 'in' : ''}"><div><strong>${esc(p.name)} ${marqueInactif(p, lieuxConcernes)}</strong><span class="small ${s.bas ? 'error-text' : 'muted'}">Stock ${esc(lieuAffiche)} : ${s.qte}</span></div>
        <div class="qty"><button data-act="stminus" data-id="${esc(p.id)}" ${q ? '' : 'disabled'} aria-label="Moins">−</button>
        <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" id="stq-${esc(p.id)}" data-stq="${esc(p.id)}" value="${q || ''}" placeholder="0" autocomplete="off">
        <button data-act="stplus" data-id="${esc(p.id)}" aria-label="Plus">+</button></div></div>`; }).join('') || '<p class="muted">Aucun produit.</p>'}</div>
    <div class="stockbar"><button class="btn primary big full" data-act="stsave" ${lignes.length && !S.ui.busy && enligne ? '' : 'disabled'}>
      ${S.ui.busy ? 'Enregistrement…' : !enligne ? 'Pas de réseau' : lignes.length ? info.bouton + ' (' + lignes.length + ' produit' + (lignes.length > 1 ? 's' : '') + ')' : 'Indiquez des quantités'}</button></div>`;
}

function finVente(vente, message, type) {
  // Vente suivante : date du jour ; on garde le lieu choisi si la vente était déjà datée d'aujourd'hui
  S.sale = nouvelleVente();
  if (vente.date === S.sale.date) S.sale.location = vente.location;
  sauverVente();
  S.ui.busy = false; S.ui.cartOpen = false; S.ui.clientSearch = ''; S.ui.search = '';
  notifier(message, type);
}

let envoiEnCours = false;
async function envoyerFile() {
  if (envoiEnCours || !S.queue.length || !S.session) return;
  envoiEnCours = true; render();
  try {
    while (S.queue.length) {
      const v = S.queue[0];
      try {
        await api('createSale', { sale: v });
        S.envoyees.push(S.queue.shift()); ecrire(K.queue, S.queue);
      } catch (e) {
        if (e.code === 'NETWORK' || e.code === 'BUSY' || e.code === 'SCRIPT_AUTH') break;
        if (erreurSession(e)) break;
        // Refus définitif (ex. client supprimé) : mise de côté, visible à l'écran
        S.failed.push(Object.assign({}, v, { error: e.message })); ecrire(K.failed, S.failed);
        S.queue.shift(); ecrire(K.queue, S.queue);
      }
    }
    if (!S.queue.length) notifier('Toutes les ventes en attente sont envoyées', 'ok');
  } finally {
    envoiEnCours = false; render();
  }
}

async function creerClient(nom) {
  nom = String(nom || '').replace(/\s+/g, ' ').trim();
  if (nom.length < 2) { notifier('Nom trop court', 'error'); return; }
  S.ui.busy = true; render();
  try {
    const d = await api('createClient', { name: nom });
    if (!S.data.clients.find(c => c.id === d.client.id)) S.data.clients.push(d.client);
    ecrire(K.cache, S.data);
    S.sale.clientId = d.client.id; sauverVente();
    S.ui.modal = null; S.ui.busy = false; S.ui.clientSearch = '';
    notifier(d.existing ? 'Ce client existait déjà : il est sélectionné' : 'Client « ' + d.client.name + ' » créé', 'ok');
  } catch (e) {
    S.ui.busy = false;
    if (erreurSession(e)) return;
    notifier(e.code === 'NETWORK' ? 'Pas de réseau : création de client impossible. Choisissez un client existant.' : e.message, 'error');
  }
}

/* ---------------- Notifications ---------------- */

let minuterieToast;
function notifier(message, type) {
  S.toast = { message: message, type: type || 'info' };
  clearTimeout(minuterieToast);
  minuterieToast = setTimeout(() => { S.toast = null; render(); }, type === 'error' ? 6000 : 3500);
  render();
}

/* ---------------- Affichage ---------------- */

let champEnSaisie = null; // id du champ dont la frappe a déclenché l'affichage
let affichageEnAttente = false;

function render() {
  const app = document.getElementById('app');
  // Pendant la saisie d'une date au clavier (jour, mois, année), on ne redessine pas :
  // l'affichage est fait quand on quitte le champ.
  const ae = document.activeElement;
  if (ae && ae.tagName === 'INPUT' && ae.type === 'date' && app.contains(ae)) { affichageEnAttente = true; return; }
  affichageEnAttente = false;
  // Le champ en cours de saisie est conservé tel quel (curseur, clavier du téléphone) :
  // seul le reste de l'écran est redessiné autour de lui.
  const actif = document.activeElement;
  const garde = actif && actif.id && (actif.tagName === 'INPUT' || actif.tagName === 'TEXTAREA') && actif.type !== 'checkbox' ? actif : null;
  let selection = null;
  if (garde) { try { selection = [garde.selectionStart, garde.selectionEnd]; } catch (e) { /* champ sans curseur */ } }

  let html;
  switch (S.screen) {
    case 'config': html = vueConfig(); break;
    case 'login': html = vueConnexion(); break;
    case 'pending': html = vueAttente(); break;
    case 'blocked': html = vueBloque(); break;
    case 'main': html = S.data ? vuePrincipale() : vueSansDonnees(); break;
    default: html = '<div class="center-screen"><div class="spinner"></div></div>';
  }
  app.innerHTML = html + vueModal() + vueToast();

  if (S.screen === 'login') preparerGoogle();
  if (garde) {
    const neuf = document.getElementById(garde.id);
    if (neuf && neuf.tagName === garde.tagName && neuf.type === garde.type) {
      ['class', 'placeholder', 'maxlength'].forEach(a => { const v = neuf.getAttribute(a); if (v === null) garde.removeAttribute(a); else garde.setAttribute(a, v); });
      garde.disabled = neuf.disabled;
      // Valeur remise à jour seulement si le changement ne vient pas de la frappe (ex. saisie vidée après enregistrement)
      if (garde.id !== champEnSaisie && garde.value !== neuf.value) { garde.value = neuf.value; selection = null; }
      neuf.replaceWith(garde);
      garde.focus({ preventScroll: true });
      if (selection && selection[0] !== null) { try { garde.setSelectionRange(selection[0], selection[1]); } catch (e) { /* champ sans curseur */ } }
    } else if (neuf) {
      neuf.focus({ preventScroll: true });
    }
  }
}

function vueConfig() {
  return `<div class="center-screen"><div class="card narrow">
    <h1>Configuration incomplète</h1>
    <p>Ouvrez le fichier <code>config.js</code> et collez l'adresse Apps Script et l'identifiant Google (guide, étape 5).</p>
  </div></div>`;
}

/* ---------------- Installation de l'application ---------------- */

function estInstallee() {
  return S.installee || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
function plateforme() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'pc';
}
// Bouton visible tant que l'application n'est pas installée (masquable 30 jours avec « Plus tard »)
function installProposee() {
  if (estInstallee()) return false;
  const plus = Number(lire('bar.installPlusTard') || 0);
  if (plus && Date.now() - plus < 30 * 86400000) return false;
  return !!S.installPrompt || plateforme() !== 'pc';
}
function vueInstallation(compact) {
  if (!installProposee()) return '';
  return `<div class="install ${compact ? 'compact' : ''}">
    <span class="install-txt"><strong>📲 Installer l'application</strong><span>Une icône « Bar » sur votre ${plateforme() === 'pc' ? 'ordinateur' : 'téléphone'}, ouverture en plein écran, plus rapide.</span></span>
    <span class="install-btns"><button class="btn primary small" data-act="installer">Installer</button>
    <button class="link small" data-act="installplustard">Plus tard</button></span></div>`;
}
async function installer() {
  if (S.installPrompt) {
    const p = S.installPrompt; S.installPrompt = null;
    try { p.prompt(); const choix = await p.userChoice; if (choix && choix.outcome === 'accepted') S.installee = true; } catch (e) { /* refusé */ }
    render(); return;
  }
  S.ui.modal = { type: 'install' }; render();
}
function vueAideInstallation() {
  const os = plateforme();
  const etapes = os === 'ios'
    ? ['Ouvrez cette page dans <strong>Safari</strong> (pas dans une autre application).', 'Touchez le bouton <strong>Partager</strong> (carré avec une flèche vers le haut), en bas ou en haut de l\'écran.',
       'Faites défiler et choisissez <strong>« Sur l\'écran d\'accueil »</strong>.', 'Touchez <strong>Ajouter</strong> : l\'icône « Bar » apparaît sur l\'écran d\'accueil.']
    : os === 'android'
      ? ['Ouvrez cette page dans <strong>Chrome</strong>.', 'Touchez le menu <strong>⋮</strong> en haut à droite.',
         'Choisissez <strong>« Ajouter à l\'écran d\'accueil »</strong> puis <strong>« Installer »</strong>.', 'L\'icône « Bar » apparaît sur l\'écran d\'accueil.']
      : ['Ouvrez cette page dans <strong>Chrome</strong> ou <strong>Edge</strong>.', 'Cliquez sur l\'icône d\'installation à droite de la barre d\'adresse (écran avec une flèche), ou menu <strong>⋮</strong> → <strong>« Installer… »</strong>.'];
  return `<h2>Installer l'application</h2>
    <ol class="etapes">${etapes.map(e => '<li>' + e + '</li>').join('')}</ol>
    <p class="small muted">Ensuite, ouvrez toujours le bar depuis cette icône. Vous restez connecté.</p>
    <div class="row end"><button class="btn primary" data-act="closemodal">Compris</button></div>`;
}

function vueConnexion() {
  return `<div class="center-screen login">
    <div class="card narrow">
      <img src="icons/icon.svg" alt="" class="logo">
      <h1>Bar du club</h1>
      <p class="muted">${esc(CFG.CLUB_NAME || '')}</p>
      ${S.queue.length ? `<p class="note warn">${S.queue.length} vente(s) en attente d'envoi sur cet appareil : elles partiront après la connexion.</p>` : ''}
      <div id="gbtn" class="gbtn" ${S.ui.busy ? 'hidden' : ''}></div>
      ${S.ui.busy ? '<div class="spinner"></div><p class="muted">Connexion…</p>' : ''}
      ${S.ui.loginError ? `<p class="note error">${esc(S.ui.loginError)}</p>` : ''}
      <p class="small muted">Connexion avec votre compte Google. Vous resterez connecté ${30} jours sur cet appareil.</p>
    </div>
    ${vueInstallation(true)}
  </div>`;
}

function vueAttente() {
  return `<div class="center-screen"><div class="card narrow">
    <h1>Compte en attente</h1>
    <p>Bonjour ${esc(S.user && S.user.name || '')}. Votre compte <strong>${esc(S.user && S.user.email || '')}</strong> doit être validé par un administrateur avant de pouvoir encaisser.</p>
    <div class="row gap"><button class="btn primary" data-act="recheck" ${S.ui.busy ? 'disabled' : ''}>Vérifier à nouveau</button>
    <button class="btn ghost" data-act="logout">Se déconnecter</button></div>
  </div></div>`;
}

function vueBloque() {
  return `<div class="center-screen"><div class="card narrow">
    <h1>Compte bloqué</h1><p>Ce compte ne peut pas utiliser l'application. Contactez un administrateur du club.</p>
    <button class="btn ghost" data-act="tologin">Retour</button></div></div>`;
}

function vueSansDonnees() {
  return `<div class="center-screen"><div class="card narrow">
    <h1>Pas de réseau</h1><p>Le premier chargement de l'application demande une connexion Internet.</p>
    <button class="btn primary" data-act="reload">Réessayer</button></div></div>`;
}

function vueEntete() {
  const u = S.user || {};
  const etat = enLigne()
    ? `<span class="pill ok" title="Connecté au serveur">● En ligne</span>`
    : `<span class="pill off" title="Pas de réseau">● Hors ligne</span>`;
  return `<header class="topbar">
    <button class="brand" data-act="home" title="Menu principal"><img src="icons/icon.svg" alt=""><span>Bar</span></button>
    <div class="top-right">${etat}
      <button class="userbtn" data-act="menu" aria-label="Menu">${esc((u.name || u.email || '?').slice(0, 1).toUpperCase())}</button>
      ${S.ui.menuOpen ? `<div class="menu">
        <div class="menu-head"><strong>${esc(u.name || '')}</strong><span>${esc(u.email || '')}</span><span class="tag">${esc(ROLES[u.role] || u.role || '')}</span></div>
        <button data-act="refresh">Recharger les produits et stocks</button>
        ${S.installPrompt ? '<button data-act="install">Installer l\'application</button>' : ''}
        <button data-act="logout">Se déconnecter</button>
        <div class="menu-foot">Version ${VERSION}</div>
      </div>` : ''}
    </div>
  </header>`;
}

function vueBandeaux() {
  let h = '';
  if (S.erreurServeur) {
    const admin = S.erreurServeur.code === 'SCRIPT_AUTH';
    h += `<div class="banner error"><span>⚠️ <strong>${admin ? 'Le serveur doit être réautorisé' : 'Le serveur refuse le chargement'}</strong> · ${esc(S.erreurServeur.message || S.erreurServeur.code)}
      ${admin ? '<br>Les ventes restent possibles : elles sont gardées sur l\'appareil et seront envoyées dès que le problème sera réglé.' : ''}</span>
      <button class="btn small" data-act="rechargerserveur">Réessayer</button></div>`;
  }
  if (S.queue.length) {
    h += `<div class="banner warn"><span>⏳ <strong>${S.queue.length} vente${S.queue.length > 1 ? 's' : ''} en attente d'envoi</strong> · gardée${S.queue.length > 1 ? 's' : ''} sur cet appareil</span>
      <button class="btn small" data-act="flush" ${envoiEnCours ? 'disabled' : ''}>${envoiEnCours ? 'Envoi…' : 'Envoyer maintenant'}</button></div>`;
  }
  if (S.failed.length) {
    h += `<div class="banner error"><span>⚠️ <strong>${S.failed.length} vente${S.failed.length > 1 ? 's' : ''} refusée${S.failed.length > 1 ? 's' : ''}</strong> par le serveur</span>
      <button class="btn small" data-act="showfailed">Voir</button></div>`;
  }
  if (S.data && S.data.capacity && S.data.capacity.warn) {
    h += `<div class="banner warn"><span>Le fichier approche de la limite de Google Sheets (${Math.round(S.data.capacity.cells / 1e5) / 10} millions de cellules sur 10). Pensez à créer la nouvelle saison.</span></div>`;
  }
  return h;
}

function vueAccueil() {
  const u = S.user || {};
  const admin = u.role === 'master' || u.role === 'admin';
  const tuile = (act, icone, titre, texte, classe, bientot) => `<button class="tile ${classe || ''}" data-act="${act}" ${bientot ? 'disabled' : ''}>
      <span class="tile-icon">${icone}</span><span class="tile-text"><strong>${titre}</strong><span>${texte}</span></span>
      ${bientot ? '<span class="soon">Bientôt</span>' : ''}</button>`;
  const enCours = Object.keys(S.sale.items).length;
  return `<div class="home">
    <div class="hero"><div>
      <h1>Bar du Badminton Club</h1>
      <p>${esc(u.name || '')} · ${esc(u.email || '')} <span class="tag light">${esc(ROLES[u.role] || u.role || '')}</span></p>
    </div></div>
    ${vueInstallation()}
    <div class="tiles">
      ${tuile('newsale', '＋', enCours ? 'Reprendre la vente' : 'Nouvelle vente', enCours ? 'Une vente commencée n\'est pas encore validée' : 'Lancer une nouvelle commande au bar', 'main')}
      ${peutVoirHistorique() ? tuile('historique', '↺', peutModifierVentes() ? 'Modifier / Consulter' : 'Consulter les ventes', peutModifierVentes() ? 'Rechercher, modifier ou annuler une vente passée' : 'Rechercher et consulter les ventes passées', '') : ''}
      ${tuile('ardoises', '▤', 'Ardoises en cours', S.data && S.data.ardoises ? (() => { const v = Object.values(S.data.ardoises); return v.length + ' client' + (v.length > 1 ? 's' : '') + ' · ' + euro(v.reduce((a, b) => a + b, 0)) + ' à encaisser'; })() : 'Consulter et solder les consommations à crédit', 'wide')}
    </div>
    ${admin || peutVoirStock() ? `<h3 class="section">Espace administration</h3>
    <div class="tiles admin">
      ${peutVoirStock() ? tuile('stock', '◫', 'Stocks & inventaires', (() => { const n = nbAlertes(); return n ? n + ' produit' + (n > 1 ? 's' : '') + ' sous le seuil · livraisons, sorties, transferts' : 'Livraisons, sorties, transferts et état des stocks'; })(), 'wide') : ''}
      ${peutGererProduits() ? tuile('produits', '🏷', 'Produits', 'Créer un produit, modifier les prix, activer ou désactiver', 'wide') : ''}
      ${S.user && S.user.role === 'master' ? tuile('acces', '👥', 'Utilisateurs et accès', 'Valider les nouveaux comptes, rôles, blocages, droits par rôle', 'wide') : ''}
      ${admin ? tuile('config', '⚙', 'Configuration', 'Saison en cours, nouvelle saison, taille du fichier, sécurité', 'wide') : ''}
    </div>` : ''}
  </div>`;
}

function vuePrincipale() {
  if (S.view === 'home') return `${vueEntete()}${vueBandeaux()}<main class="layout">${vueAccueil()}</main>`;
  if (S.view === 'produits') return `${vueEntete()}${vueBandeaux()}<main class="layout"><div class="ardpage">${vueProduits()}</div></main>`;
  if (S.view === 'acces') return `${vueEntete()}${vueBandeaux()}<main class="layout"><div class="ardpage">${vueAcces()}</div></main>`;
  if (S.view === 'config') return `${vueEntete()}${vueBandeaux()}<main class="layout"><div class="ardpage">${vueConfiguration()}</div></main>`;
  if (S.view === 'historique') return `${vueEntete()}${vueBandeaux()}<main class="layout"><div class="ardpage">${vueHistorique()}</div></main>`;
  if (S.view === 'stock') return `${vueEntete()}${vueBandeaux()}<main class="layout"><div class="stockpage">${vueStock()}</div></main>`;
  if (S.view === 'ardoises') return `${vueEntete()}${vueBandeaux()}<main class="layout"><div class="ardpage">${vueArdoises()}</div></main>`;
  const corps = (S.edit ? `<div class="editbar"><span>✏️ <strong>Modification de la vente</strong> ${esc(S.edit.label)}${S.edit.bancontact
        ? '<br><span class="small">🔒 Payée par QR Bancontact : le total doit rester ' + euro(S.edit.totalOrig) + ' et le paiement « ' + esc(S.sale.payment) + ' ».</span>' : ''}</span>
      <button class="btn small" data-act="editquit">Abandonner</button></div>` : '') + (S.sale.step === 'details' ? vueDetails() : vueCatalogue());
  return `${vueEntete()}${vueBandeaux()}
    <main class="layout ${S.sale.step === 'catalog' ? 'with-cart' : ''}">
      <section class="content">${corps}</section>
      ${S.sale.step === 'catalog' ? `<aside class="cart ${S.ui.cartOpen ? 'open' : ''}">${vuePanier()}</aside>` : ''}
    </main>
    ${S.sale.step === 'catalog' ? vueBarreMobile() : ''}`;
}

function vueDetails() {
  const c = client();
  const recherche = sansAccent(S.ui.clientSearch);
  const speciaux = S.data.clients.filter(x => x.id === 'c_ext' || x.id === 'c_club');
  const autres = S.data.clients.filter(x => x.id !== 'c_ext' && x.id !== 'c_club')
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  let liste = speciaux.concat(autres);
  if (recherche) liste = liste.filter(x => sansAccent(x.name).indexOf(recherche) >= 0);
  const enligne = enLigne();
  return `<div class="card details">
    <h2>Nouvelle vente</h2>
    <div class="grid2">
      <label class="field"><span>Date</span><input type="date" id="f-date" value="${esc(S.sale.date)}" data-change="date"></label>
      ${S.edit ? '' : noteSoiree(S.sale.date)}
      <div class="field"><span>Lieu</span><div class="seg">
        ${LIEUX.map(l => `<button class="${S.sale.location === l ? 'on' : ''}" data-act="loc" data-v="${l}">${l}</button>`).join('')}
      </div></div>
    </div>
    <div class="field"><span>Client <em>obligatoire</em></span>
      ${c ? `<div class="chosen"><div><strong>${esc(c.name)}</strong>${estExterne(c) ? '<span class="tag amber">Tarif 2</span>' : '<span class="tag">Tarif 1</span>'}${ardoiseDe(c) ? `<span class="tag red">Ardoise : ${euro(ardoiseDe(c))}</span>` : ''}</div>
        <button class="btn ghost small" data-act="clearclient">Changer</button></div>` : `
      <div class="row gap">
        <input type="search" id="f-client" placeholder="Rechercher un client…" value="${esc(S.ui.clientSearch)}" data-input="clientSearch" autocomplete="off">
        <button class="btn" data-act="newclient" ${enligne ? '' : 'disabled title="Demande le réseau"'}>+ Nouveau</button>
      </div>
      ${enligne ? '' : '<p class="small muted">Sans réseau, seuls les clients existants peuvent être choisis.</p>'}
      <div class="clientlist">
        ${liste.slice(0, 60).map(x => `<button class="client ${estExterne(x) ? 'ext' : ''}" data-act="pickclient" data-id="${esc(x.id)}">
          <span>${esc(x.name)}</span>${estExterne(x) ? '<span class="tag amber">Tarif 2</span>' : ''}</button>`).join('')}
        ${!liste.length ? `<p class="muted small">Aucun client trouvé.${enligne && S.ui.clientSearch ? ` <button class="link" data-act="newclient">Créer « ${esc(S.ui.clientSearch)} »</button>` : ''}</p>` : ''}
      </div>`}
    </div>
    <div class="row end"><button class="btn ghost big" data-act="${S.edit ? 'editquit' : 'home'}">${S.edit ? 'Abandonner' : '← Menu'}</button><button class="btn primary big" data-act="tocatalog" ${c ? '' : 'disabled'}>Continuer vers les produits →</button></div>
  </div>`;
}

function vueCatalogue() {
  const c = client();
  const cats = S.data.categories;
  const q = sansAccent(S.ui.search);
  let produits = S.data.products.filter(actifIci);
  if (q) produits = produits.filter(p => sansAccent(p.name).indexOf(q) >= 0);
  else produits = produits.filter(p => p.category === S.ui.category);
  return `<div class="salebar">
      <div><strong>${esc(c ? c.name : '')}</strong> ${estExterne(c) ? '<span class="tag amber">Tarif 2</span>' : ''}
      <span class="muted">· ${S.sale.location} · ${dateFr(S.sale.date)}</span></div>
      <button class="btn ghost small" data-act="todetails">Modifier</button>
    </div>
    <div class="toolbar">
      <div class="tabs">${cats.map(k => `<button class="${!q && S.ui.category === k ? 'on' : ''}" data-act="cat" data-v="${esc(k)}">${esc(k)}</button>`).join('')}</div>
      <input type="search" id="f-search" placeholder="Rechercher…" value="${esc(S.ui.search)}" data-input="search" autocomplete="off">
    </div>
    <div class="products">
      ${produits.map(p => {
        const s = stockDe(p.id), q2 = S.sale.items[p.id] || 0;
        return `<div class="product ${q2 ? 'in' : ''}">
          <button class="pmain" data-act="add" data-id="${esc(p.id)}">
            <span class="pname">${esc(p.name)}</span>
            <span class="pprice">${euro(prix(p))}</span>
            ${s ? `<span class="pstock ${s.bas ? 'low' : ''}">Stock : ${s.qte}${s.bas ? ' · bas' : ''}</span>` : ''}
          </button>
          <div class="qty">
            <button data-act="minus" data-id="${esc(p.id)}" ${q2 ? '' : 'disabled'} aria-label="Retirer">−</button>
            <span>${q2}</span>
            <button data-act="add" data-id="${esc(p.id)}" aria-label="Ajouter">+</button>
          </div>
        </div>`;
      }).join('') || '<p class="muted">Aucun produit actif ici pour cette recherche.</p>'}
    </div>`;
}

function vuePanier() {
  const lignes = lignesPanier();
  const total = totalPanier();
  const modes = (S.data.paymentMethods || []);
  return `<div class="cart-inner">
    <div class="cart-head"><h2>Panier</h2><button class="btn ghost small mobile-only" data-act="closecart">Fermer</button></div>
    ${lignes.length ? `<ul class="lines">${lignes.map(l => `<li>
        <div class="lname">${esc(l.p.name)}<span class="muted small">${euro(prix(l.p))} × ${l.q}</span></div>
        <div class="qty small"><button data-act="minus" data-id="${esc(l.p.id)}">−</button><span>${l.q}</span><button data-act="add" data-id="${esc(l.p.id)}">+</button></div>
        <div class="lsub">${euro(l.st)}</div></li>`).join('')}</ul>` : '<p class="muted empty">Touchez un produit pour l\'ajouter.</p>'}
    <div class="total"><span>Total</span><strong>${euro(total)}</strong></div>
    <div class="pay"><span class="small muted">Paiement</span>
      <div class="paygrid">${modes.map(m => `<button class="${S.sale.payment === m ? 'on' : ''} ${sansAccent(m) === 'impaye' ? 'unpaid' : ''}" data-act="pay" data-v="${esc(m)}">${esc(m)}</button>`).join('')}</div>
    </div>
    <button class="btn primary big full" data-act="validate" ${lignes.length && S.sale.payment && !S.ui.busy && (!S.edit || enLigne()) ? '' : 'disabled'}>
      ${S.ui.busy ? 'Enregistrement…' : S.edit && !enLigne() ? 'Pas de réseau' : !S.sale.payment ? 'Choisissez le paiement' : S.edit ? 'Enregistrer les modifications' : qrDynamiqueDispo() ? 'Afficher le QR Bancontact' : 'Valider la vente'}</button>
    ${lignes.length ? '<button class="link danger" data-act="askclear">Vider le panier</button>' : ''}
  </div>`;
}

function vueBarreMobile() {
  const n = nbArticles();
  return `<div class="mobilebar"><button class="btn primary big full" data-act="opencart">
    <span>Panier · ${n} article${n > 1 ? 's' : ''}</span><strong>${euro(totalPanier())}</strong></button></div>`;
}

function vueModal() {
  const m = S.ui.modal;
  if (!m) return '';
  let c = '';
  if (m.type === 'newclient') {
    c = `<h2>Nouveau client</h2>
      <label class="field"><span>Nom</span><input id="f-newclient" value="${esc(m.name || '')}" data-input="modalName" maxlength="60" autocomplete="off"></label>
      <div class="row end gap"><button class="btn ghost" data-act="closemodal">Annuler</button>
      <button class="btn primary" data-act="createclient" ${S.ui.busy ? 'disabled' : ''}>${S.ui.busy ? 'Création…' : 'Créer'}</button></div>`;
  } else if (m.type === 'logout') {
    c = `<h2>Ventes pas encore envoyées</h2>
      <p>${S.queue.length} vente(s) sont gardées sur cet appareil. Restez connecté pour qu'elles partent automatiquement dès que le réseau revient.</p>
      <div class="row end gap"><button class="btn primary" data-act="closemodal">Rester connecté</button>
      <button class="btn ghost danger" data-act="forcelogout">Me déconnecter quand même</button></div>`;
  } else if (m.type === 'clear') {
    c = `<h2>Vider le panier ?</h2><div class="row end gap"><button class="btn ghost" data-act="closemodal">Non</button>
      <button class="btn primary" data-act="clearcart">Oui, vider</button></div>`;
  } else if (m.type === 'season') {
    const i = S.conf.info, max = aujourdhui();
    c = `<h2>Créer la nouvelle saison</h2>
      <label class="field"><span>Date de début de la nouvelle saison</span><input type="date" id="f-season" value="${esc(m.start)}" max="${max}" data-change="seasonstart"></label>
      <ul class="small"><li>Le fichier actuel est copié (produits, clients, utilisateurs, formules, Rapports, réglages).</li>
      <li>Ventes et mouvements sont vidés ; le stock de chaque produit est reporté.</li>
      <li>Les ardoises impayées sont reportées.</li>
      <li>Les produits inactifs à Thuin et à Thuillies sont retirés (sauf s'il en reste en stock ou sur une ardoise).</li>
      <li>Les ventes et mouvements datés à partir de cette date sont déplacés dans le nouveau fichier.</li>
      <li>L'application utilise ensuite le nouveau fichier ; l'ancien reste comme archive.</li></ul>
      <p class="small muted">Cela peut prendre une minute. Ne fermez pas l'application.</p>
      <div class="row end gap"><button class="btn ghost" data-act="closemodal" ${S.ui.busy ? 'disabled' : ''}>Retour</button>
      <button class="btn primary" data-act="seasongo" ${S.ui.busy || !m.start || m.start > max || (i && i.debut && m.start <= i.debut) ? 'disabled' : ''}>${S.ui.busy ? 'Création en cours…' : 'Créer la saison du ' + (m.start ? dateFr(m.start) : '…')}</button></div>`;
  } else if (m.type === 'dette') {
    c = vueDette();
  } else if (m.type === 'produit') {
    c = vueFormProduit();
  } else if (m.type === 'install') {
    c = vueAideInstallation();
  } else if (m.type === 'qr') {
    c = vueQr();
  } else if (m.type === 'adduser') {
    c = `<h2>Ajouter un utilisateur</h2>
      <p class="small muted">La personne se connectera ensuite avec ce compte Google, sans validation supplémentaire.</p>
      <label class="field"><span>Adresse e-mail du compte Google</span><input id="f-uemail" type="email" value="${esc(m.email || '')}" data-input="modalUEmail" autocomplete="off"></label>
      <label class="field"><span>Nom</span><input id="f-uname" value="${esc(m.name || '')}" data-input="modalUName" maxlength="60" autocomplete="off"></label>
      <div class="field"><span>Rôle</span><div class="seg">${['volunteer', 'admin', 'master'].map(r => `<button class="${m.role === r ? 'on' : ''}" data-act="adduserrole" data-v="${r}">${LIBELLES_ROLES[r]}</button>`).join('')}</div></div>
      <div class="row end gap"><button class="btn ghost" data-act="closemodal">Annuler</button>
      <button class="btn primary" data-act="addusergo" ${S.ui.busy ? 'disabled' : ''}>${S.ui.busy ? 'Ajout…' : 'Ajouter'}</button></div>`;
  } else if (m.type === 'logoutall') {
    c = `<h2>Déconnecter tous les appareils ?</h2><p>Tous les téléphones et PC, y compris le vôtre, devront se reconnecter avec Google. Les ventes pas encore envoyées restent sur leur appareil et partiront après la reconnexion.</p>
      <div class="row end gap"><button class="btn ghost" data-act="closemodal">Retour</button><button class="btn danger" data-act="logoutallgo">Tout déconnecter</button></div>`;
  } else if (m.type === 'cancelsale') {
    const v = venteDe(m.id);
    c = `<h2>Annuler cette vente ?</h2>
      <p>${v ? esc(dateFr(v.date) + ' · ' + v.location + ' · ' + v.clientName) + ' · <strong>' + euro(v.total) + '</strong>' : ''}</p>
      <p class="small muted">La vente reste visible dans l'historique avec la mention « Annulée », son montant passe à 0 dans vos rapports et le stock est remis.</p>
      ${v && v.bancontact ? '<p class="note warn">Cette vente a été payée par QR Bancontact : l\'annulation ne rembourse pas le client. Le remboursement se fait depuis votre espace Bancontact Pro.</p>' : ''}
      <label class="field"><span>Motif <em>(facultatif)</em></span><input id="f-reason" value="${esc(m.reason || '')}" data-input="modalReason" maxlength="150" autocomplete="off" placeholder="ex. erreur de client, vente encodée deux fois"></label>
      <div class="row end gap"><button class="btn ghost" data-act="closemodal">Retour</button>
      <button class="btn danger" data-act="confirmcancel" ${S.ui.busy ? 'disabled' : ''}>${S.ui.busy ? 'Annulation…' : 'Annuler la vente'}</button></div>`;
  } else if (m.type === 'failed') {
    c = `<h2>Ventes refusées</h2><p class="small muted">Le serveur a refusé ces ventes. Notez-les puis refaites-les si nécessaire.</p>
      <ul class="failed">${S.failed.map(v => `<li><strong>${dateFr(v.date)} · ${esc(v.location)} · ${esc(v.client_name || v.client_id)}</strong> · ${euro(v.total)} · ${esc(v.payment_method)}<br>
        <span class="small">${v.lines.map(l => { const p = produit(l.product_id); return esc(p ? p.name : l.product_id) + ' × ' + l.quantity; }).join(', ')}</span><br>
        <span class="small error-text">${esc(v.error)}</span></li>`).join('')}</ul>
      <div class="row end gap"><button class="btn ghost" data-act="closemodal">Fermer</button><button class="btn danger" data-act="clearfailed">Effacer la liste</button></div>`;
  }
  return `<div class="overlay" data-act="closemodal-bg"><div class="modal" role="dialog">${c}</div></div>`;
}

function vueToast() {
  return S.toast ? `<div class="toast ${S.toast.type}" role="status">${esc(S.toast.message)}</div>` : '';
}

/* ---------------- Actions ---------------- */

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (S.ui.menuOpen && !e.target.closest('.menu')) { S.ui.menuOpen = false; render(); } return; }
  if (el.disabled) return;
  const id = el.dataset.id, v = el.dataset.v;
  switch (el.dataset.act) {
    case 'menu': S.ui.menuOpen = !S.ui.menuOpen; break;
    case 'logout': deconnecter(false); return;
    case 'forcelogout': deconnecter(true); return;
    case 'tologin': S.screen = 'login'; break;
    case 'reload': S.screen = 'loading'; render(); charger(); return;
    case 'refresh': S.ui.menuOpen = false; render(); charger().then(() => notifier('Produits et stocks rechargés', 'ok')); return;
    case 'install': S.ui.menuOpen = false; if (S.installPrompt) { S.installPrompt.prompt(); S.installPrompt = null; } break;
    case 'recheck': S.ui.busy = true; render(); api('ping').then(() => { S.ui.busy = false; if (S.user.role !== 'pending') { S.screen = 'loading'; render(); charger(); } else { notifier('Toujours en attente de validation', 'info'); } })
      .catch(err => { S.ui.busy = false; if (!erreurSession(err)) notifier(err.message, 'error'); }); return;
    case 'loc': S.sale.location = v; sauverVente(); break;
    case 'pickclient': S.sale.clientId = id; S.ui.clientSearch = ''; sauverVente(); break;
    case 'clearclient': S.sale.clientId = null; sauverVente(); break;
    case 'newclient': S.ui.modal = { type: 'newclient', name: S.ui.clientSearch }; render(); setTimeout(() => { const i = document.getElementById('f-newclient'); if (i) i.focus(); }, 0); return;
    case 'createclient': creerClient(S.ui.modal.name); return;
    case 'detteouvrir': ouvrirDette(); return;
    case 'detteclient': S.dette.clientId = id; S.dette.search = ''; break;
    case 'detteloc': S.dette.location = v; break;
    case 'dettesave': enregistrerDette(); return;
    case 'produits': S.view = 'produits'; window.scrollTo(0, 0); render(); chargerProduits(); return;
    case 'reloadprod': chargerProduits(); return;
    case 'prodnew': ouvrirProduit(null); return;
    case 'prodedit': ouvrirProduit(id); return;
    case 'prodcat': S.prod.cat = v; break;
    case 'prodinactifs': S.prod.inactifs = !S.prod.inactifs; break;
    case 'pfset': if (S.prod.form) S.prod.form[el.dataset.k] = !!v; break;
    case 'pfsave': enregistrerProduit(); return;
    case 'acces': S.view = 'acces'; window.scrollTo(0, 0); render(); chargerAcces(); return;
    case 'reloadacc': chargerAcces(); return;
    case 'acctab': S.acc.tab = v; break;
    case 'setrole': { const u = S.acc.users.find(x => x.email === id);
      majUtilisateur(id, { role: v }, (u.name || id) + ' : ' + LIBELLES_ROLES[v]); return; }
    case 'toggleblock': { const u = S.acc.users.find(x => x.email === id);
      majUtilisateur(id, { blocked: !u.blocked }, (u.name || id) + (u.blocked ? ' débloqué' : ' bloqué (déconnecté en moins d\'une minute)')); return; }
    case 'adduserask': S.ui.modal = { type: 'adduser', email: '', name: '', role: 'volunteer' }; render(); setTimeout(() => { const i = document.getElementById('f-uemail'); if (i) i.focus(); }, 0); return;
    case 'adduserrole': S.ui.modal.role = v; break;
    case 'addusergo': ajouterUtilisateur(S.ui.modal); return;
    case 'config': S.view = 'config'; S.conf.resultat = null; window.scrollTo(0, 0); render(); chargerConfig(); return;
    case 'reloadconf': chargerConfig(); return;
    case 'installer': installer(); return;
    case 'installplustard': ecrire('bar.installPlusTard', Date.now()); break;
    case 'rechargerserveur': S.erreurServeur = null; render(); charger(); return;
    case 'payenv': S.conf.env = v; break;
    case 'paysave': actionPaiement('setPaymentKey', { key: S.conf.key, env: S.conf.env }, 'Configuration Bancontact enregistrée'); return;
    case 'paytest': actionPaiement('testPaymentKey', {}, 'Clé valide'); return;
    case 'paytoggle': actionPaiement('setQrEnabled', { enabled: !(S.conf.pay && S.conf.pay.enabled) }, S.conf.pay && S.conf.pay.enabled ? 'QR dynamique désactivé' : 'QR dynamique activé'); return;
    case 'seasonask': { const i = S.conf.info, auj = aujourdhui(); S.ui.modal = { type: 'season', start: i && i.prochaine <= auj ? i.prochaine : auj }; break; }
    case 'seasongo': creerSaison(S.ui.modal.start); return;
    case 'logoutallask': S.ui.modal = { type: 'logoutall' }; break;
    case 'logoutallgo': S.ui.modal = null; api('logoutAll').then(() => deconnecter(true)).catch(err => { if (!erreurSession(err)) notifier(err.message, 'error'); }); return;
    case 'historique': S.view = 'historique'; S.hist.open = null; window.scrollTo(0, 0); render(); chargerHistorique(); return;
    case 'reloadhist': chargerHistorique(); return;
    case 'histloc': S.hist.loc = v; S.hist.shown = 40; break;
    case 'histper': S.hist.periode = v; S.hist.shown = 40; break;
    case 'histmore': S.hist.shown += 40; break;
    case 'histopen': S.hist.open = S.hist.open === id ? null : id; break;
    case 'histedit': commencerModif(id); break;
    case 'histcancel': S.ui.modal = { type: 'cancelsale', id: id, reason: '' }; render(); setTimeout(() => { const i = document.getElementById('f-reason'); if (i) i.focus(); }, 0); return;
    case 'confirmcancel': annulerVente(S.ui.modal.id, S.ui.modal.reason); return;
    case 'editquit': quitterModif('historique'); break;
    case 'home': if (S.edit) quitterModif('home'); S.view = 'home'; S.ui.menuOpen = false; S.ui.cartOpen = false; window.scrollTo(0, 0); break;
    case 'stock': ouvrirStock(); window.scrollTo(0, 0); break;
    case 'sttab': S.st.tab = v; break;
    case 'stcat': S.st.cat = v; S.st.search = ''; break;
    case 'stinactifs': S.st.inactifs = !S.st.inactifs; break;
    case 'stalertes': S.st.alertes = !S.st.alertes; break;
    case 'stmode': if (S.st.mode !== v && (v === 'inventaire' || S.st.mode === 'inventaire')) { S.st.items = {}; S.st.counts = {}; } S.st.mode = v; break;
    case 'stloc': if (S.st.mode === 'inventaire' && S.st.location !== v) S.st.counts = {}; S.st.location = v; break;
    case 'stswap': { const f = S.st.from; S.st.from = S.st.to; S.st.to = f; break; }
    case 'stplus': S.st.items[id] = (S.st.items[id] || 0) + 1; break;
    case 'stminus': S.st.items[id] = Math.max(0, (S.st.items[id] || 0) - 1); if (!S.st.items[id]) delete S.st.items[id]; break;
    case 'stclear': S.st.items = {}; S.st.counts = {}; break;
    case 'stsave': enregistrerStock(); return;
    case 'ardoises': S.view = 'ardoises'; S.ard.open = null; window.scrollTo(0, 0); render(); chargerArdoises(); return;
    case 'reloadard': chargerArdoises(); return;
    case 'ardloc': S.ard.loc = v; S.ard.open = null; break;
    case 'ardopen': ouvrirArdoise(id); break;
    case 'ardpay': S.ard.payment = v; break;
    case 'ardsettle': reglerArdoises(); return;
    case 'newsale': if (!Object.keys(S.sale.items).length) { S.sale = nouvelleVente(); sauverVente(); } S.view = 'sale'; window.scrollTo(0, 0); break;
    case 'tocatalog': S.sale.step = 'catalog'; sauverVente(); window.scrollTo(0, 0); break;
    case 'todetails': S.sale.step = 'details'; sauverVente(); break;
    case 'cat': S.ui.category = v; S.ui.search = ''; break;
    case 'add': S.sale.items[id] = (S.sale.items[id] || 0) + 1; sauverVente(); break;
    case 'minus': S.sale.items[id] = Math.max(0, (S.sale.items[id] || 0) - 1); if (!S.sale.items[id]) delete S.sale.items[id]; sauverVente(); break;
    case 'pay': S.sale.payment = v; sauverVente(); break;
    case 'validate': validerVente(); return;
    case 'opencart': S.ui.cartOpen = true; break;
    case 'closecart': S.ui.cartOpen = false; break;
    case 'askclear': S.ui.modal = { type: 'clear' }; break;
    case 'clearcart': S.sale.items = {}; S.sale.payment = null; S.ui.modal = null; S.ui.cartOpen = false; sauverVente(); break;
    case 'flush': envoyerFile(); return;
    case 'showfailed': S.ui.modal = { type: 'failed' }; break;
    case 'clearfailed': S.failed = []; ecrire(K.failed, []); S.ui.modal = null; break;
    case 'closemodal': S.ui.modal = null; break;
    case 'closemodal-bg': if (e.target === el && !(S.ui.modal && S.ui.modal.type === 'qr')) S.ui.modal = null; else return; break;
    case 'qrclose': fermerQr(true); break;
    case 'qrretry': { const q2 = S.qr; fermerQr(true); if (q2 && q2.kind === 'ardoise') { lancerQrArdoise(q2.sel, q2.seen); return; }
      const v2 = q2 && q2.vente; if (v2) { delete v2.bancontact_payment_id; lancerQr(v2); } return; }
    case 'qrmanual': { const q3 = S.qr; fermerQr(true); if (q3 && q3.kind === 'ardoise') reglerArdoises({ sel: q3.sel, sansQr: true }); else validerVente({ sansQr: true }); return; }
  }
  render();
});

document.addEventListener('input', e => {
  champEnSaisie = e.target.id || null;
  try { surSaisie(e); } finally { champEnSaisie = null; }
});

function surSaisie(e) {
  if (e.target.dataset.stq) {
    const propre = e.target.value.replace(/[^0-9]/g, '');
    if (propre !== e.target.value) e.target.value = propre; // chiffres uniquement
    const q = parseInt(propre, 10);
    if (S.st.mode === 'inventaire') {
      S.st.counts = S.st.counts || {};
      if (propre === '') delete S.st.counts[e.target.dataset.stq]; else S.st.counts[e.target.dataset.stq] = Math.min(q, 100000);
      render(); return;
    }
    if (q > 0) S.st.items[e.target.dataset.stq] = Math.min(q, 100000); else delete S.st.items[e.target.dataset.stq];
    render(); return;
  }
  const k = e.target.dataset.input;
  if (!k) return;
  if (k === 'paykey') { S.conf.key = e.target.value; return; }
  if (k && k.indexOf('pf-') === 0) { if (S.prod.form) S.prod.form[k.slice(3)] = e.target.value; return; }
  if (k === 'dt-search') { S.dette.search = e.target.value; render(); return; }
  if (k === 'dt-amount') { S.dette.amount = e.target.value; return; }
  if (k === 'dt-comm') { S.dette.comm = e.target.value; return; }
  if (k === 'prodsearch') { S.prod.search = e.target.value; render(); return; }
  if (k === 'modalUEmail') { S.ui.modal.email = e.target.value; return; }
  if (k === 'modalUName') { S.ui.modal.name = e.target.value; return; }
  if (k === 'accsearch') { S.acc.search = e.target.value; render(); return; }
  if (k === 'modalReason') { S.ui.modal.reason = e.target.value; return; }
  if (k === 'histsearch') { S.hist.search = e.target.value; S.hist.shown = 40; render(); return; }
  if (k === 'modalName') { S.ui.modal.name = e.target.value; return; } // pas de réaffichage pendant la frappe
  if (k === 'stsearch') { S.st.search = e.target.value; render(); return; }
  if (k === 'stcomment') { S.st.comment = e.target.value; return; }
  if (k === 'ardsearch') { S.ard.search = e.target.value; render(); return; }
  S.ui[k] = e.target.value;
  render();
}

document.addEventListener('change', e => {
  if (e.target.dataset.droit) { majDroit(e.target.dataset.droit, e.target.dataset.role, e.target.checked); return; }
  if (e.target.dataset.change === 'seasonstart') { if (S.ui.modal) S.ui.modal.start = e.target.value; render(); return; }
  if (e.target.dataset.change === 'stdate' && e.target.value) { S.st.date = e.target.value; return; }
  if (e.target.dataset.change === 'dtdate' && e.target.value && S.dette) {
    S.dette.date = e.target.value; S.dette.location = lieuParDefaut(e.target.value);
    document.querySelectorAll('[data-act=detteloc]').forEach(x => x.classList.toggle('on', x.dataset.v === S.dette.location)); return;
  }
  if (e.target.dataset.ardcheck) { S.ard.selected[e.target.dataset.ardcheck] = e.target.checked; render(); return; }
  if (e.target.dataset.change === 'date' && e.target.value) {
    S.sale.date = e.target.value; S.sale.location = lieuParDefaut(e.target.value); sauverVente();
    // Met à jour le lieu proposé sans redessiner le champ date
    document.querySelectorAll('[data-act=loc]').forEach(b => b.classList.toggle('on', b.dataset.v === S.sale.location));
  }
});

document.addEventListener('focusout', e => {
  if (e.target.type === 'date' && affichageEnAttente) setTimeout(render, 0);
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'f-newclient') creerClient(S.ui.modal.name);
  if (e.key === 'Escape' && S.ui.modal && S.ui.modal.type !== 'qr') { S.ui.modal = null; render(); }
});

window.addEventListener('online', () => { S.netFail = false; render(); envoyerFile(); charger(true); });
window.addEventListener('offline', () => render());
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installPrompt = e; render(); });
window.addEventListener('appinstalled', () => { S.installPrompt = null; S.installee = true; notifier('Application installée : retrouvez l\'icône « Bar » sur l\'écran d\'accueil', 'ok'); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.session && S.screen === 'main') { envoyerFile(); charger(true); }
});
setInterval(() => { if (S.queue.length && navigator.onLine) envoyerFile(); }, 20000);
setInterval(() => { if (S.session && S.screen === 'main' && document.visibilityState === 'visible') charger(true); }, 5 * 60000);

/* ---------------- Démarrage ---------------- */

/* ---------------- Bouton « retour » du téléphone ----------------
 * Le bouton retour (ou le geste retour d'Android) recule d'un niveau dans l'application
 * au lieu de la fermer : fenêtre → panier → étape de la vente → menu principal.
 * Sur le menu principal, il faut appuyer deux fois pour quitter.
 */
let surLaBase = false, minuterieSortie = null;
function gardeRetour() { surLaBase = false; clearTimeout(minuterieSortie); try { history.pushState({ bar: 'garde' }, ''); } catch (e) { /* navigateur ancien */ } }

function reculerDUnNiveau() {
  if (S.screen !== 'main') return false;
  const m = S.ui.modal;
  if (m) {
    if (m.type === 'qr') fermerQr(true); else S.ui.modal = null;
    return true;
  }
  if (S.ui.menuOpen) { S.ui.menuOpen = false; return true; }
  if (S.ui.cartOpen) { S.ui.cartOpen = false; return true; }
  if (S.view === 'sale') {
    if (S.edit) { quitterModif('historique'); return true; }
    if (S.sale.step === 'catalog') { S.sale.step = 'details'; sauverVente(); window.scrollTo(0, 0); return true; }
  }
  if (S.view === 'historique' && S.hist.open) { S.hist.open = null; return true; }
  if (S.view === 'ardoises' && S.ard.open) { S.ard.open = null; return true; }
  if (S.view === 'stock' && S.st.tab === 'saisie') { S.st.tab = 'etat'; window.scrollTo(0, 0); return true; }
  if (S.view !== 'home') { S.view = 'home'; window.scrollTo(0, 0); return true; }
  return false; // déjà sur le menu principal
}

window.addEventListener('popstate', () => {
  if (reculerDUnNiveau()) { render(); gardeRetour(); return; }
  if (S.screen !== 'main') return; // écran de connexion : comportement normal du téléphone
  // Menu principal : on reste sur la dernière étape de l'historique ; un 2e appui (dans les 2,5 s) ferme l'application.
  surLaBase = true;
  notifier('Appuyez encore sur « retour » pour quitter', 'info');
  clearTimeout(minuterieSortie);
  minuterieSortie = setTimeout(() => { if (surLaBase) gardeRetour(); }, 2500);
});
// Toute action dans l'application remet la protection en place
document.addEventListener('click', () => { if (surLaBase) gardeRetour(); }, true);

(function demarrer() {
  try { history.replaceState({ bar: 'base' }, ''); } catch (e) { /* rien */ }
  gardeRetour();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!CFG.API_URL || CFG.API_URL.indexOf('COLLER_ICI') === 0) { S.screen = 'config'; render(); return; }
  if (!S.session) { S.screen = 'login'; render(); return; }
  if (S.data) {
    // Affiche tout de suite le dernier chargement, puis met à jour en arrière-plan
    S.screen = 'main';
    if (!S.ui.category) S.ui.category = S.data.categories[0] || null;
    render();
  }
  charger().then(envoyerFile);
})();
