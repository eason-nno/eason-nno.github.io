(async function () {
  'use strict';
// EASON shared sign-in. The only persistent value is an opaque, per-origin session handle.
function accounts(device, session, relay) {
  const key='eason.google.v1', identity='eason.site.device.v1';
  let frame, ready, started=false;
  const send=async(type,extra={})=>{
    if(!ready){
      frame=document.createElement('iframe');
      frame.hidden=true;
      frame.title='EASON 帳號驗證';
      ready=new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>{window.removeEventListener('message',accept);reject(Error());},20000);
        function accept(e){
          if(e.origin!==relay||e.source!==frame.contentWindow||e.data?.type!=='google-ready')return;
          window.removeEventListener('message',accept);clearTimeout(timeout);resolve();
        }
        window.addEventListener('message',accept);
      });
      frame.src=relay+'/site/atlas/gate?bridge=1';
      document.body.append(frame);
    }
    await ready;
    return new Promise((resolve,reject)=>{
      const id=crypto.randomUUID();
      const timeout=setTimeout(()=>{window.removeEventListener('message',reply);reject(Error());},19000);
      function reply(e){
        if(e.origin!==relay||e.source!==frame.contentWindow||e.data?.type!==type||e.data.id!==id)return;
        window.removeEventListener('message',reply);clearTimeout(timeout);
        if(e.data.result)resolve(e.data.result);else reject(Error());
      }
      window.addEventListener('message',reply);
      frame.contentWindow.postMessage({type,id,device,session,...extra},relay);
    });
  };
  const button=(title,fn)=>{
    const b=document.createElement('button');b.type='button';b.textContent=title;b.onclick=fn;return b;
  };
  function logout(){
    if(localStorage.getItem(key)!==device.slice(0,12)||document.getElementById('easonSignOut'))return;
    const b=button('登出',async()=>{
      b.disabled=true;
      try{await send('google-out');}
      catch{b.textContent='登出失敗，重試';b.disabled=false;return;}
      if(localStorage.getItem(identity)===device){
        localStorage.removeItem(identity);localStorage.removeItem(key);
      }
      location.reload();
    });
    b.id='easonSignOut';b.title='登出 EASON（兩站及所有裝置）';
    b.style.cssText='position:fixed;bottom:12px;right:12px;z-index:10000;width:auto;margin:0;padding:5px 10px;border-radius:8px;border:1px solid #7898;background:#163847;color:white;font:13px system-ui;cursor:pointer';
    document.body.append(b);
  }
  async function login(){
    if(started)return;
    started=true;
    const box=document.querySelector('main');
    box.removeAttribute('data-loading');
    const title=box.querySelector('h1'), detail=box.querySelector('p');
    title.textContent='登入 EASON';
    detail.textContent='使用已核准的 Google 帳號即可進入兩個網站。';
    box.querySelectorAll('button').forEach(el=>el.hidden=true);
    const row=document.createElement('div');row.style.marginTop='18px';box.append(row);
    const fail=()=>{detail.textContent='驗證未完成或已逾時，請重新登入。';row.replaceChildren(button('再試一次',()=>location.reload()));};
    try{
      // GSI verifies the HTTPS origin. Never send a page path or query to Google.
      document.querySelector('meta[name=referrer]').content='strict-origin';
      const {client,nonce}=await send('google-start');
      if(!client||!nonce)throw Error();
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.onload=resolve;script.onerror=reject;
        script.src='https://accounts.google.com/gsi/client';
        document.head.append(script);
      });
      google.accounts.id.initialize({client_id:client,nonce,auto_select:false,callback:async({credential})=>{
        try{
          detail.textContent='正在核對帳號權限…';
          const result=await send('google-login',{nonce,credential});
          if(!/^[a-f0-9]{64}$/.test(result.device))throw Error();
          localStorage.setItem(identity,result.device);
          localStorage.setItem(key,result.device.slice(0,12));
          location.reload();
        }catch{fail();}
      }});
      google.accounts.id.renderButton(row,{theme:'outline',size:'large',locale:'zh_TW',text:'signin_with'});
    }catch{fail();}
  }
  window.addEventListener('storage',e=>{
    if(e.key===identity&&e.newValue!==device)location.reload();
  });
  return {login,logout};
}

  const host = 'https://easonagents-share.pages.dev';
  const bridge = host + '/site-bridge/';
  const reportPath = /^\/reports\/[A-Za-z0-9_-]+\/report\.html$/;
  const path = location.pathname;
  const report = reportPath.test(path);
  const debate = path === '/debate' || path === '/debate.html';
  const asset = report ? path.slice(1) : debate ? 'debate.html' : 'index.html';
  const get = id => document.getElementById(id);
  const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2,'0')).join('');
  let account, device, session, active = false, busy = false, timer, popup, previous;
  const requestButton = get('request'), linkButton = get('link'), retryButton = get('retry');

  if (!['/', '/index.html', '/debate', '/debate.html'].includes(path) && !reportPath.test(path)) {
    show('找不到這個頁面','');
    const home = document.createElement('a');
    home.href = '/';
    home.textContent = '回到首頁';
    get('detail').replaceChildren(home);
    return;
  }

  function show(title, detail, buttons = []) {
    get('access').removeAttribute('data-loading');
    get('title').textContent = title;
    get('detail').textContent = detail;
    for (const button of [requestButton, linkButton, retryButton]) button.hidden = !buttons.includes(button);
  }
  function credential(storage, name) {
    let value = storage.getItem(name);
    if (!value || !/^[a-f0-9]{64}$/.test(value)) {
      value = hex(crypto.getRandomValues(new Uint8Array(32)));
      storage.setItem(name, value);
    }
    return value;
  }
  async function api(relative, method = 'GET') {
    return fetch(bridge+relative, {method, headers:{Authorization:'Bearer '+device,'X-Eason-Session':session},
      cache:'no-store', mode:'cors', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(15000)});
  }
  async function controlled() {
    const sw = navigator.serviceWorker;
    if (sw.controller && new URL(sw.controller.scriptURL).pathname === '/access-worker.js') return;
    await sw.register('/access-worker.js', {scope:'/', updateViaCache:'none'});
    await sw.ready;
    if (!sw.controller) {
      await new Promise((resolve,reject) => {
        function finish() { clearTimeout(limit); sw.removeEventListener('controllerchange', finish); resolve(); }
        const limit = setTimeout(() => { sw.removeEventListener('controllerchange', finish); reject(Error()); }, 8000);
        sw.addEventListener('controllerchange', finish);
        if (sw.controller) finish();
      });
    }
    if (new URL(sw.controller.scriptURL).pathname !== '/access-worker.js') throw Error();
  }
  async function openPrivatePage(page) {
    if (!report) await controlled();
    const result = page || await api('content/'+asset);
    if (result.status === 404) { show('找不到這份內容','請從研究報告頁重新選取。'); return; }
    if (!result.ok) throw Error();
    const html = await result.text();
    if (report) {
      const frame = document.createElement('iframe');
      frame.id = 'report-view'; frame.title = '研究報告';
      frame.setAttribute('sandbox','allow-modals');
      frame.referrerPolicy = 'no-referrer';
      const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";
      frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="'+policy+'">'+html;
      document.title = '研究報告 · easonAgents';
      document.body.replaceChildren(frame);
      return;
    }
    const doc = new DOMParser().parseFromString(html,'text/html');
    const scripts = Array.from(doc.querySelectorAll('script'));
    for (const script of scripts) script.remove();
    const gateStyle = document.querySelector('link[href="/access.css"]');
    document.title = doc.title || 'easonAgents';
    document.documentElement.dataset.siteAccess = 'private';
    for (const node of doc.head.querySelectorAll('meta[name],link,style')) document.head.appendChild(document.importNode(node,true));
    document.body.replaceChildren(...Array.from(doc.body.childNodes, node => document.importNode(node,true)));
    gateStyle?.remove();
    for (const original of scripts) {
      const script = document.createElement('script');
      if (original.src) {
        const url = new URL(original.getAttribute('src'), location.origin+'/');
        if (url.origin !== location.origin) throw Error();
        script.src = url.href;
        await new Promise((resolve,reject) => {
          script.onload = resolve; script.onerror = reject; document.body.appendChild(script);
        });
      } else if (debate) {
        script.textContent = original.textContent;
        document.body.appendChild(script);
      }
    }
  }
  function repeat(delay) {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!document.hidden) check(); else repeat(delay); }, delay);
  }
  async function accessStatus(visit = false) {
    const response = await api(visit ? 'access/status?visit=1' : 'access/status');
    if (!response.ok) throw Error();
    return (await response.json()).status;
  }
  async function enter() {
    if (debate) return {status: await accessStatus(true)};
    const page = await api('content/'+asset+'?entry=1');
    const type = page.headers.get('content-type') || '';
    if (page.ok && type.includes('eason-entry=allow')) return {status:'allow', page};
    if ((page.ok || page.status === 403) && type.startsWith('application/json')) {
      return {status:(await page.json()).status};
    }
    // Older installations support the same URL without the entry response.
    if (page.ok || page.status === 403 || page.status === 404) {
      return {status: await accessStatus(), page: page.ok ? page : null};
    }
    throw Error();
  }
  async function check(firstVisit = false) {
    if (busy || document.getElementById('googleLogin')) return;
    busy = true;
    try {
      const {status, page} = firstVisit ? await enter() : {status: await accessStatus()};
      if (status === 'allow' || status === 'once') {
        if (!active) { await openPrivatePage(page); active = true; }
        document.documentElement.style.visibility = '';
        account.logout();
        repeat(30000);
      } else if (active) {
        location.reload();
      } else {
        if (status === 'google') {
          clearTimeout(timer);
          get('actions').id='googleLogin';
          return account.login();
        }
        account.logout();
        const pending = status === 'pending', blocked = status === 'block';
        const denied = status === 'denied';
        requestButton.textContent = denied || status === 'expired' ? '重新申請訪問' : '申請訪問';
        show(pending ? '等待核准' : blocked ? '訪問已封鎖' : denied ? '本次申請已拒絕' : status === 'expired' ? '訪問已到期' : (document.getElementById('easonSignOut')?'帳號尚未獲准':'此裝置尚未獲准'),
          pending ? '申請已送出。核准後兩站都能使用，這個頁面會自動開啟。' : blocked ? '目前無法訪問 EASON。' :
          denied ? '如仍需要訪問，可以重新送出申請。' :
          status === 'seen' ? '網站已記錄本次來訪的公網 IP、瀏覽器及作業系統。送出申請後，管理者會收到通知。' :
          '網站訪問需要管理者核准。送出申請後，管理者會收到通知。',
          pending || blocked ? [] : [requestButton, ...(!document.getElementById('easonSignOut') && ['new', 'seen'].includes(status) ? [linkButton] : [])]);
        repeat(pending ? 5000 : 30000);
      }
      previous = status;
    } catch {
      if (!get('access') && !active) {
        const message = document.createElement('p');
        message.textContent = '網站元件載入中斷，請重新載入頁面。';
        const retry = document.createElement('button');
        retry.type = 'button'; retry.textContent = '重新載入'; retry.onclick = () => location.reload();
        document.body.replaceChildren(message, retry);
        return;
      }
      if (!active) show('暫時無法連線','請確認網路連線後重試。',[retryButton]);
      repeat(15000);
    } finally { busy = false; }
  }

  try {
    if (!('serviceWorker' in navigator) || !crypto.subtle) throw Error();
    const create = () => credential(localStorage,'eason.site.device.v1');
    device = navigator.locks ? await navigator.locks.request('eason.site.identity',create) : create();
    session = credential(sessionStorage,'eason.site.session.v1');
  } catch {
    show('瀏覽器無法儲存訪問權限','請允許此網站使用瀏覽器儲存空間，再重新整理。');
    return;
  }
  account=accounts(device,session,host);
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.source !== navigator.serviceWorker.controller ||
        new URL(event.source.scriptURL).pathname !== '/access-worker.js') return;
    if (event.data?.type === 'eason-visitor-credentials') event.ports[0]?.postMessage({device,session});
    if (event.data?.type === 'eason-access-recheck') check();
  });
  requestButton.onclick = async () => {
    requestButton.disabled = true;
    try {
      const result = await api('access/request','POST');
      if (!result.ok) throw Error();
      await check();
    } catch { get('detail').textContent = '目前無法送出申請，請稍後再試。'; }
    finally { requestButton.disabled = false; }
  };
  linkButton.onclick = () => {
    popup = window.open(host+'/site-link','eason-site-link','popup,width=440,height=490');
    if (!popup) get('detail').textContent = '請允許此網站開啟白名單確認視窗。';
  };
  window.addEventListener('message', async event => {
    if (!popup || event.source !== popup || event.origin !== host) return;
    if (event.data?.type === 'eason-site-link-ready' && ['new','seen'].includes(previous)) {
      const digest = hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(device))));
      popup?.postMessage({type:'eason-site-link-device',digest},host);
    }
    if (event.data?.type === 'eason-site-linked') { popup = null; check(); }
  });
  retryButton.onclick = () => check(!active);
  // Reports often open a new tab. Keep a single-visit grant with its original tab.
  document.addEventListener('click', event => {
    if (previous !== 'once' || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[target="_blank"][href]');
    if (!link) return;
    const url = new URL(link.href);
    if (url.origin === location.origin && reportPath.test(url.pathname)) {
      event.preventDefault();
      location.assign(url.href);
    }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  window.addEventListener('pagehide', () => { if (active) document.documentElement.style.visibility = 'hidden'; });
  window.addEventListener('pageshow', event => { if (event.persisted) check(); });
  await check(true);
})();
