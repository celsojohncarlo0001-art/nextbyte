'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

const renderSource = html.slice(html.indexOf('function nbCaptureRenderScroll()'), html.indexOf('function miniPlayerHtml()'));
assert.ok(renderSource.includes('var preservedScroll=previousRenderRoute===renderRouteKey?nbCaptureRenderScroll():null;'), 'scroll is captured only for same-view rerenders');
assert.ok(renderSource.includes('node.scrollTop=item.top'));
assert.ok(renderSource.includes('node.scrollLeft=item.left'));
assert.ok(renderSource.includes('render._lastRoute=renderRouteKey'));
assert.ok(renderSource.includes('requestAnimationFrame(function(){nbRestoreRenderScroll(preservedScroll);})'), 'scroll restoration runs after the replacement DOM is rendered');
assert.ok(renderSource.includes('if(preservedScroll)'), 'new-route navigation does not restore the previous route scroll position');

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
