// Cloudflare Workers ES module. Set ALLOWED_ORIGIN to your actual GitHub Pages origin.
const hosts = new Set(['barcode-list.ru','national-catalog.ru','nk.crpt.ru','www.eapteka.ru','grls.rosminzdrav.ru',new URL('https://национальный-каталог.рф').hostname]);
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const cors = {'Access-Control-Allow-Origin':env.ALLOWED_ORIGIN||'https://phsquad.github.io','Vary':'Origin','Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
    const reply = (s,t) => new Response(t,{status:s,headers:{...cors,'Content-Type':'text/plain; charset=utf-8'}});
    if (origin !== cors['Access-Control-Allow-Origin']) return reply(403,'Origin denied');
    if (request.method==='OPTIONS') return reply(204,null);
    if (request.method!=='GET') return reply(405,'GET only');
    let target;
    try { target=new URL(new URL(request.url).searchParams.get('url')); } catch { return reply(400,'Invalid URL'); }
    if(target.protocol!=='https:'||target.username||target.password||target.port||!hosts.has(target.hostname))return reply(403,'Host denied');
    const barcode=target.hostname==='barcode-list.ru'&&target.pathname===new URL('https://barcode-list.ru/barcode/RU/Поиск.htm').pathname&&/^\d{8,14}$/.test(target.searchParams.get('barcode')||'')&&[...target.searchParams.keys()].every(k=>k==='barcode');
    const card=['national-catalog.ru','nk.crpt.ru',new URL('https://национальный-каталог.рф').hostname].includes(target.hostname)&&/^\/product\/\d{8,14}(?:-[a-zA-Z0-9-]+)?\/?$/.test(target.pathname)&&!target.search;
    const pharmacy=target.hostname==='www.eapteka.ru'&&/^\/goods\/id\d+\/?$/.test(target.pathname)&&!target.search;
    const grls=target.hostname==='grls.rosminzdrav.ru'&&/^\/Grls_View(?:_v2)?\.aspx$/i.test(target.pathname)&&[...target.searchParams.keys()].every(k=>['routingGuid','id','t'].includes(k))&&target.search.length<120;
    if(!barcode&&!card&&!pharmacy&&!grls)return reply(403,'Path denied');
    try {
      const res=await fetch(target.href,{redirect:'manual',signal:AbortSignal.timeout(6000),headers:{Accept:'text/html,application/ld+json'}});
      if(res.status>=300&&res.status<400)return reply(502,'Redirect blocked');
      if(!res.ok)return reply(res.status,'Upstream error');
      const reader=res.body.getReader(), chunks=[];let size=0;
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2000000){await reader.cancel();return reply(413,'Too large');}chunks.push(value);}
      return new Response(new Blob(chunks),{headers:{...cors,'Content-Type':'text/plain; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
    }catch{return reply(502,'Upstream unavailable');}
  }
};
