// v144 dans un vrai Grist (Docker local), par de vrais clics : un document ouvert d'abord en v143 (sur un document neuf,
// la création des tables s'y arrêtait : PM_Config au mauvais format), puis passé en v144.
// - les 20 tables PM_ existent, avec les colonnes ajoutées au fil des versions ; « Nouvelle tâche » marche ;
// - rôle et e-mail lus dans PM_UserInfo (formules user.Email / user.Access) : propriétaire, éditeur (et non
//   propriétaire), lecteur (jamais sous l'e-mail d'un autre) ;
// - aucune erreur JavaScript.
//   GRIST=http://127.0.0.1:8586 GRIST_CLE=… node tests/grist-neuf.js <dossier de la v143>
// (dossier de la v143 : git archive bf03e53 index.html widget.js | tar -x -C <dossier>)
const path = require('path');
const { pause, ok, api, sql, servir, nouveauDoc, connecter: connexion, fin } = require('./outils');
const V143 = path.resolve(process.argv[2] || '');
const SUFFIXE = Date.now().toString(36);
const PROPRIO = 'test@exemple.fr', EDITEUR = 'editeur.' + SUFFIXE + '@exemple.fr', LECTEUR = 'lecteur.' + SUFFIXE + '@exemple.fr';
const TACHE = "Préparer l'inventaire d'été";

(async () => {
  const v143 = await servir(V143), v144 = await servir(path.join(__dirname, '..')), ouverts = [];
  const connecter = async (email, nom) => { const n = await connexion(v144.origine, email, nom); ouverts.push(n); return n; };
  const PRET = `typeof isOwner !== 'undefined' && !!document.getElementById('main-content') && !!document.querySelector('.btn-new-task')`;
  const ouvrir = async (n, page) => { await n.aller(page); const r = await n.attendre(PRET, 40000); await pause(3000); return !!r; };
  const ROLE = `JSON.stringify({ isOwner, isEditor, email: currentUserEmail })`;
  try {
    const { doc, page } = await nouveauDoc('Projets v143 → v144', v143.origine + '/index.html', { [EDITEUR]: 'editors', [LECTEUR]: 'viewers' });
    console.log('— v143 sur un document neuf');
    const p = await connecter(PROPRIO, 'Propriétaire');
    await p.aller(page); await pause(12000);
    const t143 = (await api('/docs/' + doc + '/tables')).tables.map(t => t.id).filter(t => /^PM_/.test(t));
    ok(!t143.includes('PM_Settings'), 'v143 : la création des tables s\'arrête (PM_Settings manque, ' + t143.length + ' tables)', t143);

    const sections = (await api('/docs/' + doc + '/tables/_grist_Views_section/records')).records.filter(r => String(r.fields.options || '').includes(v143.origine));
    for (const r of sections) await api('/docs/' + doc + '/apply', [['UpdateRecord', '_grist_Views_section', r.id, { options: r.fields.options.split(v143.origine).join(v144.origine) }]]);

    console.log('— v144 : propriétaire');
    ok(await ouvrir(p, page), 'le widget s\'ouvre');
    ok(await p.js(ROLE) === JSON.stringify({ isOwner: true, isEditor: false, email: PROPRIO }), 'propriétaire reconnu, avec son e-mail', await p.js(ROLE));
    const tables = (await api('/docs/' + doc + '/tables')).tables.map(t => t.id).filter(t => /^PM_/.test(t));
    ok(['Tasks', 'Users', 'Groups', 'Templates', 'Subtasks', 'Dependencies', 'Comments', 'TimeEntries', 'CustomFields', 'CustomFieldValues', 'Categories', 'Tags',
      'Projects', 'Config', 'Settings', 'Notifications', 'ActivityLog', 'Attachments', 'UserViews', 'UserInfo'].every(t => tables.includes('PM_' + t)), 'les 20 tables PM_ existent', tables);
    const cols = (await api('/docs/' + doc + '/tables/PM_Tasks/columns')).columns.map(c => c.id);
    ok(['Accountable', 'Consulted', 'Informed', 'Extension_Date', 'Auto_Extend'].every(c => cols.includes(c)), 'PM_Tasks a les colonnes ajoutées au fil des versions', cols);
    const ui = (await api('/docs/' + doc + '/tables/PM_UserInfo/columns')).columns.map(c => c.id);
    ok(ui.includes('UserAccess'), 'PM_UserInfo a la colonne du rôle', ui);
    const restes = await sql(doc, 'select count(*) as n from PM_UserInfo');
    ok(restes[0].n <= 1, 'la ligne d\'identification de la v144 est retirée (reste au plus celle laissée par la v143)', restes);

    ok(await p.cliquer(`document.querySelector('.btn-new-task')`) === 'ok', 'clic sur « Nouvelle tâche »');
    const c2 = await p.cliquer(`document.getElementById('task-title')`);
    ok(c2 === 'ok', 'la fiche de la tâche s\'ouvre (clic dans le titre)', c2);
    await p.taper(TACHE);
    const c3 = await p.cliquer(`Array.from(document.querySelectorAll('.modal button.btn-primary')).find(b => /^updateTask\\(/.test(b.getAttribute('onclick') || ''))`);
    ok(c3 === 'ok', 'clic sur « Enregistrer »', c3);
    let taches = [];
    for (let k = 0; k < 40 && !(taches.length && taches[0].Title); k++) { await pause(250); taches = await sql(doc, 'select Title from PM_Tasks'); }
    ok(taches.length === 1 && taches[0].Title === TACHE, 'la tâche est enregistrée', taches);
    ok(await p.cliquer(`document.querySelector('[data-tab="kanban"]')`) === 'ok', 'clic sur l\'onglet Kanban');
    ok(await p.attendre(`document.getElementById('main-content').innerText.includes(${JSON.stringify(TACHE)})`, 10000), 'elle s\'affiche dans le Kanban');

    console.log('— v144 : éditeur et lecteur');
    const e = await connecter(EDITEUR, 'Éditeur');
    ok(await ouvrir(e, page), 'le widget s\'ouvre pour l\'éditeur');
    ok(await e.js(ROLE) === JSON.stringify({ isOwner: false, isEditor: true, email: EDITEUR }), 'éditeur reconnu comme éditeur, pas propriétaire', await e.js(ROLE));
    const l = await connecter(LECTEUR, 'Lecteur');
    ok(await ouvrir(l, page), 'le widget s\'ouvre pour le lecteur');
    ok(await l.js(ROLE) === JSON.stringify({ isOwner: false, isEditor: false, email: '' }), 'lecteur : ni propriétaire ni éditeur, jamais sous l\'e-mail d\'un autre', await l.js(ROLE));
    await l.cliquer(`document.querySelector('[data-tab="kanban"]')`);
    ok(await l.attendre(`document.getElementById('main-content').innerText.includes(${JSON.stringify(TACHE)})`, 10000), 'il voit la tâche');
    for (const [n, nom] of [[p, 'propriétaire'], [e, 'éditeur'], [l, 'lecteur']]) ok(!n.erreurs.length, nom + ' : aucune erreur JavaScript', n.erreurs.slice(0, 3));
  } catch (err) { ok(false, 'le test s\'est arrêté : ' + err.message); }
  finally {
    for (const n of ouverts) await n.fermer();
    v143.fermer(); v144.fermer();
    fin();
  }
})();
