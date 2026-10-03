(function(root,factory){const api=factory();if(typeof module==='object')module.exports=api;else root.RemotePreferences=api;})(globalThis,()=>{
const labels={up:'Up',down:'Down',left:'Left',right:'Right',select:'Select',menu:'Back',home:'Home',play_pause:'Play / Pause',volume_down:'Volume down',volume_up:'Volume up'};
const themes={
  midnight:{label:'Midnight',colors:{glowBlue:'#516aaf',glowPurple:'#613c7e',start:'#162334',middle:'#141a2b',end:'#171524'}},
  ocean:{label:'Ocean',colors:{glowBlue:'#287fb5',glowPurple:'#2d8a94',start:'#102a3b',middle:'#122333',end:'#10262c'}},
  forest:{label:'Forest',colors:{glowBlue:'#4e927c',glowPurple:'#6a8051',start:'#172e29',middle:'#142522',end:'#202819'}},
  sunset:{label:'Sunset',colors:{glowBlue:'#c27d59',glowPurple:'#9e527a',start:'#35241f',middle:'#2d1d2a',end:'#241c30'}},
  graphite:{label:'Graphite',colors:{glowBlue:'#727c8e',glowPurple:'#686b79',start:'#272c34',middle:'#20242c',end:'#1c1e26'}}
};
const defaults={shortcuts:{up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',select:'Enter',menu:'Escape',home:'H',play_pause:'Space',volume_down:'-',volume_up:'='},theme:'midnight'};
function normalize(value){const result=JSON.parse(JSON.stringify(defaults));const used=new Set();for(const command of Object.keys(labels)){const key=value?.shortcuts?.[command]??defaults.shortcuts[command];if(typeof key!=='string'||! /^(?:(?:Ctrl|Alt|Meta|Shift)\+)*(?:ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Enter|Escape|Space|Tab|Backspace|[A-Z0-9=\-])$/.test(key)||used.has(key))throw new Error('Use a unique shortcut for every control.');used.add(key);result.shortcuts[command]=key;}const theme=value?.theme??defaults.theme;if(!Object.hasOwn(themes,theme))throw new Error('Choose one of the available themes.');result.theme=theme;return result;}
function fromEvent(e){let key=e.key===' '?'Space':e.key.length===1?e.key.toUpperCase():e.key;if(['Control','Alt','Meta','Shift'].includes(key))return null;return [e.ctrlKey?'Ctrl':null,e.altKey?'Alt':null,e.metaKey?'Meta':null,e.shiftKey?'Shift':null,key].filter(Boolean).join('+');}
function match(e,prefs){if(e.repeat)return null;const key=fromEvent(e);return Object.keys(labels).find(c=>prefs.shortcuts[c]===key)||null;}
function display(key){return key.replace(/Ctrl/g,'⌃').replace(/Alt/g,'⌥').replace(/Meta/g,'⌘').replace(/Shift/g,'⇧').replace(/ArrowUp/g,'↑').replace(/ArrowDown/g,'↓').replace(/ArrowLeft/g,'←').replace(/ArrowRight/g,'→').replace(/\+/g,' ');}
return {defaults,themes,labels,normalize,fromEvent,match,display};
});
