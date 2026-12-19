import { saveGroup, rememberName, learnContacts, toVcf, namedCount } from '../lib/contacts.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
test('carnet : nom de profil initial enregistré avec le numéro', () => {
const db = { data: {}, save() {} };
// 1) WhatsApp envoie les noms de profil avant que le contact soit dans le carnet (dont un LID)
learnContacts(db, [{ id: '22501010101@s.whatsapp.net', notify: 'Koffi 🕷️' }, { id: '777@lid', notify: 'Awa' }, { id: '888@lid', phoneNumber: '22503030303@s.whatsapp.net', notify: 'Moussa' }]);
// 2) synchro du groupe : les noms sont appliqués
saveGroup(db, { subject: 'G', participants: [{ id: '22501010101@s.whatsapp.net' }, { id: '777@lid', phoneNumber: '22502020202@s.whatsapp.net' }, { id: '888@lid', phoneNumber: '22503030303@s.whatsapp.net' }, { id: '22504040404@s.whatsapp.net' }] }, '1');
assert.equal(db.data.contacts['22501010101'].name, 'Koffi 🕷️');
assert.equal(db.data.contacts['22502020202'].name, 'Awa');
assert.equal(db.data.contacts['22503030303'].name, 'Moussa');
assert.equal(db.data.contacts['22504040404'].name, '');
// 3) message : remplit le nom manquant ; un changement de nom ne remplace pas le nom initial
rememberName(db, '22504040404', 'Fatou');
rememberName(db, '22501010101', 'Koffi le nouveau');
assert.equal(db.data.contacts['22504040404'].name, 'Fatou');
assert.equal(db.data.contacts['22501010101'].name, 'Koffi 🕷️');
assert.equal(db.data.contacts['22501010101'].lastName, 'Koffi le nouveau');
assert.equal(rememberName(db, '22505050505', '+225 05'), false);
assert.equal(namedCount(db), 4);
  assert.match(toVcf(Object.entries(db.data.contacts)), /FN:Awa/);
});
