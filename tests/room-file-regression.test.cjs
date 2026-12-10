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
const roomFileFolder = Object.create(null);
const categorySource = extract(
  html,
  'function extensionOf(name) {',
  '\n  window.nbV41SetRoomFileFolder ='
);
const categoryOf = new Function(`${categorySource}\nreturn categoryOf;`)();
const renderRoomFiles = new Function(
  'roomFileFolder',
  'fileCategories',
  'categoryOf',
  'inlineJsArg',
  'escHtml',
  'window',
  `${rendererSource}\nreturn renderRoomFiles;`
)(
  roomFileFolder,
  categories,
  categoryOf,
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

assert.equal(categoryOf({ fileName: 'report.csv', fileType: 'text/csv' }), 'spreadsheet', 'CSV files are categorized as spreadsheets');
assert.equal(categoryOf({ fileName: 'renamed.bin', fileType: 'image/png' }), 'image', 'known MIME type takes precedence over extension');

const personalFiles = renderRoomFiles({
  id: 'my-room',
  isShared: false,
  files: [{ id: 'local-file-1', bucket: 'user-study-files', filePath: 'user/rooms/my-room/a.pdf', fileName: 'a.pdf', fileType: 'application/pdf', me: true }]
});
assert.match(personalFiles, /My Room Files/, 'local My Rooms use the shared folder file manager');
assert.match(personalFiles, /a\.pdf/, 'personal room files appear in its Files section');
assert.match(personalFiles, /nbOpenPersonalRoomFile/, 'personal files use the owner-authorized private preview flow');
assert.match(personalFiles, /nbDeletePersonalRoomFile/, 'personal files have a dedicated delete path');
assert.match(renderRoomFiles({ id: 'private-cloud-room', isShared: true, roomType: 'private', messages: [] }), /Save a file to My Room/, 'owner-only cloud private rooms keep My Room upload language');

const openedFolder = renderRoomFiles({ id: 'all-room', messages: [{ kind: 'shared-file', filePath: 'room/u/a.pdf', fileName: 'a.pdf' }] });
assert.match(openedFolder, /nbv41-folder-grid/, 'main Files view displays all category folders');
roomFileFolder['folder-room'] = 'pdf';
const folderRenderer = renderRoomFiles({ id: 'folder-room', messages: [{ kind: 'shared-file', filePath: 'room/u/a.pdf', fileName: 'a.pdf' }] });
assert.doesNotMatch(folderRenderer, /nbv41-folder-grid/, 'opening a category displays its contents without the main folder grid');
assert.match(folderRenderer, /All Folders/, 'category view provides a return to the folder list');
assert.match(html, /if \(room && !room\.isShared && window\.UI && UI\.roomTab === 'files'\) return renderRoomFiles\(room\);/, 'local rooms are routed through the folder Files view');

const personalUploadSource = extract(
  html,
  'async function nb42UploadPersonalRoomFile(room, user, file, input, statusId) {',
  '\n\n  window.nbOpenPersonalRoomFile ='
);
const personalUploadCalls = [];
const personalUploadContext = {
  nb42SafeName: name => name.replace(/[^a-z0-9.]/gi, '_'),
  uid: () => 'stable-file-id',
  nb42SetStatus() {},
  nb42Size: size => `${size} bytes`,
  async nb42Upload(bucket, key) {
    personalUploadCalls.push(['upload', bucket, key]);
    return { path: key };
  },
  nb42Mime: file => file.type,
  nbProfileName: () => 'You',
  window: { async saveWorkspaceNow() { return { ok: true }; } },
  render() {},
  toast() {},
  async nb42Remove(bucket, key) { personalUploadCalls.push(['remove', bucket, key]); },
  cacheWorkspaceSnapshot() {}
};
const uploadPersonalFile = new Function(
  ...Object.keys(personalUploadContext),
  `${personalUploadSource}\nreturn nb42UploadPersonalRoomFile;`
)(...Object.values(personalUploadContext));

async function testPersonalRoomUpload() {
  const personalRoom = { id: 'my-room', ownerId: 'account-1' };
  await uploadPersonalFile(personalRoom, { id: 'account-1' }, { name: 'paper.pdf', size: 12, type: 'application/pdf' }, null, 'status');
  assert.deepEqual(personalUploadCalls[0], ['upload', 'user-study-files', 'account-1/rooms/my-room/stable-file-id_paper.pdf']);
  assert.equal(personalRoom.files[0].fileName, 'paper.pdf', 'original filename is retained in personal room metadata');
  assert.equal(personalRoom.files[0].filePath, personalUploadCalls[0][2], 'metadata records the actual Storage path');

  const rejectedRoom = { id: 'other-room', ownerId: 'another-account' };
  await assert.rejects(() => uploadPersonalFile(rejectedRoom, { id: 'account-1' }, { name: 'paper.pdf', size: 12, type: 'application/pdf' }, null, 'status'), /only upload files to your own personal room/i);

  const failedRoom = { id: 'my-room', ownerId: 'account-1' };
  const cleanupCalls = [];
  const failedUpload = new Function(
    'nb42SafeName', 'uid', 'nb42SetStatus', 'nb42Size', 'nb42Upload', 'nb42Mime',
    'nbProfileName', 'window', 'render', 'toast', 'nb42Remove', 'cacheWorkspaceSnapshot',
    `${personalUploadSource}\nreturn nb42UploadPersonalRoomFile;`
  )(
    personalUploadContext.nb42SafeName,
    personalUploadContext.uid,
    personalUploadContext.nb42SetStatus,
    personalUploadContext.nb42Size,
    personalUploadContext.nb42Upload,
    personalUploadContext.nb42Mime,
    personalUploadContext.nbProfileName,
    { async saveWorkspaceNow() { return { ok: false, error: new Error('workspace save failed') }; } },
    personalUploadContext.render,
    personalUploadContext.toast,
    async (bucket, key) => cleanupCalls.push([bucket, key]),
    personalUploadContext.cacheWorkspaceSnapshot
  );
  await assert.rejects(() => failedUpload(failedRoom, { id: 'account-1' }, { name: 'lost.pdf', size: 12, type: 'application/pdf' }, null, 'status'), /workspace save failed/);
  assert.equal(failedRoom.files.length, 0, 'metadata is rolled back when workspace persistence fails');
  assert.deepEqual(cleanupCalls[0], ['user-study-files', 'account-1/rooms/my-room/stable-file-id_lost.pdf'], 'orphaned Storage uploads are removed after metadata failure');
}

const offlineUpload = extract(
  offlineSource,
  "var upload=window.nbUploadRoomFile,wrappedUpload=async function(roomId)",
  "wrappedUpload.__nbOfflineWrapped=true;"
);
assert.ok(
  offlineUpload.indexOf('validate(file)') < offlineUpload.indexOf('enqueueFile(roomId,file,'),
  'offline upload validates the selected file before queueing it'
);
assert.match(html, /window\.nb42ValidateRoomFile = nb42Validate;/, 'the shared validator is available to offline upload handling');
assert.match(offlineSource, /roomIsShared:isShared/, 'offline queue records distinguish local and shared room files');
assert.match(offlineSource, /user-study-files'\)\.upload\(personalPath/, 'queued personal room uploads sync into the owner-private bucket');
assert.match(html, /function nbProfileName\(\) \{[\s\S]*?user\.displayName[\s\S]*?window\.nbProfileName = nbProfileName;/, 'room file/profile labels have a safe initialized fallback');
assert.match(html, /select\('id,room_id,user_id,body,created_at'\)[\s\S]*?eq\('id', String\(dbId\)\)[\s\S]*?Only the original note creator/, 'saved-note attachment updates verify ownership from the database row');
assert.match(html, /window\.nbChooseRoomFile = function \(roomId\)/, 'the upload action opens the picker and retries failed selected files');
assert.match(html, /roomInput\.addEventListener\('change'[\s\S]*?window\.nbUploadRoomFile\(roomId\)/, 'selecting an accepted file begins upload');
const chooseFileSource = extract(
  html,
  'window.nbChooseRoomFile = function (roomId) {',
  '\n  async function nb42User()'
);
const chooseFile = new Function(
  'window',
  'document',
  'toast',
  `${chooseFileSource}\nreturn window.nbChooseRoomFile;`
);

function testFilePickerAndRetry() {
  let pickerOpens = 0;
  let retryRoom = null;
  const input = { dataset: {}, click() { pickerOpens++; } };
  const win = { nbUploadRoomFile(roomId) { retryRoom = roomId; } };
  chooseFile(win, { getElementById: () => input }, () => {})('room-1');
  assert.equal(pickerOpens, 1, 'the upload action opens the device file picker');
  input.dataset.nb42FailedUpload = '1';
  chooseFile(win, { getElementById: () => input }, () => {})('room-2');
  assert.equal(retryRoom, 'room-2', 'the failed upload action retries the retained selection');
}

const setStatusSource = extract(
  html,
  'function nb42SetStatus(input, id, message, isError) {',
  '\n  window.nbChooseRoomFile ='
);
const setStatus = new Function(
  'nb42Status',
  'document',
  `${setStatusSource}\nreturn nb42SetStatus;`
);

function testIndeterminateProgress() {
  const progressElements = [];
  const node = { style: {}, textContent: '', children: [], appendChild(child) { this.children.push(child); } };
  const setProgress = setStatus(
    () => node,
    { createElement(name) {
      const progress = { tagName: name, attributes: {}, style: {}, setAttribute(key, value) { this.attributes[key] = value; } };
      progressElements.push(progress);
      return progress;
    } }
  );
  setProgress({ parentNode: {} }, 'nb42RoomFileStatus', 'Uploading lecture.pdf…', false);
  assert.equal(node.textContent, 'Uploading lecture.pdf…', 'the current filename and upload state are displayed');
  assert.equal(progressElements.length, 1, 'upload feedback includes a progress indicator');
  assert.equal(progressElements[0].attributes['aria-label'], 'File upload in progress', 'the progress indicator is accessible');
  assert.equal(Object.hasOwn(progressElements[0], 'value'), false, 'no fabricated percentage is displayed');
}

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

testFilePickerAndRetry();
testIndeterminateProgress();
testPersonalRoomUpload().then(testOfflineStatusBanner).then(() => {
  console.log('PASS room file validation, local/public/private Files listing, note attachment inclusion, folder navigation, deduplication, offline validation, personal Storage upload, and banner visibility');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
