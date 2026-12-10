/* NEXTBYTE Study Rooms offline cache and synchronization layer.
   All local records are account-scoped; cached membership never authorizes cloud writes. */
(function () {
  'use strict';
  if (window.__NB_ROOM_OFFLINE_V1__) return;
  window.__NB_ROOM_OFFLINE_V1__ = true;
  var DB_NAME='nextbyte-room-offline', DB_VERSION=1, dbPromise=null, syncing=false, lastLabel='';
  var STORES=['snapshots','boards','files','outbox'], MAX_FILE_BYTES=20*1024*1024;

  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){var r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16);});
  }
  function openDb() {
    if(dbPromise)return dbPromise;
    dbPromise=new Promise(function(resolve,reject){
      if(!window.indexedDB)return reject(new Error('IndexedDB is unavailable.'));
      var req=indexedDB.open(DB_NAME,DB_VERSION);
      req.onupgradeneeded=function(e){var db=e.target.result;STORES.forEach(function(n){if(!db.objectStoreNames.contains(n))db.createObjectStore(n,{keyPath:n==='outbox'?'id':'key'});});};
      req.onsuccess=function(e){var db=e.target.result;db.onversionchange=function(){db.close();dbPromise=null;};resolve(db);};
      req.onerror=function(){reject(req.error||new Error('Could not open room offline storage.'));};
      req.onblocked=function(){reject(new Error('Room offline storage is busy in another tab.'));};
    });
    return dbPromise;
  }
  function action(name,mode,fn){return openDb().then(function(db){return new Promise(function(resolve,reject){var tx=db.transaction(name,mode),req;try{req=fn(tx.objectStore(name));}catch(e){reject(e);return;}req.onsuccess=function(){resolve(req.result);};req.onerror=function(){reject(req.error||new Error('Offline storage request failed.'));};tx.onabort=function(){reject(tx.error||new Error('Offline storage transaction aborted.'));};});});}
  function put(n,v){return action(n,'readwrite',function(s){return s.put(v);});}
  function get(n,k){return action(n,'readonly',function(s){return s.get(k);});}
  function del(n,k){return action(n,'readwrite',function(s){return s.delete(k);});}
  function all(n){return action(n,'readonly',function(s){return s.getAll();});}
  function state(){return window.S||null;}
  function uid(){var s=state(),u=s&&s.auth&&s.auth.user;return u&&u.id?String(u.id):'';}
  function client(){return window.dbClient||window.supabaseClient||null;}
  function room(id){var s=state();return s&&Array.isArray(s.rooms)?s.rooms.find(function(r){return String(r.id)===String(id);})||null:null;}
  function roomById(id){return room(id);}
  function route(){try{return typeof window.resolve==='function'?window.resolve():null;}catch(_){return null;}}
  function routeNow(){return route();}
  function rk(a,r){return String(a)+':'+String(r);}
  function bk(a,r,b){return rk(a,r)+':'+String(b);}
  function clone(v){try{return JSON.parse(JSON.stringify(v));}catch(_){return v;}}
  function sharedPayload(kind,data){return typeof window.nbSharedPayload==='function'?window.nbSharedPayload(kind,data):'NB_SHARED_V1:'+JSON.stringify(Object.assign({kind:kind},data||{}));}
  function notify(s){if(typeof window.toast==='function')window.toast(s);else console.info('[NEXTBYTE rooms]',s);}

  async function verifiedUser(){
    var c=client();if(!c||!c.auth||!c.auth.getUser)throw new Error('Supabase authentication is unavailable.');
    var r=await c.auth.getUser();if(r.error)throw r.error;var u=r.data&&r.data.user;
    if(!u||!u.id)throw new Error('Your sign-in session expired. Sign in again to synchronize.');
    if(uid()&&String(u.id)!==uid())throw new Error('The active account changed. Pending data remains isolated under its original account.');
    return u;
  }
  async function verifyRoomAccess(user,roomId){
    var c=client(),r=await c.from('study_rooms').select('id,owner_id,room_type').eq('id',String(roomId)).maybeSingle();
    if(r.error)throw r.error;if(!r.data)throw new Error('The room is missing or your account cannot access it.');
    if(String(r.data.owner_id)===String(user.id))return r.data;
    if(r.data.room_type==='private')throw new Error('Private rooms are owner-only.');
    var m=await c.from('study_room_members').select('room_id').eq('room_id',String(roomId)).eq('user_id',String(user.id)).maybeSingle();
    if(m.error)throw m.error;if(!m.data)throw new Error('Your room membership is no longer active. The pending change was retained.');
    return r.data;
  }

  async function cacheRoom(r){
    var a=uid();if(!r||!r.id||!a||!r.isJoined)return;
    try{await put('snapshots',{key:rk(a,r.id),accountId:a,roomId:String(r.id),savedAt:new Date().toISOString(),room:clone(r)});}
    catch(e){console.warn('Room snapshot cache failed:',e);}
  }
  async function restoreCachedRoom(roomId){
    var a=uid(),s=state();if(!a||!s||!Array.isArray(s.rooms)||navigator.onLine!==false)return false;
    if(s.rooms.some(function(r){return String(r.id)===String(roomId);}))return true;
    try{
      var snap=await get('snapshots',rk(a,roomId));if(!snap||snap.accountId!==a||!snap.room||!snap.room.isJoined)return false;
      var r=clone(snap.room);r.offlineCached=true;r.offlineReadOnly=true;r.messages=Array.isArray(r.messages)?r.messages:[];
      var pending=(await all('outbox')).filter(function(x){return x.accountId===a&&String(x.roomId)===String(roomId)&&x.type!=='board-event';});
      pending.forEach(function(x){if(x.previewMessage&&!r.messages.some(function(m){return m.offlineMutationId===x.id;})){var m=clone(x.previewMessage);m.dbId=null;m.offlineMutationId=x.id;m.syncState=x.status||'pending';r.messages.push(m);}});
      s.rooms.push(r);if(typeof window.render==='function')window.render();return true;
    }catch(e){console.warn('Offline room restore failed:',e);return false;}
  }

  async function cacheBoardList(roomId,boards){
    var a=uid();if(!a||!roomId||!Array.isArray(boards))return;
    await put('boards',{key:rk(a,roomId)+':list',accountId:a,roomId:String(roomId),boardList:clone(boards),savedAt:new Date().toISOString()});
  }
  async function getCachedBoards(roomId){
    var a=uid();if(!a)return[];var r=await get('boards',rk(a,roomId)+':list');
    return r&&r.accountId===a&&Array.isArray(r.boardList)?r.boardList:[];
  }
  async function cacheBoardSnapshot(roomId,board,events){
    var a=uid();if(!a||!roomId||!board||!board.id)return;
    await put('boards',{key:bk(a,roomId,board.id),accountId:a,roomId:String(roomId),boardId:String(board.id),board:clone(board),events:clone(events||[]),savedAt:new Date().toISOString()});
    var list=await getCachedBoards(roomId);if(!list.some(function(x){return String(x.id)===String(board.id);})){list.push(clone(board));await cacheBoardList(roomId,list);}
  }
  async function getCachedBoard(roomId,boardId){
    var a=uid();if(!a)return null;var list=await getCachedBoards(roomId),id=boardId||(list[0]&&list[0].id);if(!id)return null;
    var r=await get('boards',bk(a,roomId,id));return r&&r.accountId===a?r:null;
  }

  async function enqueueMessage(roomId,body,preview){
    var a=uid();if(!a)throw new Error('Sign in once while online before saving offline room changes.');
    var id=uuid(),item={id:id,clientMutationId:id,type:'message',accountId:a,roomId:String(roomId),body:String(body),previewMessage:clone(preview||{}),createdAt:new Date().toISOString(),status:'pending',attempts:0};
    await put('outbox',item);var r=room(roomId);
    if(r){r.messages=Array.isArray(r.messages)?r.messages:[];var m=clone(preview||{});m.id=m.id||'offline-'+id;m.dbId=null;m.offlineMutationId=id;m.syncState='pending';m.from=m.from||(state().auth.user.name||'You');m.me=true;r.messages.push(m);r.offlineCached=true;}
    renderStatus();return item;
  }
  async function enqueueFile(roomId,file,roomIsShared){
    var a=uid();if(!a)throw new Error('Sign in before queueing a room upload.');
    if(!file||!file.size)throw new Error('Choose a non-empty file.');if(file.size>MAX_FILE_BYTES)throw new Error('Room files must be 20 MB or smaller.');
    var isShared=roomIsShared!==false,id=uuid(),preview={id:'offline-'+id,kind:isShared?'shared-file':'personal-room-file',folder:'all',filePath:'offline:'+id,offlineLocalId:id,offlinePending:true,fileName:file.name,fileType:(typeof window.nb42MimeRoomFile==='function'?window.nb42MimeRoomFile(file):(file.type||'application/octet-stream')),fileSize:file.size,from:(state().auth.user&&state().auth.user.name)||'You',time:new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}),me:true,syncState:'pending'};
    await put('outbox',{id:id,clientMutationId:id,type:'file',roomIsShared:isShared,accountId:a,roomId:String(roomId),file:file,fileName:file.name,fileType:(typeof window.nb42MimeRoomFile==='function'?window.nb42MimeRoomFile(file):(file.type||'application/octet-stream')),fileSize:file.size,previewMessage:preview,createdAt:new Date().toISOString(),status:'pending',attempts:0});
    var r=room(roomId);if(r){if(isShared){r.messages=r.messages||[];r.messages.push(preview);}else{r.files=r.files||[];r.files.push(preview);}}if(typeof window.nbV41SetRoomFileFolder==='function')window.nbV41SetRoomFileFolder(roomId,'all');else if(typeof window.render==='function')window.render();renderStatus();
  }
  async function enqueueBoardEvent(data){
    var a=uid();if(!a)throw new Error('Sign in before drawing on a shared whiteboard.');
    var id=data.clientMutationId||uuid();
    await put('outbox',{id:id,clientMutationId:id,type:'board-event',accountId:a,roomId:String(data.roomId),boardId:String(data.boardId),userId:String(data.userId),eventType:data.eventType,eventData:clone(data.eventData||{}),createdAt:new Date().toISOString(),status:'pending',attempts:0});
    return{id:'local:'+id,client_mutation_id:id,room_id:String(data.roomId),board_id:String(data.boardId),user_id:String(data.userId),event_type:data.eventType,event_data:clone(data.eventData||{}),created_at:new Date().toISOString(),__offlinePending:true};
  }

  async function saveRoomFileOffline(roomId,path,name,mime){
    var u=await verifiedUser();await verifyRoomAccess(u,roomId);
    var signed=await client().storage.from('study-room-files').createSignedUrl(path,1800);if(signed.error)throw signed.error;
    var response=await fetch(signed.data.signedUrl,{method:'GET',cache:'no-store',credentials:'omit'});
    if(!response.ok)throw new Error('File download failed ('+response.status+').');
    var blob=await response.blob();if(!blob.size)throw new Error('Downloaded file is empty.');
    await put('files',{key:rk(u.id,roomId)+':'+String(path),accountId:String(u.id),roomId:String(roomId),path:String(path),name:name||'Room file',type:mime||blob.type||'application/octet-stream',size:blob.size,blob:blob,savedAt:new Date().toISOString()});
    renderStatus();notify('Saved "'+(name||'file')+'" for offline use.');
  }
  async function getOfflineFile(roomId,path){
    var a=uid();if(!a)return null;var r=await get('files',rk(a,roomId)+':'+String(path));return r&&r.accountId===a?r:null;
  }
  async function openOfflineFile(roomId,path){
    var r=await getOfflineFile(roomId,path);if(!r||!r.blob)return false;
    var url=URL.createObjectURL(r.blob);window.open(url,'_blank','noopener,noreferrer');return true;
  }

  async function markItem(item,status,error){item.status=status;item.lastError=error?String(error.message||error).slice(0,500):'';item.updatedAt=new Date().toISOString();item.attempts=(item.attempts||0)+1;await put('outbox',item);}
  async function upsertMessage(item,user,body){
    var c=client();
    var r=await c.from('study_room_messages').upsert({room_id:String(item.roomId),user_id:String(user.id),body:body,client_mutation_id:item.clientMutationId},{onConflict:'user_id,client_mutation_id',ignoreDuplicates:true});
    if(r.error)throw r.error;
    var confirmed=await c.from('study_room_messages').select('id').eq('user_id',String(user.id)).eq('client_mutation_id',String(item.clientMutationId)).maybeSingle();
    if(confirmed.error)throw confirmed.error;
    if(!confirmed.data||!confirmed.data.id)throw new Error('Supabase did not confirm the room message. The item remains queued for retry.');
  }
  async function syncItem(item,user){
    if(item.type==='message'){await verifyRoomAccess(user,item.roomId);await upsertMessage(item,user,item.body);return;}
    if(item.type==='file'){
      if(!item.file||!item.file.size)throw new Error('Queued file data is missing. Select the file again.');
      var safe=String(item.fileName||'upload').replace(/[^a-zA-Z0-9._-]/g,'_').slice(-120);
      if(item.roomIsShared===false){
        var localRoom=room(item.roomId);
        if(!localRoom||localRoom.isShared)throw new Error('The personal room is no longer available. Reopen My Rooms and retry.');
        if(localRoom.ownerId&&String(localRoom.ownerId)!==String(user.id))throw new Error('This personal room belongs to another account.');
        var personalPath=String(user.id)+'/rooms/'+String(item.roomId)+'/'+item.clientMutationId+'_'+safe;
        var personalUpload=await client().storage.from('user-study-files').upload(personalPath,item.file,{upsert:true,contentType:item.fileType||'application/octet-stream'});
        if(personalUpload.error)throw personalUpload.error;
        if(!personalUpload.data||!personalUpload.data.path){
          try{await client().storage.from('user-study-files').remove([personalPath]);}catch(cleanupError){console.warn('Queued personal room file cleanup failed:',cleanupError);}
          throw new Error('Storage did not confirm the personal room file path.');
        }
        var personalFile={id:item.clientMutationId,kind:'personal-room-file',folder:'all',bucket:'user-study-files',filePath:personalUpload.data.path,fileName:item.fileName,fileType:item.fileType,fileSize:item.fileSize,from:(state().auth.user&&state().auth.user.name)||'You',createdAt:item.createdAt,me:true};
        localRoom.files=(localRoom.files||[]).filter(function(file){return String(file.id)!==String(item.clientMutationId)&&String(file.offlineLocalId)!==String(item.id);});
        localRoom.files.push(personalFile);
        var saved=await window.saveWorkspaceNow();
        if(!saved||!saved.ok){
          localRoom.files=localRoom.files.filter(function(file){return String(file.id)!==String(personalFile.id);});
          try{await client().storage.from('user-study-files').remove([personalPath]);}catch(cleanupError){console.warn('Queued personal room file cleanup failed:',cleanupError);}
          if(typeof window.cacheWorkspaceSnapshot==='function')window.cacheWorkspaceSnapshot();
          throw (saved&&saved.error)||new Error('The uploaded file could not be linked to your personal room.');
        }
        return;
      }
      await verifyRoomAccess(user,item.roomId);
      var path=String(item.roomId)+'/'+String(user.id)+'/files/'+item.clientMutationId+'_'+safe;
      var up=await client().storage.from('study-room-files').upload(path,item.file,{upsert:true,contentType:item.fileType||'application/octet-stream'});if(up.error)throw up.error;
      await upsertMessage(item,user,sharedPayload('shared-file',{id:item.clientMutationId,folder:'all',filePath:path,fileName:item.fileName,fileType:item.fileType,fileSize:item.fileSize,from:(state().auth.user&&state().auth.user.name)||'Member'}));
      var roomNow=room(item.roomId);if(roomNow)roomNow.messages=(roomNow.messages||[]).filter(function(m){return m.offlineMutationId!==item.id&&m.offlineLocalId!==item.id;});
      return;
    }
    await verifyRoomAccess(user,item.roomId);
    if(item.type==='board-event'){
      var eventData=clone(item.eventData||{});
      var targetId=eventData && eventData.target_event_id ? String(eventData.target_event_id) : '';
      if(targetId.indexOf('local:')===0){
        var mapped=await get('boards',bk(user.id,item.roomId,item.boardId)+':eventmap:'+targetId);
        if(!mapped||!mapped.serverId)throw new Error('A queued whiteboard action is waiting for its earlier drawing event to synchronize.');
        eventData.target_event_id=mapped.serverId;
      }
      var result=await client().from('study_room_board_events').upsert({
        room_id:String(item.roomId),board_id:String(item.boardId),user_id:String(user.id),
        event_type:item.eventType,event_data:eventData,client_mutation_id:item.clientMutationId
      },{onConflict:'user_id,client_mutation_id',ignoreDuplicates:true}).select('id').maybeSingle();
      if(result.error)throw result.error;
      var lookup=await client().from('study_room_board_events').select('id').eq('user_id',String(user.id)).eq('client_mutation_id',item.clientMutationId).maybeSingle();
      if(lookup.error)throw lookup.error;
      if(!lookup.data||!lookup.data.id)throw new Error('The synchronized whiteboard event could not be confirmed.');
      await put('boards',{key:bk(user.id,item.roomId,item.boardId)+':eventmap:local:'+item.clientMutationId,accountId:String(user.id),roomId:String(item.roomId),boardId:String(item.boardId),serverId:String(lookup.data.id)});
      return;
    }
    throw new Error('Unsupported queued operation: '+item.type);
  }
  async function flushQueue(){
    if(syncing||navigator.onLine===false||!uid())return;syncing=true;renderStatus();
    try{
      var user=await verifiedUser(),items=(await all('outbox')).filter(function(x){return x.accountId===String(user.id);});
      items.sort(function(a,b){return String(a.createdAt).localeCompare(String(b.createdAt));});
      for(var i=0;i<items.length;i++){
        if(navigator.onLine===false)break;
        try{await markItem(items[i],'syncing');await syncItem(items[i],user);await del('outbox',items[i].id);}
        catch(error){await markItem(items[i],'failed',error);console.warn('Room synchronization remains pending:',error);continue;}
      }
      var route=routeNow(),r=route&&route.view==='room'?room(route.id):null;
      if(r&&r.isShared&&typeof window.nbLoadMessages==='function'){try{await window.nbLoadMessages(r,true);}catch(error){console.warn(error);}}
      if(r&&window.UI&&window.UI.roomTab==='board'&&typeof window.nbV41MountAppendOnlyBoard==='function'){try{await window.nbV41MountAppendOnlyBoard();}catch(error){console.warn(error);}}
      if(r&&typeof window.render==='function')window.render();
    }catch(error){console.warn('Room sync cannot proceed yet:',error);}
    finally{syncing=false;renderStatus();}
  }
  async function queueBody(roomId,body,preview){
    var item=await enqueueMessage(roomId,body,preview);
    if(navigator.onLine!==false){
      await flushQueue();
      var pending=await get('outbox',item.id);
      if(pending&&navigator.onLine!==false)throw new Error(pending.lastError||'The change is saved locally, but Supabase has not confirmed synchronization.');
    }
    return item;
  }

  async function updateBanner(){
    var el=document.getElementById('nb-room-offline-status');if(!el)return;
    var a=uid(),items=a?(await all('outbox').catch(function(){return[];})).filter(function(x){return x.accountId===a;}):[];
    var offline=navigator.onLine===false,failed=items.filter(function(x){return x.status==='failed';}).length;
    if(!offline&&!items.length){el.hidden=true;el.style.display='none';lastLabel='';return;}
    el.hidden=false;el.style.display='flex';
    var label=(offline?'Offline':'Online')+' · '+(items.length?items.length+' pending'+(failed?' · '+failed+' need retry':''):'No pending changes');
    if(label===lastLabel&&el.childElementCount)return;lastLabel=label;
    el.innerHTML='<span aria-hidden="true" style="width:8px;height:8px;flex:0 0 8px;border-radius:50%;background:'+(offline?'#d97706':(items.length?'#2563eb':'#16a34a'))+'"></span><span>'+label+'</span>'+(items.length?'<button type="button" id="nb-room-sync-now" style="border:0;border-radius:999px;padding:6px 10px;background:var(--primary,#2563eb);color:#fff;font:inherit">Sync now</button>':'');
    var button=document.getElementById('nb-room-sync-now');if(button)button.addEventListener('click',flushQueue);
  }
  function ensureBanner(){
    var rt=routeNow(),el=document.getElementById('nb-room-offline-status');
    if(!rt||rt.view!=='room'){if(el){el.hidden=true;el.style.display='none';}return;}
    if(!el){el=document.createElement('div');el.id='nb-room-offline-status';el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.style.cssText='position:fixed;right:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:10020;display:flex;align-items:center;gap:8px;max-width:min(94vw,380px);padding:9px 12px;border:1px solid var(--border,#d1d5db);border-radius:999px;background:var(--card,#fff);color:var(--fg,#111827);box-shadow:0 4px 18px rgba(0,0,0,.14);font:600 12px/1.2 system-ui,sans-serif';document.body.appendChild(el);}
    updateBanner().catch(function(e){console.warn('Room status failed:',e);});
  }
  function renderStatus(){ensureBanner();}
  function addFileSaveButtons(){
    var rt=routeNow(),r=rt&&rt.view==='room'?room(rt.id):null;if(!r)return;
    document.querySelectorAll('.nbv41-room-file-card').forEach(function(card){
      if(card.querySelector('.nb-offline-save-file'))return;
      var title=card.querySelector('strong'),name=title?title.textContent.trim():'';
      var file=(r.messages||[]).find(function(m){return m.kind==='shared-file'&&String(m.fileName||'')===name;});
      if(!file||!file.filePath||String(file.filePath).indexOf('offline:')===0)return;
      var button=document.createElement('button');button.type='button';button.className='btn btn-secondary btn-sm nb-offline-save-file';button.textContent='Save offline';
      button.addEventListener('click',function(){button.disabled=true;saveRoomFileOffline(r.id,file.filePath,file.fileName,file.fileType).catch(function(e){notify('Could not save offline: '+(e.message||'Unknown error'));}).finally(function(){button.disabled=false;button.textContent='Save offline';});});
      var actions=card.querySelector('.nbv41-room-file-actions');if(actions)actions.appendChild(button);
    });
  }
  function restoreOnRoute(){var rt=routeNow();if(rt&&rt.view==='room'&&rt.id&&navigator.onLine===false&&!room(rt.id))restoreCachedRoom(rt.id).then(renderStatus);}

  function installOfflineGuards(){
    [
      'nbPublishRoomNote','nbCreateRoomTask','nbSubmitRoomTaskResponse','nbEditRoomNote',
      'nbRemoveRoomNoteAttachment','nbRemoveSelectedRoomNoteFile','nbDeleteSharedRecord',
      'nbEditStudyRoom','nbDeleteStudyRoom','leaveRoom','joinRoom','saveRoomNote',
      'toggleRoomTask','addRoomTask','nbToggleRoomTask'
    ].forEach(function(name){
      var original=window[name];
      if(typeof original!=='function'||original.__nbOfflineGuarded)return;
      var guarded=function(){
        var rt=routeNow(),active=roomById(arguments[0])||(rt&&rt.view==='room'?roomById(rt.id):null);
        if(navigator.onLine===false&&active){
          notify('This room action needs an internet connection. Your cached room and supported offline changes are preserved.');
          return;
        }
        return original.apply(this,arguments);
      };
      guarded.__nbOfflineGuarded=true;window[name]=guarded;
    });
  }

  function installWrappers(){
    if(typeof window.afterRender==='function'&&!window.afterRender.__nbOfflineWrapped){
      var original=window.afterRender,wrapped=function(rt){var out=original.apply(this,arguments);setTimeout(function(){var active=rt||routeNow(),r=active&&active.view==='room'?room(active.id):null;if(r)cacheRoom(r);restoreOnRoute();ensureBanner();addFileSaveButtons();},0);return out;};
      wrapped.__nbOfflineWrapped=true;window.afterRender=wrapped;
    }
    if(typeof window.nbLoadMessages==='function'&&!window.nbLoadMessages.__nbOfflineWrapped){
      var load=window.nbLoadMessages,wrappedLoad=async function(){var out=await load.apply(this,arguments);if(arguments[0])cacheRoom(arguments[0]);return out;};wrappedLoad.__nbOfflineWrapped=true;window.nbLoadMessages=wrappedLoad;
    }
    if(typeof window.nbLoadSharedRooms==='function'&&!window.nbLoadSharedRooms.__nbOfflineWrapped){
      var loadRooms=window.nbLoadSharedRooms,wrappedRooms=async function(){var out=await loadRooms.apply(this,arguments),s=state();if(s&&s.rooms)s.rooms.forEach(function(r){if(r&&r.isShared&&r.isJoined)cacheRoom(r);});return out;};wrappedRooms.__nbOfflineWrapped=true;window.nbLoadSharedRooms=wrappedRooms;
    }
    if(typeof window.pushRoomMessage==='function'&&!window.pushRoomMessage.__nbOfflineWrapped){
      var push=window.pushRoomMessage,wrappedPush=async function(roomId,extra){
        var r=room(roomId);if(navigator.onLine!==false||!r||!r.isShared)return push.apply(this,arguments);
        try{if(!uid())throw new Error('Sign in once while online before saving offline room changes.');var m=Object.assign({kind:'text',text:''},extra||{}),body=m.kind==='text'?String(m.text||'').trim():sharedPayload(m.kind||'text',m);if(!body)return;await queueBody(roomId,body,m);notify('Saved on this device. It will sync when you reconnect.');}
        catch(e){notify('Could not save offline: '+(e.message||'Unknown error'));}
      };wrappedPush.__nbOfflineWrapped=true;window.pushRoomMessage=wrappedPush;
    }
    if(typeof window.nbUploadRoomFile==='function'&&!window.nbUploadRoomFile.__nbOfflineWrapped){
      var upload=window.nbUploadRoomFile,wrappedUpload=async function(roomId){if(navigator.onLine!==false)return upload.apply(this,arguments);var input=document.getElementById('roomFileInput');try{var file=input&&input.files&&input.files[0],validate=window.nb42ValidateRoomFile;if(typeof validate!=='function')throw new Error('Room file validation is unavailable. Refresh the room and try again.');var check=validate(file);if(!check.ok)throw new Error(check.message);var target=room(roomId);if(!target)throw new Error('Open the room again before queueing a file.');if(!target.isShared&&target.ownerId&&String(target.ownerId)!==String(uid()))throw new Error('This personal room belongs to another account.');await enqueueFile(roomId,file,!!target.isShared);if(input)input.value='';notify('Upload queued. It will be sent when you reconnect.');}catch(e){notify('Could not queue upload: '+(e.message||'Unknown error'));}};
      wrappedUpload.__nbOfflineWrapped=true;window.nbUploadRoomFile=wrappedUpload;
    }
    if(typeof window.nbOpenRoomFile==='function'&&!window.nbOpenRoomFile.__nbOfflineWrapped){
      var open=window.nbOpenRoomFile,wrappedOpen=async function(roomId,path){
        if(String(path||'').indexOf('offline:')===0){var pending=await get('outbox',String(path).slice(8));if(!pending||!pending.file)return notify('Pending file is not available offline.');var url=URL.createObjectURL(pending.file);window.open(url,'_blank','noopener,noreferrer');return;}
        if(navigator.onLine===false){if(!(await openOfflineFile(roomId,path)))notify('Save this file for offline access while connected first.');return;}
        return open.apply(this,arguments);
      };wrappedOpen.__nbOfflineWrapped=true;window.nbOpenRoomFile=wrappedOpen;
    }
    window.nbSaveRoomFileOffline=saveRoomFileOffline;
    window.nbEditRoomLink=async function(roomId,dbId){
      var r=room(roomId),item=r&&(r.messages||[]).find(function(m){return String(m.dbId)===String(dbId)&&(m.kind==='link'||m.kind==='file'||m.kind==='shared-link');});
      if(!r||!item||!item.me)return notify('Only the person who shared this link can edit it.');
      var raw=window.prompt('Edit resource URL:',item.url||'');if(raw===null)return;
      var url;try{url=new URL(raw.trim());}catch(_){return notify('Enter a valid web address.');}
      if(url.protocol!=='https:'&&url.protocol!=='http:')return notify('Only HTTP and HTTPS links can be shared.');
      var title=window.prompt('Edit resource title:',item.title||item.text||url.hostname);if(title===null)return;
      title=title.trim();if(!title)return notify('A link title is required.');
      try{
        var user=await verifiedUser();await verifyRoomAccess(user,roomId);
        var kind=item.kind==='file'?'file':'link';
        var body=sharedPayload(kind,{id:item.id,title:title,text:title,url:url.href,fileName:item.fileName||title,externalLink:kind==='file',from:item.from||'Member'});
        var update=await client().from('study_room_messages').update({body:body}).eq('id',String(dbId)).eq('room_id',String(roomId)).eq('user_id',String(user.id)).select('id').maybeSingle();
        if(update.error)throw update.error;if(!update.data)throw new Error('No link was updated. Check the message ownership policy.');
        if(typeof window.nbLoadMessages==='function')await window.nbLoadMessages(r,true);
        if(typeof window.render==='function')window.render();notify('Shared link updated.');
      }catch(error){notify('Could not edit link: '+(error.message||'Unknown error'));}
    };

    window.nbCopyRoomLink=function(value){
      var text=String(value||'');
      if(!text)return notify('There is no link to copy.');
      if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(text).then(function(){notify('Link copied.');}).catch(function(){fallbackCopy(text);});
      }else fallbackCopy(text);
    };
    function fallbackCopy(text){
      var area=document.createElement('textarea');area.value=text;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';
      document.body.appendChild(area);area.select();
      try{document.execCommand('copy');notify('Link copied.');}catch(_){notify('Could not copy automatically. Select and copy the link manually.');}
      area.remove();
    }

    window.shareRoomLink=function(roomId){
      var raw=window.prompt('Paste the website or resource URL:');if(!raw)return;var url;
      try{url=new URL(raw.trim());}catch(_){return notify('Enter a valid web address.');}
      if(url.protocol!=='https:'&&url.protocol!=='http:')return notify('Only HTTP and HTTPS links can be shared.');
      var title=window.prompt('Link title:',url.hostname)||url.hostname,msg={kind:'link',url:url.href,text:title.trim(),title:title.trim(),from:(state().auth.user&&state().auth.user.name)||'Member'};
      queueBody(roomId,sharedPayload('link',msg),msg).then(function(){notify(navigator.onLine===false?'Link saved for synchronization.':'Link shared with the room.');}).catch(function(e){notify('Could not share link: '+(e.message||'Unknown error'));});
    };
    window.shareRoomFileLink=function(roomId){
      var raw=window.prompt('Paste the external file URL:');if(!raw)return;var url;
      try{url=new URL(raw.trim());}catch(_){return notify('Enter a valid file URL.');}
      if(url.protocol!=='https:'&&url.protocol!=='http:')return notify('Only HTTP and HTTPS links can be shared.');
      var name=window.prompt('Resource name:',url.pathname.split('/').pop()||url.hostname)||'External file',msg={kind:'file',url:url.href,text:name.trim(),title:name.trim(),fileName:name.trim(),externalLink:true,from:(state().auth.user&&state().auth.user.name)||'Member'};
      queueBody(roomId,sharedPayload('file',msg),msg).then(function(){notify(navigator.onLine===false?'File link saved for synchronization.':'File link shared with the room.');}).catch(function(e){notify('Could not share file link: '+(e.message||'Unknown error'));});
    };
  }

  function boot(){
    installWrappers();installOfflineGuards();renderStatus();restoreOnRoute();addFileSaveButtons();if(navigator.onLine!==false)flushQueue();
    if(document.body&&!window.__NB_ROOM_OFFLINE_OBSERVER__){window.__NB_ROOM_OFFLINE_OBSERVER__=true;new MutationObserver(addFileSaveButtons).observe(document.body,{childList:true,subtree:true});}
  }
  window.NBRoomOffline={uuid:uuid,enqueueBoardEvent:enqueueBoardEvent,cacheBoardList:cacheBoardList,getCachedBoards:getCachedBoards,cacheBoardSnapshot:cacheBoardSnapshot,getCachedBoard:getCachedBoard,cacheRoom:cacheRoom,flushQueue:flushQueue,saveRoomFileOffline:saveRoomFileOffline};
  window.addEventListener('online',flushQueue);window.addEventListener('focus',flushQueue);window.addEventListener('offline',renderStatus);
  document.addEventListener('visibilitychange',function(){if(!document.hidden)flushQueue();});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();