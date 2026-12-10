'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const migration = fs.readFileSync(path.join(root, 'NEXTBYTE_V44_SECURITY_SYNC_REPAIR.sql'), 'utf8');
const v41 = fs.readFileSync(path.join(root, 'NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql'), 'utf8');
const visibility = fs.readFileSync(path.join(root, 'NEXTBYTE_STUDY_ROOM_VISIBILITY.sql'), 'utf8');
const enhancements = fs.readFileSync(path.join(root, 'NEXTBYTE_ENHANCEMENTS.sql'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function policyAllows(input) {
  if (!input.authenticated) return false;
  if (String(input.eventUserId) !== String(input.authUserId)) return false;
  const roomAuthorized = input.roomType === 'private'
    ? input.owner
    : input.member || input.owner;
  if (!roomAuthorized) return false;
  if (!input.board) return false;
  if (String(input.board.roomId) !== String(input.eventRoomId)) return false;

  if (input.eventType === 'stroke' || input.eventType === 'clear') return true;
  if (input.eventType !== 'undo' && input.eventType !== 'redo') return false;
  if (!input.targetEvent) return false;
  if (!input.targetEventId) return false;
  if (String(input.targetEvent.id) !== String(input.targetEventId)) return false;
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

function insertPolicyDefinition(sql) {
  const match = sql.match(/create policy "NEXTBYTE members append own whiteboard events"[\s\S]*?\n\s*\);/i);
  assert.ok(match, 'whiteboard INSERT policy definition exists');
  return match[0].replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim();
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
assert.match(migration, /n\.nspname = 'auth'[\s\S]*?p\.proname = 'uid'[\s\S]*?pg_get_function_result\(p\.oid\) = 'uuid'/, 'V44 verifies auth.uid() exists with the expected return type');
assert.match(migration, /rolname in \('anon', 'authenticated'\)/, 'V44 verifies required Supabase roles exist');
assert.match(migration, /pg_get_function_result\(p\.oid\) = 'boolean'/, 'V44 verifies room helpers return boolean');
assert.match(migration, /p\.prosecdef/, 'V44 verifies room helpers are security definer');
assert.match(migration, /regexp_replace\([\s\S]*?m\.room_id = p_room_id[\s\S]*?m\.user_id = \(select auth\.uid\(\)\)[\s\S]*?r\.room_type = ''public'' or r\.owner_id = \(select auth\.uid\(\)\)/, 'V44 matches the complete member helper definition');
assert.match(migration, /regexp_replace\([\s\S]*?r\.id = p_room_id and r\.owner_id = \(select auth\.uid\(\)\)/, 'V44 matches the complete owner helper definition');
assert.match(migration, /event_type.*data_type = 'text'/s, 'V44 verifies event_type');
assert.match(migration, /event_data.*udt_name = 'jsonb'/s, 'V44 verifies event_data');
assert.match(migration, /column_name = 'client_mutation_id'[\s\S]*?data_type <> 'uuid'/, 'V44 rejects incorrectly typed existing idempotency columns');
assert.match(migration, /i\.indisunique[\s\S]*?i\.indisvalid[\s\S]*?i\.indkey\[0\][\s\S]*?i\.indkey\[1\]/, 'V44 rejects pre-existing idempotency indexes with incorrect or invalid definitions');
assert.match(migration, /column_name = 'room_type'[\s\S]*?data_type = 'text'/, 'V44 verifies room_type is text');
assert.match(migration, /column_name = 'is_discoverable'[\s\S]*?data_type = 'boolean'/, 'V44 verifies is_discoverable is boolean');
assert.match(migration, /column_name = 'invite_code'[\s\S]*?data_type = 'text'/, 'V44 verifies invite_code is text');
assert.match(migration, /column_name = 'max_capacity'[\s\S]*?data_type = 'integer'/, 'V44 verifies max_capacity is integer');
assert.match(migration, /relrowsecurity/, 'V44 verifies RLS is enabled');
assert.match(migration, /cmd in \('INSERT', 'ALL'\)[\s\S]*?Unexpected INSERT\/ALL policy/, 'V44 refuses unreviewed INSERT/ALL policies');
assert.match(migration, /security definer/i, 'V44 uses a security-definer undo validator');
assert.match(migration, /set search_path = ''/, 'V44 locks down search_path');
assert.match(migration, /revoke all on function public\.nb_user_owns_whiteboard_undo_target/, 'V44 removes broad function execution');
assert.match(migration, /grant execute .* authenticated/s, 'V44 grants undo validation only to authenticated users');
assert.match(migration, /r\.rolsuper[\s\S]*?v_function_owner = v_table_owner and not v_force_rls/, 'V44 checks validator owner can bypass table RLS');
assert.match(migration, /has_function_privilege\('anon', v_function, 'EXECUTE'\)/, 'V44 checks anon cannot execute the validator');
assert.match(migration, /acl\.privilege_type = 'EXECUTE'[\s\S]*?acl\.grantee not in \(/, 'V44 rejects PUBLIC and other unapproved validator execute grants');
assert.match(migration, /acl\.grantee not in \([\s\S]*?rolname = 'authenticated'[\s\S]*?v_function_owner/s, 'V44 rejects validator grants outside authenticated and its owner');
assert.match(migration, /p\.oid = v_function[\s\S]*?p\.prosecdef[\s\S]*?search_path=""[\s\S]*?restricted empty search_path/, 'V44 verifies the created validator remains SECURITY DEFINER with a restricted search_path');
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
const rollbackStart = migration.indexOf('-- ROLLBACK');
const rollbackEnd = migration.indexOf('-- POST-ROLLBACK VERIFICATION', rollbackStart);
const rollbackSql = migration.slice(rollbackStart, rollbackEnd).replace(/^\s*-- ?/gm, '');
assert.equal(insertPolicyDefinition(rollbackSql), insertPolicyDefinition(v41), 'rollback restores the exact V41 INSERT policy definition');

assert.match(v41, /drop policy if exists "NEXTBYTE members append own whiteboard events"/, 'V41 policy baseline exists');
assert.match(v41, /target\.room_id = study_room_board_events\.room_id/, 'V41 rejects cross-room undo targets');
assert.match(v41, /target\.board_id = study_room_board_events\.board_id/, 'V41 rejects cross-board undo targets');
assert.match(visibility, /select 1[\s\S]*?from public\.study_room_members m[\s\S]*?join public\.study_rooms r on r\.id = m\.room_id[\s\S]*?where m\.room_id = p_room_id[\s\S]*?m\.user_id = \(select auth\.uid\(\)\)[\s\S]*?r\.room_type = 'public' or r\.owner_id = \(select auth\.uid\(\)\)/, 'the production member helper binds the caller to the requested room and restricts private rooms to the owner');
assert.match(enhancements, /select 1 from public\.study_rooms r[\s\S]*?where r\.id = p_room_id and r\.owner_id = \(select auth\.uid\(\)\)/, 'the production owner helper binds ownership to the requested room and auth.uid()');

const board = { id: 'board-a', roomId: 'room-a' };
const targetStroke = { id: 'target-a', roomId: 'room-a', boardId: 'board-a', userId: 'user-a', eventType: 'stroke' };

const authorizedCases = [
  ['public-room member', { authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'stroke', board }],
  ['private-room owner', { authenticated: true, roomType: 'private', member: false, owner: true, authUserId: 'owner-a', eventUserId: 'owner-a', eventRoomId: 'room-private', eventBoardId: 'board-private', eventType: 'clear', board: { roomId: 'room-private' } }]
];
for (const [label, input] of authorizedCases) {
  assert.equal(policyAllows(input), true, `${label} can insert normal drawing events`);
}

assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: false, owner: false, authUserId: 'user-x', eventUserId: 'user-x', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'stroke', board }), false, 'unrelated authenticated users are denied');
assert.equal(policyAllows({ authenticated: false, roomType: 'public', member: false, owner: false, authUserId: null, eventUserId: null, eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'stroke', board }), false, 'unauthenticated users are denied');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-b', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'stroke', board }), false, 'users cannot insert events as another user');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-b', eventBoardId: 'board-a', eventType: 'stroke', board }), false, 'cross-room event insertion is denied even for an authorized member');
assert.equal(policyAllows({ authenticated: true, roomType: 'private', member: true, owner: false, authUserId: 'member-a', eventUserId: 'member-a', eventRoomId: 'room-private', eventBoardId: 'board-private', eventType: 'stroke', board: { roomId: 'room-private' } }), false, 'a private-room non-owner is denied even if a stale membership row exists');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-a', targetEvent: { id: 'target-a', roomId: 'room-b', boardId: 'board-a', userId: 'user-a', eventType: 'stroke' }, board }), false, 'cross-room undo targets are denied');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'redo', targetEventId: 'target-a', targetEvent: { id: 'target-a', roomId: 'room-a', boardId: 'board-b', userId: 'user-a', eventType: 'stroke' }, board }), false, 'cross-board undo targets are denied');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: '', targetEvent: targetStroke, board }), false, 'empty target IDs are denied');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'not-a-uuid', targetEvent: null, board }), false, 'invalid or missing target IDs are denied');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-b', targetEvent: targetStroke, board }), false, 'target IDs must identify the target row');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-a', targetEvent: { id: 'target-a', roomId: 'room-a', boardId: 'board-a', userId: 'user-b', eventType: 'stroke' }, board }), false, 'another member own-target rule is denied');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-a', targetEvent: { id: 'target-a', roomId: 'room-a', boardId: 'board-a', userId: 'user-a', eventType: 'redo' }, board }), false, 'undo/redo cannot target redo events');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'undo', targetEventId: 'target-a', targetEvent: targetStroke, board }), true, 'valid owned undo is authorized');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'redo', targetEventId: 'target-a', targetEvent: targetStroke, board }), true, 'valid owned redo is authorized');
assert.equal(policyAllows({ authenticated: true, roomType: 'public', member: true, owner: false, authUserId: 'user-a', eventUserId: 'user-a', eventRoomId: 'room-a', eventBoardId: 'board-a', eventType: 'clear', board }), true, 'clear remains authorized');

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
