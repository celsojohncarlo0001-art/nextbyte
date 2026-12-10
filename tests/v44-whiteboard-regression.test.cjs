'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const migration = fs.readFileSync(path.join(root, 'NEXTBYTE_V44_SECURITY_SYNC_REPAIR.sql'), 'utf8');
const v41 = fs.readFileSync(path.join(root, 'NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function policyAllows(input) {
  if (!input.authenticated) return false;
  if (String(input.eventUserId) !== String(input.authUserId)) return false;
  if (!input.member && !input.owner) return false;
  if (!input.board) return false;
  if (String(input.board.roomId) !== String(input.eventRoomId)) return false;

  if (input.eventType === 'stroke' || input.eventType === 'clear') return true;
  if (input.eventType !== 'undo' && input.eventType !== 'redo') return false;
  if (!input.targetEvent) return false;
  if (!input.targetEventId) return false;
  if (String(input.targetEvent.roomId) !== String(input.eventRoomId)) return false;
  if (String(input.targetEvent.boardId) !== String(input.eventBoardId)) return false;
  if (String(input.targetEvent.userId) !== String(input.authUserId)) return false;
  if (!['stroke', 'clear'].includes(input.targetEvent.eventType)) return false;
  return true;
}

function verifySharedNoteAttachment(input) {
  if (!input.authenticated) throw new Error('Sign-in required.');
  if (!input.membershipVerified && !input.privateOwner) throw new Error('Unauthorized room access.');
  if (!input.serverNote) throw new Error('The note could not be found.');
  if (String(input.serverNote.roomId) !== String(input.roomId)) throw new Error('Room mismatch.');
  if (String(input.serverNote.userId) !== String(input.authUserId)) throw new Error('Only the original note creator can manage this attachment.');
  if (input.serverPayload.kind !== 'shared-note') throw new Error('The record is not a shared note.');
  return true;
}

// Migration static security review.
for (const table of [
  'study_rooms',
  'study_room_members',
  'study_room_messages',
  'study_room_boards',
  'study_room_board_events'
]) {
  assert.match(migration, new RegExp(`study_${table === 'study_rooms' ? 'rooms' : table.replace(/^study_/, '')}`), `V44 prechecks include ${table}`);
}
assert.match(migration, /to_regprocedure\('public\.is_study_room_member\(uuid\)'\)/, 'V44 verifies the member helper signature');
assert.match(migration, /to_regprocedure\('public\.is_study_room_owner\(uuid\)'\)/, 'V44 verifies the owner helper signature');
assert.match(migration, /pg_get_function_result\(p\.oid\) = 'boolean'/, 'V44 verifies room helpers return boolean');
assert.match(migration, /p\.prosecdef/, 'V44 verifies room helpers are security definer');
assert.match(migration, /event_type.*data_type = 'text'/s, 'V44 verifies event_type');
assert.match(migration, /event_data.*udt_name = 'jsonb'/s, 'V44 verifies event_data');
assert.match(migration, /relrowsecurity/, 'V44 verifies RLS is enabled');
assert.match(migration, /security definer/i, 'V44 uses a security-definer undo validator');
assert.match(migration, /set search_path = ''/, 'V44 locks down search_path');
assert.match(migration, /revoke all on function public\.nb_user_owns_whiteboard_undo_target/, 'V44 removes broad function execution');
assert.match(migration, /grant execute .* authenticated/s, 'V44 grants undo validation only to authenticated users');
assert.match(migration, /as restrictive[\s\S]*?NEXTBYTE enforce whiteboard event validation V44/s, 'V44 adds a restrictive event validator');
assert.doesNotMatch(migration, /disable row level security/i, 'V44 never disables RLS');
assert.doesNotMatch(migration, /public\s*=\s*true|alter\s+bucket/i, 'V44 does not change private bucket visibility');

// Rollback restores the exact V41 policy behavior, and verification precedes it.
assert.ok(migration.indexOf('PRE-ROLLBACK VERIFICATION') < migration.indexOf('ROLLBACK'), 'rollback has pre-rollback verification');
assert.ok(migration.indexOf('ROLLBACK') < migration.indexOf('POST-ROLLBACK VERIFICATION'), 'rollback has post-rollback verification');
assert.match(migration, /Restore the exact V41 INSERT policy/, 'rollback names the V41 policy it restores');
assert.match(migration, /create policy "NEXTBYTE members append own whiteboard events"/, 'rollback recreates the whiteboard INSERT policy');
assert.match(migration, /event_type in \('stroke', 'clear'\)/, 'rollback restores normal stroke/clear operations');
assert.match(migration, /event_type in \('undo', 'redo'\)/, 'rollback restores undo/redo validation');
assert.match(migration, /target\.user_id = \(select auth\.uid\(\)\)/, 'rollback restores target ownership');
assert.match(migration, /drop policy if exists "NEXTBYTE enforce room creation boundary V44"/, 'rollback removes the V44 room boundary');
assert.match(migration, /drop index if exists public\.study_room_board_events_user_client_mutation_uidx/, 'rollback removes the V44 idempotency index');

assert.match(v41, /drop policy if exists "NEXTBYTE members append own whiteboard events"/, 'V41 policy baseline exists');
assert.match(v41, /target\.room_id = study_room_board_events\.room_id/, 'V41 rejects cross-room undo targets');
assert.match(v41, /target\.board_id = study_room_board_events\.board_id/, 'V41 rejects cross-board undo targets');

const board = { id: 'board-a', roomId: 'room-a' };
const targetStroke = { roomId: 'room-a', boardId: 'board-a', userId: 'user-a', eventType: 'stroke' };

const authorizedCases = [
  ['public-room member', { authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'stroke', board }],
  ['private-room owner', { authenticated: true, member: false, owner: true, authUserId: 'owner-a', eventUserId: 'owner-a', eventRoomId: 'room-private', eventBoardId: 'board-private', eventType: 'clear', board: { roomId: 'room-private' } }],
  ['private-room member', { authenticated: true, member: true, owner: false, authUserId: 'member-a', eventUserId: 'member-a', eventRoomId: 'room-private', eventBoardId: 'board-private', eventType: 'stroke', board: { roomId: 'room-private' } }]
];
for (const [label, input] of authorizedCases) {
  assert.equal(policyAllows(input), true, `${label} can insert normal drawing events`);
}

assert.equal(policyAllows({ authenticated: true, member: false, owner: false, authUserId: 'user-x', eventUserId: 'user-x', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'stroke', board }), false, 'unrelated authenticated users are denied');
assert.equal(policyAllows({ authenticated: false, member: false, owner: false, authUserId: null, eventUserId: null, eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'stroke', board }), false, 'unauthenticated users are denied');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-b', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'stroke', board }), false, 'users cannot insert events as another user');
assert.equal(policyAllows({ authenticated: true, member: false, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-b', eventBoardId: 'board-a', eventType: 'stroke', board }), false, 'cross-room event insertion is denied');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-a', targetEvent: { roomId: 'room-b', boardId: 'board-a', userId: 'user-a', eventType: 'stroke' }, board }), false, 'cross-room undo targets are denied');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'redo', targetEventId: 'target-a', targetEvent: { roomId: 'room-a', boardId: 'board-b', userId: 'user-a', eventType: 'stroke' }, board }), false, 'cross-board undo targets are denied');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: '', targetEvent: targetStroke, board }), false, 'empty target IDs are denied');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-a', targetEvent: { roomId: 'room-a', boardId: 'board-a', userId: 'user-b', eventType: 'stroke' }, board }), false, 'another member own-target rule is denied');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-a', targetEvent: { roomId: 'room-a', boardId: 'board-a', userId: 'user-a', eventType: 'redo' }, board }), false, 'undo/redo cannot target redo events');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-a', targetEvent: targetStroke, board }), true, 'valid owned undo is authorized');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'redo', targetEventId: 'target-a', targetEvent: targetStroke, board }), true, 'valid owned redo is authorized');
assert.equal(policyAllows({ authenticated: true, member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'clear', board }), true, 'clear remains authorized');

// Mocked Shared Notes attachment workflow.
const publicOwnerNote = verifySharedNoteAttachment({
  authenticated: true,
  membershipVerified: true,
  privateOwner: false,
  roomId: 'public-room',
  authUserId: 'user-a',
  serverNote: { roomId: 'public-room', userId: 'user-a' },
  serverPayload: { kind: 'shared-note', filePath: null }
});
assert.equal(publicOwnerNote, true, 'public-room note creator is authorized');
assert.throws(() => verifySharedNoteAttachment({
  authenticated: true,
  membershipVerified: false,
  privateOwner: false,
  roomId: 'public-room',
  authUserId: 'user-b',
  serverNote: { roomId: 'public-room', userId: 'user-b' },
  serverPayload: { kind: 'shared-note' }
}), /Unauthorized room access/, 'unauthorized public-room access is rejected');
assert.throws(() => verifySharedNoteAttachment({
  authenticated: true,
  membershipVerified: true,
  privateOwner: false,
  roomId: 'public-room',
  authUserId: 'user-a',
  serverNote: { roomId: 'public-room', userId: 'user-b' },
  serverPayload: { kind: 'shared-note' }
}), /original note creator/, 'another member cannot modify note attachment ownership');
assert.throws(() => verifySharedNoteAttachment({
  authenticated: true,
  membershipVerified: false,
  privateOwner: true,
  roomId: 'private-room',
  authUserId: 'owner-a',
  serverNote: { roomId: 'other-room', userId: 'owner-a' },
  serverPayload: { kind: 'shared-note' }
}), /Room mismatch/, 'private-room attachment cannot move across rooms');

assert.match(html, /select\('id,room_id,user_id,body,created_at'\)[\s\S]*?eq\('id', String\(dbId\)\)/, 'attachment workflow re-fetches the exact note row');
assert.match(html, /String\(serverNote\.data\.user_id \|\| ''\).*String\(user\.id\)/s, 'attachment workflow compares database ownership to auth');
assert.match(html, /String\(serverPayload\.kind \|\| ''\) !== 'shared-note'/, 'attachment workflow validates the note payload kind');

console.log('PASS V44 migration prechecks, rollback restoration, and whiteboard authorization model');
console.log('PASS Shared Notes attachment ownership and room authorization mocks');
