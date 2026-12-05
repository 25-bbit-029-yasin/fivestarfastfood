/* Five Star WP bridge: sends the site's /api/... calls to the WordPress plugin API (with fallback + PUT/DELETE/PATCH override). */
(function(){
var C=window.FSW_CONFIG||{},orig=window.fetch.bind(window);
function fixUrl(u){var T=C.themeUrl||'',m=u.match(/(?:^|\/)assets\/(menu|uploads|images)\/([^\/?#]+)$/)||u.match(/^(?:https?:\/\/[^\/]+)?\/(uploads)\/(\d{10,}-[\w.-]+)$/);return m?T+'/assets/'+m[1]+'/'+m[2]:u}
function fixAll(o){if(typeof o==='string')return fixUrl(o);if(Array.isArray(o))return o.map(fixAll);if(o&&typeof o==='object'){var r={};for(var k in o)r[k]=fixAll(o[k]);return r}return o}

function fixUrl(s){var t=(C.themeUrl||'').replace(/\/$/,'');if(!t||typeof s!=='string')return s;var m=s.match(/(?:^|\/)assets\/(menu|uploads)\/([^\/?#]+)$/);if(m)return t+'/assets/'+m[1]+'/'+m[2];m=s.match(/^\/uploads\/([^\/?#]+)$/);if(m)return t+'/assets/uploads/'+m[1];return s}
function fixAll(o){if(Array.isArray(o)){for(var i=0;i<o.length;i++)o[i]=fixAll(o[i]);return o}if(o&&typeof o==='object'){for(var k in o)o[k]=fixAll(o[k]);return o}return fixUrl(o)}

async function chunkedUpload(file,hdr){var id=Array.from(crypto.getRandomValues(new Uint8Array(12))).map(function(x){return ('0'+x.toString(16)).slice(-2)}).join('');var size=3*1024*1024,total=Math.ceil(file.size/size),last=null;
 for(var i=0;i<total;i++){var fd=new FormData();fd.append('uploadId',id);fd.append('index',i);fd.append('total',total);fd.append('name',file.name);fd.append('chunk',file.slice(i*size,(i+1)*size),'chunk.bin');
  var r=null;for(var t=0;t<3&&!r;t++){try{var x=await window.fetch('/api/admin/upload-chunk',{method:'POST',body:fd});if(x.ok||x.status<500){r=x}}catch(e){}}
  if(!r)return new Response(JSON.stringify({error:'Upload failed while sending part '+(i+1)+' of '+total+'. Check your connection and try again.'}),{status:502,headers:{'Content-Type':'application/json'}});
  if(!r.ok)return r;last=r}
 return last}
function trim(s){return String(s||'').replace(/\/$/,'')}
async function tryCall(url,opt){try{var r=await orig(url,opt),t=await r.text();var html=/^\s*</.test(t);if(html){var k=t.indexOf('{"');if(k>-1){try{JSON.parse(t.slice(k));t=t.slice(k);html=false}catch(e){}}}return {r:r,t:t,html:html}}catch(e){return {err:e}}}
function sleep(ms){return new Promise(function(r){setTimeout(r,ms)})}
window.fetch=async function(input,opt){
 opt=Object.assign({credentials:'same-origin'},opt||{});
 var url=typeof input==='string'?input:'';
 if(!/^\/api\//.test(url))return orig(input,opt);
 var rest=url.replace(/^\/api\//,''),qi=rest.indexOf('?'),path=qi<0?rest:rest.slice(0,qi),qs=qi<0?'':rest.slice(qi+1);
 var m=String(opt.method||'GET').toUpperCase();
 if(path==='admin/upload'&&m==='POST'&&opt.body instanceof FormData){var fl=opt.body.get('file');if(fl&&fl.size>3500000)return chunkedUpload(fl)}
 if(m==='PUT'||m==='DELETE'){qs+=(qs?'&':'')+'fsw_method='+m;opt.method='POST'}
 else if(m==='PATCH'){qs+=(qs?'&':'')+'fsw_method=PUT';opt.method='POST'}
 var primary=trim(C.apiRoot||'/api')+'/'+path+(qs?'?'+qs:'');
 var fb=(C.apiFallback||'/index.php?fsw_api=')+path+(qs?'&'+qs:'');
 var ajax=(C.ajaxUrl||'/wp-admin/admin-ajax.php')+'?action=fsw_api&fsw_api='+encodeURIComponent(path)+(qs?'&'+qs:'');
 var tries=[primary,fb,ajax],res=null,sizeOk=!(opt.body&&opt.body instanceof FormData);
 for(var n=0;n<5;n++){
  res=await tryCall(tries[n%3],opt);
  if(!res.err&&!res.html)break;
  if(!res.err&&res.r&&res.r.status===401)break;
  await sleep(350*(n+1));
 }
 if(res.err)throw res.err;
 if(res.html)return new Response(JSON.stringify({error:'Server returned an HTML page instead of JSON (HTTP '+res.r.status+') for '+path+'. Server said: '+res.t.replace(/<[^>]*>/g,' ').replace(/\\s+/g,' ').trim().slice(0,250)+'. Check Settings > Permalinks > Save.'}),{status:502,headers:{'Content-Type':'application/json'}});
 var out=res.t;try{if(/^(public|admin\/(orders|account))/.test(path)||path==='public'){out=JSON.stringify(fixAll(JSON.parse(res.t)))}}catch(e){}
 return new Response(out,{status:res.r.status,headers:{'Content-Type':'application/json'}});
};
})();

/* v154: errors never replace/close the page; nav height var for the ad popup */
(function(){
  function toast(m){try{var t=document.createElement('div');t.setAttribute('role','alert');t.style.cssText='position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99999;background:#b42318;color:#fff;padding:10px 16px;border-radius:10px;font:600 14px/1.4 system-ui,sans-serif;max-width:90vw;box-shadow:0 8px 24px rgba(0,0,0,.3)';t.textContent=m;document.body.appendChild(t);setTimeout(function(){t.remove()},6000)}catch(e){}}
  window.addEventListener('unhandledrejection',function(e){var r=e.reason;if(r&&/upload|server|HTTP|JSON|Network|Failed to fetch/i.test(String(r.message||r))){e.preventDefault();toast(String(r.message||r).slice(0,220))}});
  function nav(){if(document.body&&document.body.classList.contains('ad-popup-open'))return;var h=document.querySelector('header.header');if(!h)return;var r=h.getBoundingClientRect();document.documentElement.style.setProperty('--fs-nav-h',Math.ceil(Math.max(r.bottom,h.offsetHeight))+'px')}
  window.addEventListener('resize',nav);window.addEventListener('load',nav);document.addEventListener('DOMContentLoaded',nav);setInterval(nav,400);
})();
