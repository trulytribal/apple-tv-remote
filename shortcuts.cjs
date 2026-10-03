const bindings = [
  {command:'play_pause', label:'Play / Pause', accelerator:'Control+Alt+Command+Space', display:'⌃⌥⌘ Space'},
  {command:'menu', label:'Back', accelerator:'Control+Alt+Command+Left', display:'⌃⌥⌘ ←'},
  {command:'home', label:'Home', accelerator:'Control+Alt+Command+H', display:'⌃⌥⌘ H'},
  {command:'volume_down', label:'Volume down', accelerator:'Control+Alt+Command+Down', display:'⌃⌥⌘ ↓'},
  {command:'volume_up', label:'Volume up', accelerator:'Control+Alt+Command+Up', display:'⌃⌥⌘ ↑'}
];
function registerShortcuts(globalShortcut, dispatch) {
  return bindings.map(binding => {
    let registered=false;
    try {registered=globalShortcut.register(binding.accelerator, () => dispatch(binding.command)) && globalShortcut.isRegistered(binding.accelerator);} catch {}
    return {...binding, registered};
  });
}
module.exports={bindings,registerShortcuts};
