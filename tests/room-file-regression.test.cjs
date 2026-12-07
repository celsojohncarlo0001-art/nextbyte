'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const offlineSource = fs.readFileSync(path.join(root, 'room-offline.js'), 'utf8');

function extract(source, start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.notEqual(first, -1, `Missing source boundary: ${start}`);
  assert.notEqual(last, -1, `Missing source boundary: ${end}`);
  return source.slice(first, last);
}

const validatorSource = extract(
  html,
  'function nb42Validate(file, maxBytes) {',
  '\n  function nb42Mime(file) {'
);
const validate = vm.runInNewContext(
  `(function () {
    var NB42_MAX_FILE = 20 * 1024 * 1024;
    var NB42_EXT = ['pdf','doc','docx','ppt','pptx','xls','xlsx','txt','md','csv','png','jpg','jpeg','webp'];
    function nb42Ext(name) {
      var bits = String(name || '').toLowerCase().split('.');
      return bits.length > 1 ? bits.pop() : '';
    }
    function nb42Size(size) { return String(size) + ' B'; }
    var window = {};
    ${validatorSource}
    return window.nb42ValidateRoomFile;
  })()`,
  { filename: 'index.html(room-file-validator)' }
);

for (const name of ['lecture.pdf', 'notes.docx', 'diagram.png']) {
  assert.equal(validate({ name, size: 1024 }).ok, true, `${name} remains supported`);
}
assert.equal(validate({ name: 'script.exe', size: 1024 }).ok, false, 'unsupported extensions are rejected');
assert.equal(validate({ name: 'oversized.pdf', size: 20 * 1024 * 1024 + 1 }).ok, false, 'oversized files are rejected');
assert.equal(validate({ name: 'empty.pdf', size: 0 }).ok, false, 'empty files are rejected');

const rendererSource = extract(
  html,
  'function renderRoomFiles(room) {',
  '\n\n  /* Append-only whiteboard event renderer.'
);
const categories = [
  { key: 'all', label: 'All Files', hint: 'Every file', icon: '▦' },
  { key: 'links', label: 'Links', hint: 'Links', icon: '↗' },
  { key: 'pdf', label: 'PDF Documents', hint: 'PDF', icon: 'PDF' },
  { key: 'image', label: 'Images', hint: 'Images', icon: 'IMG' },
  { key: 'word', label: 'Word Documents', hint: 'Word', icon: 'DOC' },
  { key: 'presentation', label: 'Presentations', hint: 'Presentations', icon: 'PPT' },
  { key: 'spreadsheet', label: 'Spreadsheets', hint: 'Spreadsheets', icon: 'XLS' },
  { key: 'text', label: 'Text Files', hint: 'Text', icon: 'TXT' },
  { key: 'other', label: 'Other Files', hint: 'Other', icon: '…' }
];
const renderRoomFiles = new Function(
  'roomFileFolder',
  'fileCategories',
  'categoryOf',
  'inlineJsArg',
  'escHtml',
  'window',
  `${rendererSource}\nreturn renderRoomFiles;`
)(
  Object.create(null),
  categories,
  file => {
    if (file.kind === 'link') return 'links';
    const extension = String(file.fileName || '').split('.').pop().toLowerCase();
    if (extension === 'pdf') return 'pdf';
    if (['png', 'jpg', 'jpeg', 'webp'].includes(extension)) return 'image';
    if (['doc', 'docx'].includes(extension)) return 'word';
    if (['ppt', 'pptx'].includes(extension)) return 'presentation';
    if (['xls', 'xlsx'].includes(extension)) return 'spreadsheet';
    if (['txt', 'md', 'csv'].includes(extension)) return 'text';
    return 'other';
  },
  value => JSON.stringify(String(value)),
  value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]),
  { nbFileSize: size => `${size} B` }
);

const messages = [
  { kind: 'shared-file', filePath: 'room/u/files/report.pdf', fileName: 'report.pdf', fileSize: 1024, from: 'You', me: true, dbId: 'file-1', createdAt: '2025-01-02T03:04:00Z' },
  { kind: 'shared-file', filePath: 'room/u/files/report.pdf', fileName: 'report.pdf', fileSize: 1024, from: 'You', me: true, dbId: 'duplicate-file-row' },
  { kind: 'shared-note', filePath: 'room/u/notes/attachment.docx', fileName: 'attachment.docx', fileSize: 2048, from: 'Member', me: false, dbId: 'note-1' }
];

for (const roomType of ['public', 'private']) {
  const output = renderRoomFiles({ id: roomType, messages });
  assert.equal((output.match(/nbv41-room-file-card/g) || []).length, 2, `${roomType} room deduplicates paths and includes note attachments`);
  assert.match(output, /attachment\.docx/, `${roomType} room lists note attachments in Files`);
  assert.match(output, /Note attachment/, `${roomType} room identifies a note attachment`);
  assert.match(output, /2025/, `${roomType} room shows the upload date`);
  assert.doesNotMatch(output, /nbRemoveRoomNoteAttachment/, `${roomType} room does not offer removal for another member's attachment`);
}

const ownedNoteOutput = renderRoomFiles({
  id: 'owned-private-room',
  messages: [{ kind: 'shared-note', filePath: 'room/u/notes/own.pdf', fileName: 'own.pdf', me: true, dbId: 'owned-note' }]
});
assert.match(ownedNoteOutput, /nbRemoveRoomNoteAttachment/, 'the note creator gets the existing attachment-only removal action');

const offlineUpload = extract(
  offlineSource,
  "var upload=window.nbUploadRoomFile,wrappedUpload=async function(roomId)",
  "wrappedUpload.__nbOfflineWrapped=true;"
);
assert.ok(
  offlineUpload.indexOf('validate(file)') < offlineUpload.indexOf('enqueueFile(roomId,file)'),
  'offline upload validates the selected file before queueing it'
);
assert.match(html, /window\.nb42ValidateRoomFile = nb42Validate;/, 'the shared validator is available to offline upload handling');

const updateBannerSource = extract(
  offlineSource,
  'async function updateBanner(){',
  '\n  function ensureBanner(){'
);
const makeUpdateBanner = new Function(
  'uid',
  'all',
  'navigator',
  'document',
  `var lastLabel = '';
   ${updateBannerSource}
   return updateBanner;`
);

const ensureBannerSource = extract(
  offlineSource,
  'function ensureBanner(){',
  '\n  function renderStatus()'
);
const makeEnsureBanner = new Function(
  'routeNow',
  'document',
  'updateBanner',
  'console',
  `${ensureBannerSource}
   return ensureBanner;`
);

async function testOfflineStatusBanner() {
  const element = { hidden: false, childElementCount: 0, innerHTML: '', style: { display: 'flex' } };
  let items = [];
  let online = true;
  let route = { view: 'room' };
  const document = {
    getElementById: id => id === 'nb-room-offline-status' ? element : null,
    createElement: () => ({ style: {}, setAttribute() {} }),
    body: { appendChild() {} }
  };
  const ensureBanner = makeEnsureBanner(
    () => route,
    document,
    async () => {},
    { warn() {} }
  );
  const updateBanner = makeUpdateBanner(
    () => 'account-1',
    async () => items,
    { get onLine() { return online; } },
    document
  );

  await updateBanner();
  assert.equal(element.hidden, true, 'online status with no pending changes is hidden');
  assert.equal(element.style.display, 'none', 'inline flex styling does not override hidden status');

  items = [{ accountId: 'account-1', status: 'pending' }];
  await updateBanner();
  assert.equal(element.hidden, false, 'online status remains visible when changes are pending');
  assert.equal(element.style.display, 'flex', 'pending status is displayed');
  assert.match(element.innerHTML, /Online · 1 pending/, 'pending status remains actionable');

  items = [{ accountId: 'account-1', status: 'failed' }];
  await updateBanner();
  assert.match(element.innerHTML, /Online · 1 pending · 1 need retry/, 'failed operations show a retry warning');
  assert.match(element.innerHTML, /Sync now/, 'pending changes retain the Sync now button');

  items = [];
  online = false;
  await updateBanner();
  assert.equal(element.hidden, false, 'offline status remains visible even without queued changes');
  assert.equal(element.style.display, 'flex', 'offline indicator is displayed');
  assert.match(element.innerHTML, /Offline/, 'offline state is still communicated');

  route = { view: 'rooms' };
  ensureBanner();
  assert.equal(element.hidden, true, 'leaving Study Rooms hides the banner');
  assert.equal(element.style.display, 'none', 'leaving Study Rooms removes inline flex display');
}

testOfflineStatusBanner().then(() => {
  console.log('PASS room file validation, public/private Files listing, note attachment inclusion, deduplication, offline validation, and status banner visibility');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
