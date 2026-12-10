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
    var NB42_EXT = ['pdf','doc','docx','ppt','pptx','xls','xlsx','txt','md','csv','png','jpg','jpeg','webp','mp4','webm','mov','m4v'];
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

const mimeSource = extract(html, 'function nb42Mime(file) {', '\n  function nb42Status(input, id) {');
const mime = new Function('window', 'nb42Ext', `${mimeSource}\nreturn nb42Mime;`)(
  {},
  name => String(name || '').toLowerCase().split('.').pop()
);
assert.equal(mime({ name: 'lecture.mp4', type: 'application/octet-stream' }), 'video/mp4', 'generic browser MIME falls back to the video extension');
assert.equal(mime({ name: 'clip.mov', type: '' }), 'video/quicktime', 'missing browser MIME falls back to the MOV MIME');
assert.equal(mime({ name: 'lecture.webm', type: 'video/webm' }), 'video/webm', 'specific browser MIME is preserved');

for (const name of ['lecture.pdf', 'notes.docx', 'diagram.png', 'lecture.mp4']) {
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
const categoriesSource = extract(html, 'var fileCategories = [', '\n  ];') + '\n  ];';
const categories = new Function(`${categoriesSource}\nreturn fileCategories;`)();
for (const key of ['all', 'links', 'pdf', 'image', 'video', 'documents', 'word', 'presentation', 'spreadsheet', 'text', 'other']) {
  assert.ok(categories.some(category => category.key === key), `the ${key} folder remains available`);
}
const roomFileFolder = Object.create(null);
const categorySource = extract(
  html,
  'function extensionOf(name) {',
  '\n  window.nbV41SetRoomFileFolder ='
);
const { categoryOf, matchesFileCategory } = new Function(`${categorySource}\nreturn { categoryOf, matchesFileCategory };`)();
const folderSetterSource = extract(
  html,
  'window.nbV41SetRoomFileFolder = function (roomId, key) {',
  '\n  function renderRoomFiles(room) {'
);
const renderRoomFiles = new Function(
  'roomFileFolder',
  'fileCategories',
  'categoryOf',
  'matchesFileCategory',
  'inlineJsArg',
  'escHtml',
  'window',
  `${rendererSource}\nreturn renderRoomFiles;`
)(
  roomFileFolder,
  categories,
  categoryOf,
  matchesFileCategory,
  value => JSON.stringify(String(value)),
  value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]),
  { nbFileSize: size => `${size} B` }
);
const setRoomFileFolder = new Function(
  'roomFileFolder',
  'fileCategories',
  'window',
  `${folderSetterSource}\nreturn window.nbV41SetRoomFileFolder;`
)(roomFileFolder, categories, { render() {} });

const messages = [
  { kind: 'shared-file', filePath: 'room/u/files/report.pdf', fileName: 'report.pdf', fileType: 'application/pdf', fileSize: 1024, from: 'You', me: true, dbId: 'file-1', createdAt: '2025-01-02T03:04:00Z' },
  { kind: 'shared-file', filePath: 'room/u/files/report.pdf', fileName: 'report.pdf', fileSize: 1024, from: 'You', me: true, dbId: 'duplicate-file-row' },
  { kind: 'shared-file', folder: 'all', filePath: 'room/u/files/photo.png', fileName: 'photo.png', fileType: 'image/png', fileSize: 1024, from: 'You', me: true, dbId: 'file-2' },
  { kind: 'shared-file', folder: 'all', filePath: 'room/u/files/lecture.mp4', fileName: 'lecture.mp4', fileType: 'video/mp4', fileSize: 1024, from: 'You', me: true, dbId: 'file-video' },
  { kind: 'shared-file', folder: 'all', filePath: 'room/u/files/worksheet.docx', fileName: 'worksheet.docx', fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', fileSize: 1024, from: 'You', me: true, dbId: 'file-3' },
  { kind: 'shared-note', filePath: 'room/u/notes/attachment.docx', fileName: 'attachment.docx', fileSize: 2048, from: 'Member', me: false, dbId: 'note-1' },
  { kind: 'link', url: 'https://example.test/resource', title: 'Resource link', dbId: 'link-1' }
];

for (const roomType of ['public', 'private']) {
  roomFileFolder[roomType] = 'folders';
  const scopedMessages = messages.map(message => message.filePath ? { ...message, filePath: message.filePath.replace(/^room\//, roomType + '/') } : message);
  const folderOutput = renderRoomFiles({ id: roomType, isShared: true, roomType, messages: scopedMessages });
  assert.match(folderOutput, /nbv41-folder-count">5<\/span>/, `${roomType} All Files folder badge has the correct count`);
  assert.doesNotMatch(folderOutput, /nbv41-room-file-card/, `${roomType} folder grid does not show file cards before a folder is opened`);
  setRoomFileFolder(roomType, 'all');
  const output = renderRoomFiles({ id: roomType, isShared: true, roomType, messages: scopedMessages });
  assert.equal((output.match(/nbv41-room-file-card/g) || []).length, 5, `${roomType} room deduplicates paths and includes note attachments`);
  assert.match(output, /report\.pdf/, `${roomType} All Files contains existing uploads`);
  assert.match(output, /photo\.png/, `${roomType} All Files contains image uploads`);
  assert.match(output, /lecture\.mp4/, `${roomType} All Files contains video uploads`);
  assert.match(output, /worksheet\.docx/, `${roomType} All Files contains document uploads`);
  assert.match(output, /attachment\.docx/, `${roomType} room lists note attachments in Files`);
  assert.match(output, roomType === 'private' ? /5 file\(s\) saved in your private room/ : /5 uploaded file\(s\) in All Files/, `${roomType} All Files displays the deduplicated file count`);
  assert.match(output, /1 shared link\(s\)/, `${roomType} shared links have a separate count`);
  assert.doesNotMatch(output, /Resource link/, `${roomType} links are not mixed into All Files`);
  assert.match(output, /Preview/, `${roomType} files retain preview actions`);
  assert.match(output, /Download/, `${roomType} files retain download actions`);
  assert.match(output, /Save offline/, `${roomType} files retain offline-save actions`);
  assert.match(output, /Delete/, `${roomType} own uploads retain delete actions`);
  assert.match(output, /Note attachment/, `${roomType} room identifies a note attachment`);
  assert.match(output, /2025/, `${roomType} room shows the upload date`);
  assert.doesNotMatch(output, /nbRemoveRoomNoteAttachment/, `${roomType} room does not offer removal for another member's attachment`);
}

const longFileNames = [
  'final review notes with spaces.pdf',
  'archive_name_with_many_underscores_for_shared_room.png',
  'ultra-long-filename-with-hyphens.and-a-very-long-extension-format'
];
for (const roomType of ['public', 'private']) {
  roomFileFolder[`long-filename-${roomType}-room`] = 'all';
  const longFilenameOutput = renderRoomFiles({
    id: `long-filename-${roomType}-room`,
    isShared: true,
    roomType,
    messages: longFileNames.map((fileName, index) => ({
      kind: 'shared-file',
      filePath: `long-filename-${roomType}-room/user-${index}/${fileName}`,
      fileName,
      fileType: 'application/octet-stream',
      me: true,
      dbId: `long-file-${index}`
    }))
  });
  assert.equal((longFilenameOutput.match(/nbv41-room-file-card/g) || []).length, longFileNames.length, `${roomType} long filenames render as separate adjacent cards`);
  for (const fileName of longFileNames) {
    assert.ok(longFilenameOutput.includes(`title="${fileName}"`), `${roomType} retains the full filename: ${fileName}`);
  }
  assert.equal(
    (longFilenameOutput.match(/<\/article><article class="card padc nbv41-room-file-card">/g) || []).length,
    longFileNames.length - 1,
    `${roomType} long-name cards remain separate neighboring card elements`
  );
}
assert.match(html, /\.nbv41-room-file-card\{[^}]*width:100%[^}]*min-width:0[^}]*max-width:100%/, 'file cards are constrained to their responsive container');
assert.match(html, /\.nbv41-room-file-heading \.grow\{[^}]*min-width:0/, 'the filename column can shrink beside the file icon');
assert.match(html, /\.nbv41-room-file-heading strong\{[^}]*overflow-wrap:anywhere/, 'filenames can wrap at spaces and unbroken characters');
assert.match(html, /\.nbv41-file-type\{[^}]*overflow-wrap:anywhere/, 'long file-type labels remain inside the icon badge');
assert.match(html, /\.nbv41-room-file-actions\{[^}]*repeat\(2,minmax\(0,1fr\)\)/, 'file actions use shrinkable responsive grid columns');
assert.match(html, /\.nbv41-room-file-actions \.btn\{[^}]*min-width:0[^}]*overflow-wrap:anywhere/, 'action buttons can wrap without widening the card');

roomFileFolder['owned-private-room'] = 'all';
const ownedNoteOutput = renderRoomFiles({
  id: 'owned-private-room',
  messages: [{ kind: 'shared-note', filePath: 'owned-private-room/u/notes/own.pdf', fileName: 'own.pdf', me: true, dbId: 'owned-note' }]
});
assert.match(ownedNoteOutput, /nbRemoveRoomNoteAttachment/, 'the note creator gets the existing attachment-only removal action');

assert.equal(categoryOf({ fileName: 'report.csv', fileType: 'text/csv' }), 'spreadsheet', 'CSV files are categorized as spreadsheets');
assert.equal(categoryOf({ fileName: 'renamed.bin', fileType: 'image/png' }), 'image', 'known MIME type takes precedence over extension');
assert.equal(categoryOf({ fileName: 'legacy-video.mp4' }), 'video', 'legacy video uploads without MIME metadata are categorized by extension');
assert.equal(matchesFileCategory({ kind: 'shared-file', fileName: 'legacy.pdf', filePath: 'room/legacy.pdf' }, 'all'), true, 'existing uploads without folder metadata remain in All Files');
assert.equal(matchesFileCategory({ kind: 'shared-file', fileName: 'legacy.pdf', filePath: 'room/legacy.pdf' }, 'pdf'), true, 'existing uploads without folder metadata match their file-type folder');
assert.equal(matchesFileCategory({ kind: 'shared-file', fileName: 'new.pdf', filePath: 'room/new.pdf', folder: 'all' }, 'pdf'), true, 'new uploads remain visible in their matching category as well as All Files');
setRoomFileFolder('legacy-public-room', 'pdf');
const legacyMessages = messages.map(message => message.filePath ? { ...message, filePath: message.filePath.replace(/^room\//, 'legacy-public-room/') } : message);
const legacyPdfFolder = renderRoomFiles({ id: 'legacy-public-room', isShared: true, roomType: 'public', messages: legacyMessages });
assert.match(legacyPdfFolder, /report\.pdf/, 'legacy PDF uploads appear in their PDF folder');
assert.doesNotMatch(legacyPdfFolder, /photo\.png|lecture\.mp4|worksheet\.docx/, 'the PDF folder filters out other legacy file types');
assert.match(legacyPdfFolder, /1 file\(s\)/, 'the filtered PDF folder count deduplicates legacy uploads');

roomFileFolder['my-room'] = 'all';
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

const openedFolder = renderRoomFiles({ id: 'all-room', messages: [{ kind: 'shared-file', filePath: 'all-room/u/a.pdf', fileName: 'a.pdf' }] });
assert.match(openedFolder, /nbv41-folder-grid/, 'main Files view displays all category folders');
assert.doesNotMatch(openedFolder, /nbv41-room-file-card|a\.pdf/, 'the initial Files view shows folders without listing uploads');
assert.doesNotMatch(openedFolder, /nbv41-room-file-list/, 'the initial Files view does not render a file list');
setRoomFileFolder('isolated-room', 'all');
const isolatedRoomFiles = renderRoomFiles({ id: 'isolated-room', isShared: true, roomType: 'public', messages: [
  { kind: 'shared-file', filePath: 'isolated-room/u/inside.pdf', fileName: 'inside.pdf' },
  { kind: 'shared-file', filePath: 'another-room/u/outside.pdf', fileName: 'outside.pdf' }
] });
assert.match(isolatedRoomFiles, /inside\.pdf/, 'the current room lists its own uploads');
assert.doesNotMatch(isolatedRoomFiles, /outside\.pdf/, 'uploads from another room are excluded');
setRoomFileFolder('folder-room', 'links');
const folderRenderer = renderRoomFiles({ id: 'folder-room', messages: [{ kind: 'shared-file', filePath: 'folder-room/u/a.pdf', fileName: 'a.pdf' }, { kind: 'link', url: 'https://example.test/link', title: 'Room link' }] });
assert.doesNotMatch(folderRenderer, /nbv41-folder-grid/, 'opening a category displays its contents without the main folder grid');
assert.match(folderRenderer, /Back to Folders/, 'category view provides a return to the folder list');
assert.doesNotMatch(folderRenderer, /a\.pdf/, 'uploaded files do not appear in the Links folder');
assert.match(folderRenderer, /Room link/, 'the separate Links folder displays links');
setRoomFileFolder('folder-room', 'all');
const allFolderRenderer = renderRoomFiles({ id: 'folder-room', messages: [{ kind: 'shared-file', filePath: 'folder-room/u/a.pdf', fileName: 'a.pdf' }, { kind: 'link', url: 'https://example.test/link', title: 'Room link' }] });
assert.match(allFolderRenderer, /a\.pdf/, 'selecting All Files displays every uploaded room file');
assert.doesNotMatch(allFolderRenderer, /Room link/, 'All Files does not include external links');
assert.match(html, /if \(room && !room\.isShared && window\.UI && UI\.roomTab === 'files'\) return renderRoomFiles\(room\);/, 'local rooms are routed through the folder Files view');
assert.match(html, /parts\[1\] === 'rooms'\) return;/, 'personal room uploads are excluded from global Cloud Storage');
assert.doesNotMatch(html, /Include files from rooms where this account is a member/, 'shared room uploads are excluded from global Cloud Storage');
assert.match(html, /var personalRoomMarker = '\/rooms\/' \+ String\(room\.id\) \+ '\/';/, 'personal room files must belong to the currently opened room');
assert.match(html, /path\.indexOf\(roomPrefix\) !== 0/, 'shared room file paths must begin with the current room ID');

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

const sharedUploadSource = extract(
  html,
  "window.nbUploadRoomFile = async function (roomId) {\n    var key = 'room-file:'",
  '\n\n  /* D. Shared notes may contain text'
);

async function testSharedRoomUploads() {
  for (const roomType of ['public', 'private']) {
    for (const file of [
      { name: 'paper.pdf', type: 'application/pdf', category: 'pdf' },
      { name: 'photo.png', type: 'image/png', category: 'image' },
      { name: 'lecture.mp4', type: 'video/mp4', category: 'video' },
      { name: 'worksheet.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', category: 'word' }
    ]) {
      const room = { id: `${roomType}-room`, isShared: true, roomType, messages: [] };
      const uploaded = [];
      const insertedRows = [];
      let selectedFolder = null;
      const button = {
        disabled: false,
        isConnected: true,
        setAttribute() {},
        removeAttribute() {}
      };
      const input = {
        files: [{ ...file, size: 128 }],
        dataset: {},
        value: 'selected',
        parentNode: { querySelector: () => button }
      };
      const context = {
        window: {
          nbV41SetRoomFileFolder(roomId, folder) {
            assert.equal(roomId, room.id, 'upload selects a folder only in the authorized room');
            selectedFolder = folder;
            setRoomFileFolder(roomId, folder);
          }
        },
        document: { getElementById: () => input },
        nb42Lock: () => true,
        nb42Unlock() {},
        nb42Validate: () => ({ ok: true }),
        nb42SetStatus() {},
        toast() {},
        nb42User: async () => ({ id: 'user-1' }),
        S: { rooms: [room] },
        nb42ResolveSharedRoom: async roomId => {
          assert.equal(roomId, room.id);
          return room;
        },
        uid: () => 'file-id',
        nb42SafeName: name => name,
        nb42Upload: async (bucket, key) => uploaded.push({ bucket, key }),
        nbSharedPayload: (kind, metadata) => JSON.stringify({ ...metadata, kind }),
        nb42Mime: selected => selected.type,
        nbProfileName: () => 'You',
        dbClient: {
          from(table) {
            assert.equal(table, 'study_room_messages');
            return {
              insert(row) {
                insertedRows.push(row);
                return {
                  select() {
                    return {
                      single: async () => ({
                        data: { ...row, id: 'db-file-id', created_at: '2025-01-02T03:04:00Z' },
                        error: null
                      })
                    };
                  }
                };
              }
            };
          }
        },
        nb42AppendUploadedRoomMessage(targetRoom, row, user, kind) {
          assert.equal(targetRoom, room);
          assert.equal(user.id, 'user-1');
          assert.equal(kind, 'shared-file');
          targetRoom.messages.push({ ...JSON.parse(row.body), dbId: row.id, me: true });
        },
        nb42Size: size => `${size} bytes`,
        nb42StorageError: error => error.message,
        nb42Remove: async () => {},
        render() {},
        Date
      };
      new Function(
        ...Object.keys(context),
        `${sharedUploadSource}\nreturn window.nbUploadRoomFile;`
      )(...Object.values(context));
      await context.window.nbUploadRoomFile(room.id);

      assert.equal(uploaded.length, 1, `${roomType} ${file.name} uploads once`);
      assert.equal(uploaded[0].bucket, 'study-room-files', 'room uploads retain the existing private bucket');
      assert.match(uploaded[0].key, new RegExp(`^${room.id}/user-1/files/`), 'Storage paths remain scoped to the current room and uploader');
      assert.equal(insertedRows[0].room_id, room.id, 'persistent metadata is scoped to the current room');
      assert.equal(insertedRows[0].user_id, 'user-1', 'persistent metadata records the authenticated uploader');
      assert.equal(room.messages[0].folder, 'all', 'uploaded file metadata persists All Files assignment');
      assert.equal(selectedFolder, 'all', 'successful upload selects All Files immediately');
      const listing = renderRoomFiles(room);
      assert.match(listing, new RegExp(file.name.replace('.', '\\.')), `${roomType} upload appears in the All Files listing`);
      assert.match(listing, /1 file\(s\)/, `${roomType} upload updates the visible file count`);
      setRoomFileFolder(room.id, file.category);
      const categoryListing = renderRoomFiles(room);
      assert.match(categoryListing, new RegExp(file.name.replace('.', '\\.')), `${roomType} upload also appears in its ${file.category} folder`);
      assert.match(categoryListing, /1 file\(s\)/, `${roomType} category count includes the upload once`);
      if (file.category === 'word') {
        setRoomFileFolder(room.id, 'documents');
        assert.match(renderRoomFiles(room), /worksheet\.docx/, `${roomType} Office document appears in the broader Documents folder`);
      }
    }
  }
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
assert.match(offlineSource, /nb42MimeRoomFile==='function'\?window\.nb42MimeRoomFile\(file\)/, 'offline previews and queue records use canonical MIME detection');
assert.match(offlineSource, /kind:isShared\?'shared-file':'personal-room-file',folder:'all'/, 'offline previews are assigned to All Files');
assert.match(offlineSource, /kind:'personal-room-file',folder:'all'/, 'offline personal uploads persist All Files metadata');
assert.match(offlineSource, /sharedPayload\('shared-file',\{id:item\.clientMutationId,folder:'all'/, 'offline shared uploads persist All Files metadata');
assert.match(html, /var NB42_EXT = \[[^\]]*'mp4','webm','mov','m4v'/, 'shared and offline room uploads accept supported video extensions');
assert.match(html, /mp4:'video\/mp4', webm:'video\/webm', mov:'video\/quicktime', m4v:'video\/x-m4v'/, 'video extension MIME fallbacks are available for uploads');
assert.match(html, /id="roomFileInput" type="file" class="input mt2" accept="[^"]*\.mp4,.webm,.mov,.m4v"/, 'Room Files picker accepts supported video formats');
assert.match(html, /folder: 'all', filePath: newPath/, 'saved note attachment replacement preserves the persistent All Files assignment');
assert.match(html, /filePath: uploadedPath,[\s\S]*?folder: file \? 'all' : null/, 'publishing a new shared note persists attachment folder metadata');
assert.match(html, /var body=nbSharedPayload\('shared-file',\{[\s\S]*?folder:'all'/, 'the legacy shared-room uploader also assigns files to All Files');
assert.match(html, /roomNotePayload\(note, \{ filePath: null, folder: null/, 'removing a note attachment also clears its folder metadata');
assert.ok(/select\('id,room_id,user_id,body,created_at'\)[\s\S]{0,80}\.eq\('room_id', room\.id\)/.test(html), 'room messages remain scoped to the current room');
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
testPersonalRoomUpload().then(testSharedRoomUploads).then(testOfflineStatusBanner).then(() => {
  console.log('PASS room file validation, local/public/private Files listing, All Files upload metadata/counts, note attachments, folder navigation, deduplication, offline validation, Storage uploads, and banner visibility');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
