'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const inlineScripts = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi)];
inlineScripts.forEach((match, index) => {
  if (!/\\bsrc\\s*=/.test(match[1])) {
    new vm.Script(match[2], { filename: 'index.html:inline-script-' + (index + 1) });
  }
});

const renderSource = html.slice(html.indexOf('function nbCaptureRenderScroll()'), html.indexOf('function miniPlayerHtml()'));
assert.ok(renderSource.includes('var preservedScroll=previousRenderRoute===renderRouteKey?nbCaptureRenderScroll():null;'), 'scroll is captured only for same-view rerenders');
assert.ok(renderSource.includes('node.scrollTop=item.top'));
assert.ok(renderSource.includes('node.scrollLeft=item.left'));
assert.ok(renderSource.includes('render._lastRoute=renderRouteKey'));
assert.ok(renderSource.includes('requestAnimationFrame(function(){nbRestoreRenderScroll(preservedScroll);})'), 'scroll restoration runs after the replacement DOM is rendered');
assert.ok(renderSource.includes('if(preservedScroll)'), 'new-route navigation does not restore the previous route scroll position');

// Exercise the scroll helpers against a replaced DOM tree, including an id-less nested scroller.
const scrollHelpers = html.slice(html.indexOf('function nbCaptureRenderScroll()'), html.indexOf('function render(){'));
const scrollContext = {
  window: { pageXOffset: 7, pageYOffset: 11 },
  document: {
    getElementById(id) { return findById(scrollRoot, id); },
    get scrollingElement() { return documentScroller; },
    documentElement: null
  },
  Array
};
function makeNode(id, metrics) {
  const node = Object.assign({
    id: id || '',
    children: [],
    parentElement: null,
    scrollTop: 0,
    scrollLeft: 0,
    scrollHeight: 0,
    clientHeight: 0,
    scrollWidth: 0,
    clientWidth: 0,
    style: {},
    querySelectorAll() { return descendants(this); }
  }, metrics || {});
  return node;
}
function append(parent, child) { child.parentElement = parent; parent.children.push(child); return child; }
function descendants(node) { return node.children.reduce((all, child) => all.concat(child, descendants(child)), []); }
function findById(node, id) { return [node].concat(descendants(node)).find(item => item.id === id) || null; }
function makeScrollTree() {
  const root = makeNode('app');
  const main = append(root, makeNode('mainScroll', { scrollHeight: 1800, clientHeight: 600, scrollTop: 420, scrollLeft: 3 }));
  const nested = append(main, makeNode('', { scrollHeight: 900, clientHeight: 300, scrollTop: 125, scrollWidth: 700, clientWidth: 250, scrollLeft: 80 }));
  return { root, main, nested };
}
let scrollRoot = makeScrollTree().root;
const documentScroller = makeNode('documentScroller', { style: {} });
vm.runInNewContext(scrollHelpers, scrollContext);
const scrollSnapshot = scrollContext.nbCaptureRenderScroll();
assert.equal(scrollSnapshot.containers.length, 2, 'captures both the main page scroller and an id-less nested scroller');
assert.deepEqual(Array.from(scrollSnapshot.containers[1].path), [0, 0], 'stores a stable DOM path for an id-less nested scroller');
scrollRoot = makeScrollTree().root;
const replacementMain = scrollRoot.children[0];
const replacementNested = replacementMain.children[0];
replacementMain.scrollTop = 0; replacementMain.scrollLeft = 0;
replacementNested.scrollTop = 0; replacementNested.scrollLeft = 0;
scrollContext.nbRestoreRenderScroll(scrollSnapshot);
assert.equal(replacementMain.scrollTop, 420, 'restores the main scroll position after DOM replacement');
assert.equal(replacementMain.scrollLeft, 3, 'restores the main horizontal offset');
assert.equal(replacementNested.scrollTop, 125, 'restores an id-less nested vertical scroller');
assert.equal(replacementNested.scrollLeft, 80, 'restores an id-less nested horizontal scroller');
assert.equal(documentScroller.scrollTop, 11, 'restores document scroll position');
assert.equal(documentScroller.scrollLeft, 7, 'restores document horizontal position');

// YouTube Recently Played clear-history behavior and data-isolation coverage.
assert.ok(html.includes('Recently Played') && html.includes('Your listening history') && html.includes('Clear History'), 'Recently Played heading includes a Clear History action');
assert.ok(html.includes('No recently played songs') && html.includes('Your YouTube listening history will appear here when you play music'), 'cleared history has a dedicated empty state');
assert.ok(html.includes('nb-youtube-clear-history') && html.includes('youtubeClearRecentHistory()'), 'Clear History is wired to its handler');
assert.ok(html.includes('NB_BOOT_WATCHDOG=setTimeout') && html.includes('appRoot.querySelector(\'.phone\')'), 'startup watchdog prevents a permanently blank app shell');

const clearHistorySource = sourceBetween('async function youtubeClearRecentHistory(){', 'function youtubePlayRecent');
function makeClearHistoryContext(saveResult) {
  const context = {
    S: { music: {
      youtubeRecent: [{ id: 'recent-1', url: 'https://youtube.com/watch?v=recent01' }],
      youtubeSaved: [{ id: 'saved-1', url: 'https://youtube.com/watch?v=saved01' }],
      youtubeQueue: [{ queueId: 'queue-1', url: 'https://youtube.com/watch?v=queue01' }],
      favorites: ['favorite-1']
    }, offlineMusic: [{ id: 'upload-1' }] },
    confirmSheet(options) { context.confirmation = options; },
    async saveWorkspaceNow() { return saveResult; },
    cacheWorkspaceSnapshot() { context.cacheCalls++; },
    toast(message) { context.messages.push(message); },
    render() { context.renderCalls++; },
    confirmation: null, cacheCalls: 0, renderCalls: 0, messages: []
  };
  vm.runInNewContext(clearHistorySource, context);
  return context;
}
(async function testClearHistory() {
  const success = makeClearHistoryContext({ ok: true });
  success.youtubeClearRecentHistory();
  assert.equal(success.confirmation.confirmLabel, 'Clear history', 'confirmation offers a clear-history action');
  assert.match(success.confirmation.message, /saved YouTube links, Up Next queue, uploaded audio, favorites/);
  assert.equal(success.S.music.youtubeRecent.length, 1, 'history remains intact until confirmation');
  await success.confirmation.onConfirm();
  assert.equal(success.S.music.youtubeRecent.length, 0, 'confirmation clears only Recently Played');
  assert.equal(success.S.music.youtubeSaved.length, 1, 'saved playlist links are preserved');
  assert.equal(success.S.music.youtubeQueue.length, 1, 'Up Next queue is preserved');
  assert.equal(success.S.music.favorites.length, 1, 'favorites are preserved');
  assert.equal(success.S.offlineMusic.length, 1, 'uploaded audio is preserved');
  assert.equal(success.renderCalls, 1, 'successful clear refreshes the visible empty state');
  assert.match(success.messages[0], /history cleared/i);

  const failure = makeClearHistoryContext({ ok: false, error: new Error('sync failed') });
  failure.youtubeClearRecentHistory();
  await failure.confirmation.onConfirm();
  assert.equal(failure.S.music.youtubeRecent.length, 1, 'failed persistence restores the original history');
  assert.equal(failure.cacheCalls, 1, 'restored history is written back to the local workspace snapshot');
  assert.equal(failure.renderCalls, 0, 'failed clear does not display a false success state');
  assert.match(failure.messages[0], /could not clear/i);
  console.log('PASS YouTube Recently Played clear-history confirmation, persistence, rollback, and data isolation');
})().catch(error => { console.error(error); process.exitCode = 1; });

function sourceBetween(start, end) {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  assert.notEqual(from, -1, 'source anchor exists: ' + start);
  assert.notEqual(to, -1, 'source end exists: ' + end);
  return html.slice(from, to);
}

const player = sourceBetween('function activePlayerCard(){', 'function vMusic()');
assert.match(html, /function toggleMusicControls\(\)[\s\S]*?UI\.musicControlsOpen/);
assert.match(player, /UI\.musicControlsOpen/);
assert.match(player, /expanded\?'<div class="nb-music-expanded"/);
assert.doesNotMatch(player, /id="musicBigPlay"/, 'progress row contains only time and seeking controls');
assert.match(player, /class="nb-music-inline-time"[\s\S]*?id="musicCurrentTime"[\s\S]*?id="musicSeek"[\s\S]*?id="musicDuration"/, 'time and seek controls remain together');
assert.match(player, /id="musicExpandedPlay"/, 'expanded controls contain one central Play/Pause button');
assert.match(player, /musicToggleShuffle[\s\S]*?musicPrev\(\)[\s\S]*?musicExpandedPlay[\s\S]*?musicNext\(false\)[\s\S]*?musicCycleRepeat/, 'local controls follow Shuffle, Previous, Play/Pause, Next, Repeat order');
assert.match(player, /oninput="musicVolume\(this\.value\)"/, 'volume remains separate');
assert.doesNotMatch(player, /nb-repeat-off/, 'Repeat Off has no badge');
assert.ok(player.includes('nb-repeat-one') && player.includes('nb-repeat-all'), 'Repeat One and Repeat All have distinct badges');
assert.match(player, /Playback continues when this panel is closed/);
assert.match(html, /function updateMusicUI\(\)[\s\S]*?musicExpandedPlay[\s\S]*?expandedPlay\.innerHTML/);

const youtubeSummary = sourceBetween('function youtubeNowPlayingSummary(){', 'function updateYoutubePlayerStatus()');
assert.match(html, /function toggleYoutubeControls\(\)[\s\S]*?UI\.youtubeControlsOpen/);
assert.match(youtubeSummary, /UI\.youtubeControlsOpen/);
assert.match(youtubeSummary, /youtube-expanded/);
assert.match(youtubeSummary, /youtubeVolume\(this\.value\)/);
assert.match(youtubeSummary, /expanded\?'':'<button class="playbtn" onclick="youtubeTogglePlay\(\)"/, 'collapsed YouTube summary retains an accessible Play/Pause control');
assert.match(youtubeSummary, /nb-music-transport nb-youtube-transport/);
assert.match(youtubeSummary, /youtubeToggleShuffle[\s\S]*?youtubePrevious[\s\S]*?youtubeExpandedPlay[\s\S]*?youtubeNext\(false\)[\s\S]*?youtubeCycleRepeat/, 'YouTube controls follow Shuffle, Previous, Play/Pause, Next, Repeat order');
assert.match(youtubeSummary, /id="youtubeExpandedPlay"/);
assert.doesNotMatch(youtubeSummary, /nb-repeat-off/, 'Repeat Off has no badge');
assert.ok(youtubeSummary.includes('nb-repeat-one') && youtubeSummary.includes('nb-repeat-all'), 'YouTube Repeat One and Repeat All have distinct badges');
assert.match(youtubeSummary, /S\.music\.youtubeRepeat==='one'\?'<span class="nb-repeat-one"/);
assert.match(youtubeSummary, /S\.music\.youtubeRepeat==='all'\?'<span class="nb-repeat-all"/);
assert.match(html, /queueList:'<rect x="3" y="4" width="18" height="16" rx="3"\/>[\s\S]*?function youtubeQueueRows\(\)[\s\S]*?ic\('queueList',24\)[\s\S]*?Nothing queued/, 'queue empty state uses a dedicated clean list icon');
assert.match(html, /nextbyte-youtube-transport-queue-fix-v1/);
assert.match(html, /nb-youtube-expanded \.nb-youtube-transport\{display:grid!important;grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/, 'YouTube transport uses a responsive five-column layout');
assert.match(html, /function youtubeVolume\(value\)[\s\S]*?NB_YT_PLAYER\.setVolume/);
assert.match(html, /event\.target\.setVolume\(/, 'YouTube player starts at the saved volume');
assert.match(html, /NB_YT_ERROR_KEY='';NB_YT_PENDING_AUTOPLAY/, 'replaying a track resets its previous error guard');
assert.match(html, /youtubeNext\(true\);\},350\)/, 'unavailable saved tracks can advance to the next saved item');

const nextSource = sourceBetween('function youtubeNext(automatic){', 'function youtubePrevious()');
const context = {
  S: { music: { youtubeQueue: [], youtubeSaved: [], youtubeNowPlaying: null, youtubeShuffle: false, youtubeRepeat: 'off', youtubePlaying: true, youtubeStatus: 'playing' } },
  save() {},
  render() {},
  youtubeTrackKey(track) { return track && track.videoId ? 'video:' + track.videoId : 'none'; },
  youtubePlayTrack(track) { context.played.push(track.videoId); },
  played: []
};
vm.runInNewContext(nextSource, context);
const first = { videoId: 'first01' }, second = { videoId: 'second2' }, third = { videoId: 'third003' };
context.S.music.youtubeSaved = [first, second, third];
context.S.music.youtubeNowPlaying = first;
context.youtubeNext(true);
assert.deepEqual(context.played, ['second2'], 'automatic playback advances to the next saved YouTube link with an empty queue');

context.played.length = 0;
context.S.music.youtubeNowPlaying = third;
context.S.music.youtubeRepeat = 'off';
context.youtubeNext(true);
assert.deepEqual(context.played, [], 'Repeat Off stops after the final saved item');

context.S.music.youtubeRepeat = 'all';
context.youtubeNext(true);
assert.deepEqual(context.played, ['first01'], 'Repeat All wraps to the first saved item');

context.played.length = 0;
context.S.music.youtubeRepeat = 'off';
context.S.music.youtubeQueue = [{ videoId: 'queued01', queueId: 'q1' }];
context.S.music.youtubeNowPlaying = first;
context.youtubeNext(true);
assert.deepEqual(context.played, ['queued01'], 'Up Next queue has priority over the saved playlist');

console.log('PASS compact player keeps advanced controls hidden until expanded');
console.log('PASS local player controls reflect live playback state');
console.log('PASS YouTube controls expand on demand and support volume');
console.log('PASS unavailable YouTube links can advance automatically');
console.log('PASS YouTube saved links advance sequentially without a manual queue');
console.log('PASS Repeat Off, Repeat All, and Up Next ordering behave correctly');
