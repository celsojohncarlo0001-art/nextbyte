(function(){
'use strict';
if(window.__NB_NOTES_MOBILE_LAYOUT__)return;
window.__NB_NOTES_MOBILE_LAYOUT__=true;
var style=document.createElement('style');
style.id='nb-notes-mobile-layout-styles';
style.textContent=`
.nb-notes-page-header{gap:10px;min-width:0}
.nb-notes-menu-trigger{width:42px;height:42px;flex:0 0 42px;border:1px solid var(--border);border-radius:13px;background:var(--card);color:var(--fg);display:inline-flex;align-items:center;justify-content:center;font-size:21px;line-height:1}
.nb-notes-layout{position:relative;min-width:0;min-height:0;flex:1}
.nb-notes-drawer{min-width:0;transition:transform .22s ease,width .22s ease}
.nb-notes-drawer-head{display:none}
.nb-notes-overlay{display:none}
.nb-notes-layout.nb-notes-menu-open .nb-notes-overlay{display:block}
.nb-notes-layout.nb-notes-menu-closed .nb-notes-drawer{width:0;min-width:0;overflow:hidden;border:0}
.nb-notes-layout.nb-notes-menu-closed .nb-notes-drawer>*{visibility:hidden}
.nb-notes-layout .split-main{min-width:0;flex:1}
.nb-notes-layout .split-main textarea#noteEditor{box-sizing:border-box;width:100%;max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65}
@media(max-width:700px){
 .nb-notes-page-header{padding:10px 14px;min-height:64px}
 .nb-notes-layout{overflow:visible}
 .nb-notes-layout .nb-notes-drawer{position:fixed;left:0;top:calc(env(safe-area-inset-top,0px) + 76px);bottom:calc(env(safe-area-inset-bottom,0px) + 78px);width:min(86vw,340px);max-width:340px;min-width:0;z-index:10031;transform:translateX(-105%);visibility:hidden;display:flex;flex-direction:column;background:var(--card);border:1px solid var(--border);border-left:0;border-radius:0 20px 20px 0;box-shadow:0 18px 55px rgba(15,23,42,.24);overflow:hidden}
 .nb-notes-layout.nb-notes-menu-open .nb-notes-drawer{transform:translateX(0);visibility:visible}
 .nb-notes-layout.nb-notes-menu-closed .nb-notes-drawer{width:min(86vw,340px);border:1px solid var(--border);border-left:0}
 .nb-notes-layout .nb-notes-drawer>*{visibility:visible}
 .nb-notes-drawer-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 14px 10px;border-bottom:1px solid var(--border);font-weight:700}
 .nb-notes-drawer-close{width:36px;height:36px;border:1px solid var(--border);border-radius:11px;background:var(--bg);color:var(--fg);font-size:20px}
 .nb-notes-overlay{display:none;position:fixed;inset:76px 0 calc(env(safe-area-inset-bottom,0px) + 78px);z-index:10030;background:rgba(2,6,23,.42);backdrop-filter:blur(1px)}
 .nb-notes-layout.nb-notes-menu-open .nb-notes-overlay{display:block}
 .nb-notes-layout .split-main{width:100%;max-width:100%;min-width:0}
 .nb-notes-layout .split-main>.hdr{min-height:60px;padding:12px 14px;gap:10px}
 .nb-notes-layout .split-main>div[style*="overflow-y:auto"]{min-width:0;max-width:100%;padding:12px!important;overflow-x:hidden}
 .nb-notes-layout .split-main textarea#noteEditor{width:100%;min-height:48vh;flex:1 0 48vh;font-size:15px!important;padding:15px!important;border-radius:16px;resize:vertical}
 .nb-notes-layout .split-main .f.g2{max-width:100%;gap:8px}
 .nb-notes-layout .split-main select.input{max-width:100%;min-width:0;flex:1 1 125px}
 .nb-notes-layout .split-main .f.g1.wrapf{gap:7px;flex-wrap:wrap}
 .nb-notes-layout .split-main .f.g1.wrapf .tag{min-height:34px;padding:7px 11px}
 .nb-notes-layout .split-main .f.g2.wrapf .swatch{width:34px!important;height:34px!important;flex:0 0 34px}
}
@media(min-width:701px){
 .nb-notes-menu-trigger{display:inline-flex}
 .nb-notes-layout.nb-notes-menu-open .nb-notes-overlay{display:none}
 .nb-notes-layout.nb-notes-menu-closed .nb-notes-drawer{width:0;flex-basis:0}
}
@media(prefers-reduced-motion:reduce){.nb-notes-drawer{transition:none}}
`;
document.head.appendChild(style);
function getLayout(){return document.querySelector('.nb-notes-layout');}
window.nbNotesToggleMenu=function(){
 var layout=getLayout();if(!layout)return;
 var open=!layout.classList.contains('nb-notes-menu-open');
 layout.classList.toggle('nb-notes-menu-open',open);
 layout.classList.toggle('nb-notes-menu-closed',!open);
 var b=layout.querySelector('.nb-notes-menu-trigger');
 if(b)b.setAttribute('aria-expanded',open?'true':'false');
};
window.nbNotesCloseMenu=function(){
 var layout=getLayout();if(!layout)return;
 layout.classList.remove('nb-notes-menu-open');
 layout.classList.add('nb-notes-menu-closed');
 var b=layout.querySelector('.nb-notes-menu-trigger');
 if(b)b.setAttribute('aria-expanded','false');
};
var originalNotes=window.vNotes;
if(typeof originalNotes==='function'){
 window.vNotes=function(){
  var html=originalNotes.apply(this,arguments);
  html=html.replace('<div class="hdr"><div class="grow"><h1 class="txl semi">Notes</h1>',
   '<div class="hdr nb-notes-page-header"><button type="button" class="nb-notes-menu-trigger" aria-label="Open notes menu" aria-controls="nbNotesDrawer" aria-expanded="false" onclick="nbNotesToggleMenu()">☰</button><div class="grow"><h1 class="txl semi">Notes</h1>');
  var mobile=!!(window.matchMedia&&window.matchMedia('(max-width: 700px)').matches);
  var initialMenuClass=mobile?' nb-notes-menu-closed':'';
  html=html.replace('<div class="split"><div class="split-rail">',
   '<div class="split nb-notes-layout'+initialMenuClass+'"><button type="button" class="nb-notes-overlay" aria-label="Close notes menu" onclick="nbNotesCloseMenu()"></button><div class="split-rail nb-notes-drawer" id="nbNotesDrawer"><div class="nb-notes-drawer-head"><span>Your notes</span><button type="button" class="nb-notes-drawer-close" aria-label="Close notes menu" onclick="nbNotesCloseMenu()">×</button></div>');
  html=html.replace(/onclick="selectNote\(([^"]+)\)"/g,'onclick="selectNote($1);nbNotesCloseMenu()"');
  html=html.replace('<div style="flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:12px">',
   '<div class="nb-notes-editor-body" style="flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:12px">');
  return html;
 };
}
document.addEventListener('keydown',function(e){if(e.key==='Escape')window.nbNotesCloseMenu();});
})();
