(function(root,factory){const api=factory();if(typeof module==='object')module.exports=api;else root.RemotePreferences=api;})(globalThis,()=>{
const labels={up:'Up',down:'Down',left:'Left',right:'Right',select:'Select',menu:'Back',home:'Home',play_pause:'Play / Pause',volume_down:'Volume down',volume_up:'Volume up',power:'Power'};
const themes={
  midnight:{label:'Midnight',colors:{shell:'#2f3c6e',key:'#0f1426',accent:'#94b4ff'}},
  ocean:{label:'Ocean',colors:{shell:'#1b566e',key:'#08202b',accent:'#76d6ea'}},
  forest:{label:'Forest',colors:{shell:'#2c5a47',key:'#0b1f18',accent:'#9be0b4'}},
  sunset:{label:'Sunset',colors:{shell:'#87473b',key:'#27110e',accent:'#ffb78c'}},
  graphite:{label:'Graphite',colors:{shell:'#4a4e57',key:'#141519',accent:'#dfe4ee'}}
};
const defaults={shortcuts:{up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',select:'Enter',menu:'Escape',home:'H',play_pause:'Space',volume_down:'-',volume_up:'=',power:'P'},theme:'midnight'};
function normalize(value){const result=JSON.parse(JSON.stringify(defaults));const used=new Set();for(const command of Object.keys(labels)){let key=value?.shortcuts?.[command]??defaults.shortcuts[command];
  // Settings saved before the power button existed may already use P.
  if(command==='power'&&!value?.shortcuts?.power&&used.has(key))key='Shift+P';
  if(typeof key!=='string'||! /^(?:(?:Ctrl|Alt|Meta|Shift)\+)*(?:ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Enter|Escape|Space|Tab|Backspace|[A-Z0-9=\-])$/.test(key)||used.has(key))throw new Error('Use a unique shortcut for every control.');used.add(key);result.shortcuts[command]=key;}const theme=value?.theme??defaults.theme;if(!Object.hasOwn(themes,theme))throw new Error('Choose one of the available themes.');result.theme=theme;return result;}
function fromEvent(e){let key=e.key===' '?'Space':e.key.length===1?e.key.toUpperCase():e.key;if(['Control','Alt','Meta','Shift'].includes(key))return null;return [e.ctrlKey?'Ctrl':null,e.altKey?'Alt':null,e.metaKey?'Meta':null,e.shiftKey?'Shift':null,key].filter(Boolean).join('+');}
function match(e,prefs){if(e.repeat)return null;const key=fromEvent(e);return Object.keys(labels).find(c=>prefs.shortcuts[c]===key)||null;}
function display(key){return key.replace(/Ctrl/g,'⌃').replace(/Alt/g,'⌥').replace(/Meta/g,'⌘').replace(/Shift/g,'⇧').replace(/ArrowUp/g,'↑').replace(/ArrowDown/g,'↓').replace(/ArrowLeft/g,'←').replace(/ArrowRight/g,'→').replace(/Enter/g,'return').replace(/Escape/g,'esc').replace(/Backspace/g,'delete').replace(/Space/g,'space').replace(/Tab/g,'tab').replace(/\+/g,' ');}
return {defaults,themes,labels,normalize,fromEvent,match,display};
});
