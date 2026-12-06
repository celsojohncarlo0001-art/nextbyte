/* NEXTBYTE V41 rebuild patch.
 * Replaces mutable image_data writes with append-only board events, adds room-file
 * category folders, and resolves room-member names from public.user_profiles.id.
 * Requires NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql.
 */
(function () {
  'use strict';
  if (window.__NEXTBYTE_V41_REBUILD_PATCH__) return;
  window.__NEXTBYTE_V41_REBUILD_PATCH__ = true;

  var escHtml = function (value) {
    return typeof window.esc === 'function'
      ? window.esc(value == null ? '' : String(value))
      : String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
          return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch];
        });
  };
  function inlineJsArg(value) {
    return JSON.stringify(String(value == null ? '' : value)).replace(/\"/g, '&quot;');
  }
  var currentRoomRoute = function () {
    try { return typeof window.resolve === 'function' ? window.resolve() : { view: '', id: null }; }
    catch (_) { return { view: '', id: null }; }
  };
  var getRoom = function (id) {
    var state = window.S;
    return state && Array.isArray(state.rooms)
      ? state.rooms.find(function (room) { return String(room.id) === String(id); }) || null
      : null;
  };
  var getDb = function () { return window.dbClient || null; };
  var notify = function (message) {
    if (typeof window.toast === 'function') window.toast(message);
    else console.info(message);
  };
  var getUser = async function () {
    var client = getDb();
    if (!client) throw new Error('Supabase is not configured.');
    var result = await client.auth.getUser();
    if (result.error) throw result.error;
    if (!result.data || !result.data.user) throw new Error('Sign in again to use this Study Room.');
    return result.data.user;
  };

  /* Room roster profile lookup uses user_profiles.id (not user_id). */
  var profileLookupBusy = Object.create(null);
  async function hydrateRoomProfiles(roomId) {
    var room = getRoom(roomId), client = getDb();
    if (!room || !room.isShared || !client) return;
    var token = String(roomId);
    var members = Array.isArray(room.members) ? room.members : [];
    var ids = Array.from(new Set(members.map(function (member) { return String(member.userId || ''); }).filter(Boolean))).sort();
    var signature = ids.join('|');
    if (profileLookupBusy[token] || room.__nbV41ProfilesLoaded === signature) return;
    profileLookupBusy[token] = true;
    try {
      if (!ids.length) { room.__nbV41ProfilesLoaded = signature; return; }
      var result = await client.from('user_profiles')
        .select('id,display_name,username,avatar_url')
        .in('id', ids);
      if (result.error) throw result.error;
      var profiles = Object.create(null);
      (result.data || []).forEach(function (profile) { profiles[String(profile.id)] = profile; });
      var me = null;
      try { me = (await getUser()).id; } catch (_) {}
      room.members = members.map(function (member) {
        var profile = profiles[String(member.userId)] || {};
        var displayName = String(profile.display_name || profile.username || '').trim();
        if (!displayName && String(member.userId) === String(me)) displayName = 'You';
        if (!displayName) displayName = 'Member ' + String(member.userId || '').slice(0, 8);
        member.name = displayName;
        member.username = profile.username || '';
        member.avatarUrl = profile.avatar_url || '';
        member.initials = displayName.split(/\s+/).slice(0, 2).map(function (part) { return part.charAt(0); }).join('').toUpperCase() || 'M';
        return member;
      });
      room.__nbV41ProfilesLoaded = signature;
      if (currentRoomRoute().view === 'room' && String(currentRoomRoute().id) === token) {
        if (typeof window.render === 'function') window.render();
      }
    } catch (error) {
      console.warn('NEXTBYTE V41 member profile lookup unavailable:', error);
    } finally {
      delete profileLookupBusy[token];
    }
  }

  function safeProfileImage(url) {
    try {
      var parsed = new URL(String(url || ''), window.location.href);
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : '';
    } catch (_) { return ''; }
  }
  function initialsAvatar(member) {
    var imageUrl = safeProfileImage(member.avatarUrl);
    if (imageUrl) {
      return '<span class="nbv41-member-avatar"><img src="' + escHtml(imageUrl) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>';
    }
    var initials = escHtml(member.initials || String(member.name || 'M').split(/\s+/).slice(0, 2).map(function (part) { return part[0] || ''; }).join('').toUpperCase());
    return '<span class="nbv41-member-avatar nbv41-member-initials">' + initials + '</span>';
  }

  /* Room Files: category folders are presentation filters; original files remain
     in the existing private Storage bucket and existing upload path is retained. */
  var roomFileFolder = Object.create(null);
  var fileCategories = [
    { key: 'all', label: 'All Files', hint: 'Every file shared in this room', icon: '▦' },
    { key: 'pdf', label: 'PDF Documents', hint: 'PDF files', icon: 'PDF' },
    { key: 'image', label: 'Images', hint: 'PNG, JPG and WebP', icon: 'IMG' },
    { key: 'word', label: 'Word Documents', hint: 'DOC and DOCX', icon: 'DOC' },
    { key: 'presentation', label: 'Presentations', hint: 'PPT and PPTX', icon: 'PPT' },
    { key: 'spreadsheet', label: 'Spreadsheets', hint: 'XLS and XLSX', icon: 'XLS' },
    { key: 'text', label: 'Text Files', hint: 'TXT, Markdown and CSV', icon: 'TXT' },
    { key: 'other', label: 'Other Files', hint: 'Other supported formats', icon: '…' }
  ];
  function extensionOf(name) {
    var match = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return match ? match[1] : '';
  }
  function categoryOf(file) {
    var ext = extensionOf(file.fileName || file.name || '');
    if (ext === 'pdf') return 'pdf';
    if (['png','jpg','jpeg','webp','gif','avif','heic','heif'].indexOf(ext) >= 0) return 'image';
    if (['doc','docx'].indexOf(ext) >= 0) return 'word';
    if (['ppt','pptx'].indexOf(ext) >= 0) return 'presentation';
    if (['xls','xlsx'].indexOf(ext) >= 0) return 'spreadsheet';
    if (['txt','md','csv'].indexOf(ext) >= 0) return 'text';
    return 'other';
  }
  window.nbV41SetRoomFileFolder = function (roomId, key) {
    roomFileFolder[String(roomId)] = fileCategories.some(function (item) { return item.key === key; }) ? key : 'all';
    if (typeof window.render === 'function') window.render();
  };
  function renderRoomFiles(room) {
    var files = (room.messages || []).filter(function (message) { return message.kind === 'shared-file' && message.filePath; });
    var selected = roomFileFolder[String(room.id)] || 'all';
    var visible = selected === 'all' ? files : files.filter(function (file) { return categoryOf(file) === selected; });
    var folders = fileCategories.map(function (category) {
      var count = category.key === 'all' ? files.length : files.filter(function (file) { return categoryOf(file) === category.key; }).length;
      return '<button type="button" class="nbv41-folder-card" onclick="nbV41SetRoomFileFolder(' + inlineJsArg(room.id) + ',' + inlineJsArg(category.key) + ')" aria-pressed="' + (selected === category.key ? 'true' : 'false') + '">' +
        '<span class="nbv41-folder-icon">' + escHtml(category.icon) + '</span><span class="nbv41-folder-copy"><strong>' + escHtml(category.label) + '</strong><small>' + escHtml(category.hint) + '</small></span><span class="nbv41-folder-count">' + count + '</span></button>';
    }).join('');
    var selectedCategory = fileCategories.find(function (item) { return item.key === selected; }) || fileCategories[0];
    var fileCards = visible.map(function (file) {
      var kind = categoryOf(file).toUpperCase();
      var sizeLabel = file.fileSize ? (typeof window.nbFileSize === 'function' ? window.nbFileSize(file.fileSize) : Math.max(1, Math.round(file.fileSize / 1024)) + ' KB') : '';
      var remove = file.me && file.dbId ? '<button type="button" class="btn btn-danger btn-sm" onclick="nbDeleteSharedRecord(' + inlineJsArg(room.id) + ',' + inlineJsArg(file.dbId) + ')">Delete</button>' : '';
      return '<article class="card padc nbv41-room-file-card"><div class="nbv41-room-file-heading"><span class="nbv41-file-type">' + escHtml(kind) + '</span><div class="grow minw"><strong>' + escHtml(file.fileName || 'Shared file') + '</strong><p class="txs muted mt1">' + escHtml(file.from || 'Room member') + ' · ' + escHtml(file.time || '') + (sizeLabel ? ' · ' + escHtml(sizeLabel) : '') + '</p></div></div>' +
        '<div class="nbv41-room-file-actions"><button type="button" class="btn btn-secondary btn-sm" onclick="nbOpenRoomFile(' + inlineJsArg(room.id) + ',' + inlineJsArg(file.filePath) + ',false,' + inlineJsArg(file.fileName || 'Shared file') + ',' + inlineJsArg(file.fileType || '') + ')">Preview</button><button type="button" class="btn btn-primary btn-sm" onclick="nbOpenRoomFile(' + inlineJsArg(room.id) + ',' + inlineJsArg(file.filePath) + ',true,' + inlineJsArg(file.fileName || 'Shared file') + ',' + inlineJsArg(file.fileType || '') + ')">Download</button>' + remove + '</div></article>';
    }).join('');
    var content = selected === 'all' && !files.length
      ? '<div class="empty"><p class="txm semi">No files shared yet</p><p class="txs muted mt1">Upload a document or image to make it available to room members.</p></div>'
      : (!visible.length ? '<div class="empty"><p class="txm semi">This folder is empty</p><p class="txs muted mt1">Files shared in this category will appear here.</p></div>' : fileCards);
    return '<div class="nbv41-room-files nb-room-scroll-page"><section class="card padc"><h2 class="txl semi">Room Files</h2><p class="txs muted mt1">' + files.length + ' shared file(s). Choose a folder to browse room attachments.</p></section>' +
      '<section class="nbv41-folder-grid" aria-label="Room file categories">' + folders + '</section>' +
      '<section class="nbv41-room-file-list"><header class="nbv41-folder-list-heading"><div><h3 class="txm semi">' + escHtml(selectedCategory.label) + '</h3><p class="txs muted mt1">' + visible.length + ' file(s)</p></div>' + (selected !== 'all' ? '<button type="button" class="btn btn-secondary btn-sm" onclick="nbV41SetRoomFileFolder(' + inlineJsArg(room.id) + ',\'all\')">All Files</button>' : '') + '</header>' + content + '</section>' +
      '<section class="card padc nbv41-room-upload"><h3 class="txm semi">Share a file</h3><p class="txs muted mt1">Files are stored in the private Supabase room bucket and remain available to room members.</p><input id="roomFileInput" type="file" class="input mt2" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"><button type="button" class="btn btn-primary btn-block mt2" onclick="nbUploadRoomFile(' + inlineJsArg(room.id) + ')">Upload and share file</button></section></div>';
  }

  /* Append-only whiteboard event renderer. Existing image_data remains a legacy
     base snapshot; each new stroke/clear/undo/redo is inserted as its own row. */
  var boardChannel = null;
  var boardChannelKey = '';
  var eventRows = [];
  var redoEventIds = [];
  var activeBoardRow = null;
  var loadToken = 0;
  function sortEvents(rows) {
    return (rows || []).slice().sort(function (a, b) {
      var delta = new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
      return delta || String(a.id).localeCompare(String(b.id));
    });
  }
  function effectiveEvents(rows) {
    var active = Object.create(null);
    sortEvents(rows).forEach(function (event) {
      if (event.event_type === 'stroke' || event.event_type === 'clear') active[String(event.id)] = true;
      else if (event.event_type === 'undo' && event.event_data && event.event_data.target_event_id) active[String(event.event_data.target_event_id)] = false;
      else if (event.event_type === 'redo' && event.event_data && event.event_data.target_event_id) active[String(event.event_data.target_event_id)] = true;
    });
    return active;
  }
  function currentUserId() {
    try {
      if (typeof window.nbCurrentUserId === 'function') return window.nbCurrentUserId();
      return window.S && window.S.auth && window.S.auth.user ? window.S.auth.user.id : null;
    } catch (_) { return null; }
  }
  function rebuildRedoStack(rows) {
    var latest = Object.create(null), targets = Object.create(null), uid = String(currentUserId() || '');
    sortEvents(rows).forEach(function (event) {
      var targetId = event.event_data && event.event_data.target_event_id;
      if ((event.event_type === 'stroke' || event.event_type === 'clear') && event.id) targets[String(event.id)] = event;
      else if ((event.event_type === 'undo' || event.event_type === 'redo') && targetId) {
        latest[String(targetId)] = { state: event.event_type === 'undo' && String(event.user_id) === uid ? 'undone' : 'active', at: new Date(event.created_at || 0).getTime() };
      }
    });
    return Object.keys(latest).filter(function (id) {
      return latest[id].state === 'undone' && targets[id] && String(targets[id].user_id) === uid;
    }).sort(function (a, b) { return latest[a].at - latest[b].at; });
  }
  function drawVectorEvent(ctx, canvas, event) {
    var data = event.event_data || {};
    if (event.event_type === 'clear') {
      ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore(); return;
    }
    if (event.event_type !== 'stroke') return;
    var tool = data.tool || 'pen';
    var points = Array.isArray(data.points) ? data.points : [];
    var start = data.start || points[0] || { x: 0, y: 0 };
    var end = data.end || points[points.length - 1] || start;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = tool === 'eraser' ? '#fff' : (data.color || '#2563EB');
    ctx.lineWidth = Math.max(1, Math.min(96, Number(data.size || 4) * (tool === 'eraser' ? 4 : 1)));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    if (tool === 'line') { ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); }
    else if (tool === 'rect') { ctx.rect(start.x, start.y, end.x - start.x, end.y - start.y); }
    else if (tool === 'circle') {
      var dx = end.x - start.x, dy = end.y - start.y;
      ctx.ellipse(start.x + dx / 2, start.y + dy / 2, Math.abs(dx / 2), Math.abs(dy / 2), 0, 0, Math.PI * 2);
    } else if (points.length) {
      ctx.moveTo(points[0].x, points[0].y);
      for (var i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      if (points.length === 1) ctx.lineTo(points[0].x + 0.1, points[0].y + 0.1);
    }
    ctx.stroke(); ctx.restore();
  }
  function replayEvents(canvas, rows, baseImage) {
    var ctx = canvas.getContext('2d');
    ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (baseImage && baseImage.complete) { try { ctx.drawImage(baseImage, 0, 0, canvas.width, canvas.height); } catch (_) {} }
    ctx.restore();
    var effective = effectiveEvents(rows);
    sortEvents(rows).forEach(function (event) {
      if ((event.event_type === 'stroke' || event.event_type === 'clear') && effective[String(event.id)] !== false) drawVectorEvent(ctx, canvas, event);
    });
  }
  function loadImageSnapshot(data) {
    return new Promise(function (resolve) {
      if (!data) { resolve(null); return; }
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { resolve(null); };
      image.src = data;
    });
  }
  async function loadBoardEvents(boardId) {
    var client = getDb(), rows = [], batchSize = 1000, offset = 0;
    while (true) {
      var result = await client.from('study_room_board_events')
        .select('id,room_id,board_id,user_id,event_type,event_data,created_at')
        .eq('board_id', boardId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(offset, offset + batchSize - 1);
      if (result.error) throw result.error;
      var page = result.data || [];
      rows = rows.concat(page);
      if (page.length < batchSize) break;
      offset += batchSize;
      if (offset >= 50000) break;
    }
    return sortEvents(rows);
  }
  async function appendBoardEvent(eventType, eventData) {
    var client = getDb(), board = window.NB_BOARD || {}, user = await getUser();
    if (!client || !board.roomId || !board.activeBoardId) throw new Error('Open a shared whiteboard before saving a drawing.');
    var insert = await client.from('study_room_board_events').insert({
      room_id: String(board.roomId), board_id: String(board.activeBoardId), user_id: user.id,
      event_type: eventType, event_data: eventData || {}
    }).select('id,room_id,board_id,user_id,event_type,event_data,created_at').single();
    if (insert.error) throw insert.error;
    if (insert.data && !eventRows.some(function (row) { return String(row.id) === String(insert.data.id); })) {
      eventRows.push(insert.data); eventRows = sortEvents(eventRows);
    }
    redoEventIds = rebuildRedoStack(eventRows);
    if (board.canvas) replayEvents(board.canvas, eventRows, board.__nbV41BaseImage || null);
    return insert.data;
  }
  async function connectBoardEvents(roomId, boardId) {
    var client = getDb();
    var key = String(roomId) + ':' + String(boardId);
    if (!client || boardChannelKey === key && boardChannel) return;
    if (boardChannel) { try { await client.removeChannel(boardChannel); } catch (_) {} }
    boardChannelKey = key;
    boardChannel = client.channel('nb-v41-board-events-' + String(boardId))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'study_room_board_events', filter: 'board_id=eq.' + String(boardId) }, function (payload) {
        var row = payload && payload.new;
        if (!row || String(row.room_id) !== String(roomId)) return;
        if (!eventRows.some(function (existing) { return String(existing.id) === String(row.id); })) {
          eventRows.push(row); eventRows = sortEvents(eventRows);
          redoEventIds = rebuildRedoStack(eventRows);
          var board = window.NB_BOARD || {};
          if (board.canvas && String(board.activeBoardId) === String(boardId) && !board.drawing) replayEvents(board.canvas, eventRows, board.__nbV41BaseImage || null);
        }
      }).subscribe();
  }
  async function mountAppendOnlyBoard() {
    var canvas = document.getElementById('nbRoomBoard');
    if (!canvas) return;
    var route = currentRoomRoute();
    if (!route || route.view !== 'room') return;
    var room = getRoom(route.id);
    if (!room || !room.isShared) return;
    var client = getDb();
    if (!client) return;
    var state = window.NB_BOARD || (window.NB_BOARD = {});
    var token = ++loadToken;
    state.__nbV41AppendOnly = true; // Keep vector-event coordinates stable; CSS handles responsive sizing.
    state.canvas = canvas; state.ctx = canvas.getContext('2d'); state.roomId = String(room.id);
    state.loading = true; state.drawing = false; state.saving = false;
    state.undo = []; state.redo = [];
    canvas.style.touchAction = 'none';
    var boardId = state.activeBoardId;
    var boardQuery = client.from('study_room_boards')
      .select('id,room_id,name,image_data,created_by,updated_by,created_at,updated_at')
      .eq('room_id', String(room.id));
    if (boardId) boardQuery = boardQuery.eq('id', String(boardId));
    var boardResult = await boardQuery.order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (token !== loadToken || state.canvas !== canvas) return;
    if (boardResult.error) { state.loading = false; notify('Could not load the whiteboard: ' + boardResult.error.message); return; }
    if (!boardResult.data) { state.loading = false; return; }
    activeBoardRow = boardResult.data;
    state.activeBoardId = boardResult.data.id;
    eventRows = []; redoEventIds = []; state.__nbV41BaseImage = null;
    try { eventRows = await loadBoardEvents(boardResult.data.id); }
    catch (error) {
      state.loading = false;
      notify('Whiteboard event storage is not ready. Run NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql. ' + (error.message || ''));
      return;
    }
    if (token !== loadToken || state.canvas !== canvas) return;
    state.__nbV41BaseImage = await loadImageSnapshot(boardResult.data.image_data);
    if (token !== loadToken || state.canvas !== canvas) return;
    redoEventIds = rebuildRedoStack(eventRows);
    replayEvents(canvas, eventRows, state.__nbV41BaseImage);
    state.loading = false;
    await connectBoardEvents(room.id, boardResult.data.id);

    function pointerPoint(event) {
      var rect = canvas.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * canvas.width / Math.max(1, rect.width), y: (event.clientY - rect.top) * canvas.height / Math.max(1, rect.height) };
    }
    function renderPreview() {
      var tool = state.tool || 'pen';
      var points = state.currentPoints || [];
      if (!points.length) return;
      var ctx = state.ctx;
      if (tool === 'pen' || tool === 'eraser') {
        var last = points[points.length - 1];
        if (points.length === 1) {
          ctx.save(); ctx.strokeStyle = tool === 'eraser' ? '#fff' : (state.color || '#2563EB');
          ctx.lineWidth = (Number(state.size) || 4) * (tool === 'eraser' ? 4 : 1); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(last.x + 0.1, last.y + 0.1); ctx.stroke(); ctx.restore();
        } else {
          var before = points[points.length - 2];
          ctx.save(); ctx.strokeStyle = tool === 'eraser' ? '#fff' : (state.color || '#2563EB');
          ctx.lineWidth = (Number(state.size) || 4) * (tool === 'eraser' ? 4 : 1); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath(); ctx.moveTo(before.x, before.y); ctx.lineTo(last.x, last.y); ctx.stroke(); ctx.restore();
        }
      } else {
        replayEvents(canvas, eventRows, state.__nbV41BaseImage || null);
        var start = state.currentPoints[0], end = points[points.length - 1];
        drawVectorEvent(ctx, canvas, { event_type: 'stroke', event_data: { tool: tool, color: state.color || '#2563EB', size: Number(state.size) || 4, start: start, end: end } });
      }
    }
    async function finishStroke() {
      if (!state.drawing) return;
      state.drawing = false;
      var points = (state.currentPoints || []).slice();
      var tool = state.tool || 'pen';
      var payload = { tool: tool, color: state.color || '#2563EB', size: Number(state.size) || 4, points: points, start: points[0] || null, end: points[points.length - 1] || null };
      state.currentPoints = null;
      if (!points.length) return;
      try { await appendBoardEvent('stroke', payload); }
      catch (error) {
        console.error('Whiteboard stroke could not be saved:', error);
        notify('Drawing was not saved: ' + (error && error.message ? error.message : 'Check the V41 whiteboard-events migration and room permissions.'));
        replayEvents(canvas, eventRows, state.__nbV41BaseImage || null);
      }
    }
    canvas.onpointerdown = function (event) {
      if (state.loading || state.drawing) return;
      event.preventDefault();
      try { canvas.setPointerCapture(event.pointerId); } catch (_) {}
      state.drawing = true; state.currentPoints = [pointerPoint(event)];
      if ((state.tool || 'pen') !== 'pen' && (state.tool || 'pen') !== 'eraser') {
        state.base = state.ctx.getImageData(0, 0, canvas.width, canvas.height);
      }
      renderPreview();
    };
    canvas.onpointermove = function (event) {
      if (!state.drawing || !state.currentPoints) return;
      event.preventDefault();
      var point = pointerPoint(event), previous = state.currentPoints[state.currentPoints.length - 1];
      if (Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y) < 0.7) return;
      state.currentPoints.push(point);
      if (state.currentPoints.length > 1500) state.currentPoints = state.currentPoints.filter(function (_, index) { return index % 2 === 0; });
      renderPreview();
    };
    canvas.onpointerup = finishStroke;
    canvas.onpointercancel = finishStroke;
    canvas.onlostpointercapture = finishStroke;
  }

  window.nbMountSharedBoard = mountAppendOnlyBoard;
  window.nbV41MountAppendOnlyBoard = mountAppendOnlyBoard;
  window.nbSaveSharedBoard = function (roomId, silent) {
    if (window.NB_BOARD && window.NB_BOARD.drawing) { notify('Finish the current stroke before saving.'); return Promise.resolve(); }
    if (!silent) notify('Your drawing actions are saved automatically to the room.');
    return Promise.resolve();
  };
  window.nbUndoBoard = async function () {
    var state = window.NB_BOARD || {}, user;
    if (!state.activeBoardId || !eventRows.length) { notify('There is no saved drawing action to undo.'); return; }
    try {
      user = await getUser();
      var effective = effectiveEvents(eventRows), target = null;
      for (var i = eventRows.length - 1; i >= 0; i--) {
        var row = eventRows[i];
        if ((row.event_type === 'stroke' || row.event_type === 'clear') && effective[String(row.id)] !== false && String(row.user_id) === String(user.id)) { target = row; break; }
      }
      if (!target) { notify('No active drawing action from your account can be undone.'); return; }
      await appendBoardEvent('undo', { target_event_id: target.id });
      notify('Last drawing action undone for everyone in this room.');
    } catch (error) { notify('Undo failed: ' + (error.message || 'Unknown error')); }
  };
  window.nbRedoBoard = async function () {
    if (!redoEventIds.length) { notify('There is no recent undo action to redo.'); return; }
    var targetId = redoEventIds[redoEventIds.length - 1];
    try {
      await appendBoardEvent('redo', { target_event_id: targetId });
      notify('Drawing action restored for everyone in the room.');
    } catch (error) { notify('Redo failed: ' + (error.message || 'Unknown error')); }
  };
  window.nbClearBoard = function (roomId) {
    var confirmFn = window.confirmSheet;
    var action = async function () {
      try { await appendBoardEvent('clear', {}); redoEventIds = []; notify('Whiteboard cleared for everyone in the room.'); }
      catch (error) { notify('Could not clear the whiteboard: ' + (error.message || 'Unknown error')); }
    };
    if (typeof confirmFn === 'function') confirmFn({ title: 'Clear shared whiteboard?', message: 'A clear action will be added to the board history. Earlier drawing events remain safely stored.', confirmLabel: 'Clear board', danger: true, onConfirm: action });
    else if (window.confirm('Clear this shared whiteboard?')) action();
  };
  window.nbDownloadBoard = function () {
    var state = window.NB_BOARD || {};
    if (!state.canvas) return;
    var link = document.createElement('a'); link.href = state.canvas.toDataURL('image/png'); link.download = 'nextbyte-whiteboard.png';
    document.body.appendChild(link); link.click(); link.remove();
  };

  /* Wrap the most recent room-tab renderer. */
  var previousRoomTabBody = window.roomTabBody || (typeof roomTabBody === 'function' ? roomTabBody : null);
  window.roomTabBody = function (room) {
    if (room && room.isShared && room.isJoined && window.UI && UI.roomTab === 'files') return renderRoomFiles(room);
    if (room && room.isShared && room.isJoined && room.roomType !== 'private' && window.UI && UI.roomTab === 'info') {
      var members = Array.isArray(room.members) ? room.members : [];
      var memberCards = members.map(function (member) {
        return '<article class="nbv41-member-row">' + initialsAvatar(member) + '<div class="grow minw"><strong>' + escHtml(member.name || 'Room member') + '</strong><p class="txs muted mt1">' + escHtml(member.role || 'Member') + (member.username ? ' · @' + escHtml(member.username) : '') + '</p></div>' + (String(member.userId) === String(room.ownerId) ? '<span class="nbv41-owner-pill">Room owner</span>' : '') + '</article>';
      }).join('');
      return '<div class="nb-room-scroll-page nbv41-room-info"><section class="card padc"><div class="f aic g2"><span style="font-size:30px">' + escHtml(room.emoji || '📘') + '</span><div class="grow minw"><h2 class="txl semi">' + escHtml(room.name || 'Study Room') + '</h2><p class="txs muted mt1">' + escHtml(room.subjectTag || 'Study group') + '</p></div></div><p class="txm mt3">' + escHtml(room.description || 'No room description has been added.') + '</p><div class="nbv41-room-meta"><span>' + members.length + ' member(s)</span><span>Capacity ' + Number(room.maxCapacity || members.length || 1) + '</span><span>' + (room.roomType === 'private' ? 'Private' : 'Public') + '</span></div></section><section class="card padc"><h3 class="txm semi">Room members</h3><div class="nbv41-member-list">' + (memberCards || '<p class="txs muted">Member information is not available yet.</p>') + '</div></section></div>';
    }
    return previousRoomTabBody ? previousRoomTabBody(room) : '<div class="empty"><p class="txm muted">This room section is unavailable.</p></div>';
  };
  try { roomTabBody = window.roomTabBody; } catch (_) {}

  /* Trigger profile hydration and the event-backed board after each route render. */
  var oldAfterRender = window.afterRender || (typeof afterRender === 'function' ? afterRender : null);
  window.afterRender = function (route) {
    if (typeof oldAfterRender === 'function') oldAfterRender(route);
    if (route && route.view === 'room') {
      var activeRoom = getRoom(route.id);
      if (window.UI && UI.roomTab === 'info' && activeRoom && activeRoom.roomType !== 'private') hydrateRoomProfiles(route.id);
      if (window.UI && UI.roomTab !== 'board' && boardChannel && getDb()) {
        try { getDb().removeChannel(boardChannel); } catch (_) {}
        boardChannel = null; boardChannelKey = '';
      }
    } else if (boardChannel && getDb()) {
      try { getDb().removeChannel(boardChannel); } catch (_) {}
      boardChannel = null; boardChannelKey = '';
    }
  };
  try { afterRender = window.afterRender; } catch (_) {}

  var style = document.createElement('style');
  style.id = 'nextbyte-v41-rebuild-style';
  style.textContent = `
    .nbv41-room-files{display:flex;flex-direction:column;width:100%;min-width:0;gap:14px}
    .nbv41-folder-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;width:100%;min-width:0}
    .nbv41-folder-card{display:flex;align-items:center;gap:9px;min-width:0;width:100%;padding:12px;background:var(--card);border:1px solid var(--border);border-radius:14px;color:var(--fg);text-align:left}
    .nbv41-folder-card[aria-pressed="true"]{border-color:var(--primary);background:var(--primary-soft)}
    .nbv41-folder-icon{display:flex;align-items:center;justify-content:center;flex:0 0 38px;width:38px;height:38px;border-radius:11px;background:var(--secondary);font-size:10px;font-weight:800;color:var(--primary-text)}
    .nbv41-folder-copy{display:flex;flex:1;flex-direction:column;gap:3px;min-width:0}.nbv41-folder-copy strong{font-size:12px;overflow-wrap:anywhere}.nbv41-folder-copy small{font-size:10px;color:var(--muted-fg);line-height:1.35}
    .nbv41-folder-count{display:flex;align-items:center;justify-content:center;min-width:23px;height:23px;padding:0 5px;border-radius:999px;background:var(--secondary);font-size:10px;font-weight:800}
    .nbv41-folder-list-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:2px 0 10px}.nbv41-room-file-list{min-width:0}.nbv41-room-file-card{margin-bottom:10px}.nbv41-room-file-heading{display:flex;align-items:center;gap:10px;min-width:0}.nbv41-file-type{display:flex;align-items:center;justify-content:center;flex:0 0 42px;width:42px;height:42px;border-radius:11px;background:var(--primary-soft);font-size:9px;font-weight:900;color:var(--primary-text)}
    .nbv41-room-file-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}.nbv41-room-file-actions .btn{min-height:42px}.nbv41-room-upload .input{width:100%;box-sizing:border-box}
    .nbv41-room-meta{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px}.nbv41-room-meta span,.nbv41-owner-pill{padding:5px 9px;border-radius:999px;background:var(--secondary);font-size:10px;color:var(--muted-fg);font-weight:700}.nbv41-member-list{display:flex;flex-direction:column;gap:10px;margin-top:12px}.nbv41-member-row{display:flex;align-items:center;gap:11px;min-width:0;padding:10px;border:1px solid var(--border);border-radius:12px}.nbv41-member-avatar{display:flex;align-items:center;justify-content:center;flex:0 0 40px;width:40px;height:40px;overflow:hidden;border-radius:50%;background:var(--secondary)}.nbv41-member-avatar img{width:100%;height:100%;object-fit:cover}.nbv41-member-initials{font-size:12px;font-weight:800;color:var(--primary-text)}.nbv41-owner-pill{margin-left:auto;white-space:nowrap}
    @media(max-width:390px){.nbv41-folder-grid{gap:7px}.nbv41-folder-card{gap:7px;padding:9px}.nbv41-folder-icon{flex-basis:31px;width:31px;height:31px}.nbv41-folder-copy strong{font-size:11px}.nbv41-folder-copy small{font-size:9px}.nbv41-owner-pill{display:none}}
  `;
  document.head.appendChild(style);

  window.NEXTBYTE_V41_REBUILD_VERSION = '41.0-append-only-whiteboard-profile-roster-room-file-folders';
})();
