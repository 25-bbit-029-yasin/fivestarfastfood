/* Opens the real POS (assets/pos) inside the Admin "Orders" tab / Staff Orders page. */
(function(){
  var C=window.FSW_CONFIG||{};
  function mount(host){
    if(host.dataset.mounted)return;
    host.dataset.mounted='1';
    var f=document.createElement('iframe');
    f.className='pos-frame';
    f.title='Orders';
    f.setAttribute('allow','clipboard-write');
    f.src=(C.homeUrl||'/')+(String(C.homeUrl||'/').indexOf('?')>-1?'&':'?')+'fsw_pos='+host.dataset.posRole;
    host.appendChild(f);
  }
  function tick(){
    document.querySelectorAll('.pos-frame-host').forEach(function(h){
      if(h.offsetParent!==null)mount(h);
    });
  }
  var st=document.createElement('style');
  st.textContent='.pos-embed-panel{padding:0!important;background:transparent!important;border:0!important;box-shadow:none!important}.pos-frame{display:block;width:100%;height:calc(100vh - 150px);min-height:560px;border:1px solid #e2e8f0;border-radius:12px;background:#f1f5f9}@media(max-width:700px){.pos-frame{height:calc(100vh - 110px)}}';
  document.head.appendChild(st);
  setInterval(tick,400);tick();
  window.addEventListener('message',function(e){
    var d=e.data||{};
    if(!d.fswPos)return;
    if(d.fswPos==='expired'){location.reload();return}
    if(d.fswPos==='close'){
      var b=document.getElementById('logout')||document.getElementById('staffLogout');
      if(b)b.click();
    }
  });
})();
