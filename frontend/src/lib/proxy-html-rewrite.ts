import { SHARE_ACTIVE_COOKIE } from "./share-launch";

/**
 * Rewrite proxied HTML/JS so ordinary Vite SPAs work under /p/<slug>/.
 *
 * Publy publishes apps at /p/<slug>/… while the container (and the SPA)
 * still believe they are mounted at /. The browser address bar must keep
 * the public prefix; the application must not see it.
 *
 * - Prefix root-absolute asset URLs so /assets/* is fetched under /p/<slug>/
 * - Inject <base href="/p/<slug>/"> for relative URLs and Vue Router
 * - Fence history.pushState/replaceState so navigations stay under /p/<slug>/
 * - Seed history.state.masked so React Router 7 matches /dashboard instead
 *   of /p/<slug>/dashboard (Chrome ignores Location.prototype.pathname patches)
 * - Try pathname virtualization; only hide <base> from querySelector if that
 *   patch actually works, so Vue Router does not double-apply the prefix
 * - Drop crossorigin on same-origin assets (avoids opaque CORS CSS failures)
 * - Prefix same-origin fetch/XHR (and loopback API hosts) under /p/<slug>/
 *   so axios/fetch `/api/...` calls reach the deployed container
 * - Rewrite Location/Refresh headers and HTML form actions so server redirects
 *   and classic form POSTs cannot escape /p/<slug>/
 * - Intercept location.assign/replace/href for JS navigations
 */

export function publicBasePath(shareSlug: string): string {
  return `/p/${encodeURIComponent(shareSlug.toLowerCase())}`;
}

/** Map a public URL path (/p/<slug>/dashboard) to the app path (/dashboard). */
export function toAppPath(pathname: string, basePath: string): string {
  if (pathname === basePath || pathname === `${basePath}/`) return "/";
  if (pathname.startsWith(`${basePath}/`)) {
    return pathname.slice(basePath.length) || "/";
  }
  return pathname;
}

/**
 * Map an SPA history URL to the public path the browser address bar needs.
 * Relative URLs are left unchanged (the browser resolves them).
 * Absolute URLs on another origin are left unchanged.
 */
export function toPublicPath(
  url: string,
  basePath: string,
  origin?: string,
): string {
  if (url.includes("://")) {
    try {
      const parsed = new URL(url);
      if (!origin || parsed.origin !== origin) return url;
      const rest = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      const prefixed = toPublicPath(rest, basePath, origin);
      return `${parsed.origin}${prefixed}`;
    } catch {
      return url;
    }
  }

  if (!url.startsWith("/")) return url;
  if (
    url === basePath ||
    url.startsWith(`${basePath}/`) ||
    url.startsWith(`${basePath}?`) ||
    url.startsWith(`${basePath}#`)
  ) {
    return url;
  }
  return url === "/" ? `${basePath}/` : `${basePath}${url}`;
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host === "::1"
  );
}

/**
 * Rewrite an upstream Location (or similar) header so the browser stays under
 * /p/<slug>/…. Leaves external and already-prefixed URLs alone.
 */
export function rewriteLocationHeader(
  location: string,
  shareSlug: string,
  publicOrigin?: string,
): string {
  const trimmed = location.trim();
  if (!trimmed) return location;
  if (/^(mailto:|tel:|data:|javascript:)/i.test(trimmed)) return location;

  const basePath = publicBasePath(shareSlug);
  const origin = publicOrigin?.replace(/\/$/, "");

  if (trimmed.includes("://")) {
    try {
      const parsed = new URL(trimmed);
      const rest = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      if (isLoopbackHostname(parsed.hostname)) {
        const path = toPublicPath(rest.startsWith("/") ? rest : `/${rest}`, basePath);
        return origin ? `${origin}${path}` : path;
      }
      if (origin && parsed.origin === origin) {
        return `${parsed.origin}${toPublicPath(rest, basePath)}`;
      }
      return location;
    } catch {
      return location;
    }
  }

  return toPublicPath(trimmed, basePath);
}

/** Rewrite `Refresh: 0;url=/login` style headers. */
export function rewriteRefreshHeader(
  refresh: string,
  shareSlug: string,
  publicOrigin?: string,
): string {
  return refresh.replace(
    /(url\s*=\s*)([^;]+)/i,
    (_match, prefix: string, rawUrl: string) => {
      const cleaned = rawUrl.trim().replace(/^['"]|['"]$/g, "");
      const rewritten = rewriteLocationHeader(cleaned, shareSlug, publicOrigin);
      return `${prefix}${rewritten}`;
    },
  );
}

/**
 * Apply public-path Location/Refresh rewrites onto proxied response headers.
 */
export function applyPublicPathResponseHeaders(
  headers: Headers,
  shareSlug: string,
  publicOrigin?: string,
): Headers {
  const location = headers.get("location");
  if (location) {
    headers.set(
      "location",
      rewriteLocationHeader(location, shareSlug, publicOrigin),
    );
  }
  const refresh = headers.get("refresh");
  if (refresh) {
    headers.set(
      "refresh",
      rewriteRefreshHeader(refresh, shareSlug, publicOrigin),
    );
  }
  return headers;
}

export function rewriteHtmlForPublicPath(html: string, shareSlug: string): string {
  const slug = shareSlug.toLowerCase();
  const basePath = publicBasePath(slug);
  const base = `${basePath}/`;

  let next = html;

  const headInject = `<script>${buildBootScript(basePath)}</script><base href="${base}">`;
  if (/<head[^>]*>/i.test(next)) {
    next = next.replace(/<head([^>]*)>/i, `<head$1>${headInject}`);
  } else {
    next = `<head>${headInject}</head>${next}`;
  }

  next = next.replace(
    /\b(src|href|poster|action)=(["'])\/(?!\/|p\/)/gi,
    (_match, attr: string, quote: string) => `${attr}=${quote}${base}`,
  );

  // Meta refresh: 0;url=/login
  next = next.replace(
    /(<meta\b[^>]*http-equiv=["']?refresh["']?[^>]*content=["'])([^"']+)(["'])/gi,
    (_match, pre: string, content: string, post: string) =>
      `${pre}${rewriteRefreshHeader(content, slug)}${post}`,
  );

  // Same-origin module/style tags: crossorigin can make browsers refuse CSS/JS
  // when the upstream preview server omits CORS headers.
  next = next.replace(
    /(<link\b[^>]*\brel=["']stylesheet["'][^>]*)\scrossorigin(?:=["'][^"']*["'])?/gi,
    "$1",
  );
  next = next.replace(
    /(<script\b[^>]*\btype=["']module["'][^>]*)\scrossorigin(?:=["'][^"']*["'])?/gi,
    "$1",
  );

  return next;
}

export function buildBootScript(basePath: string): string {
  // Keep in sync with toAppPath / toPublicPath. Runs before the app's modules.
  return `(function(){
var BASE=${JSON.stringify(basePath)};
function httpishOrigin(x){
  var p=x.protocol==="ws:"?"http:":x.protocol==="wss:"?"https:":x.protocol;
  var host=x.host||(x.hostname+(x.port?":"+x.port:""));
  return p+"//"+host;
}
function samePageHost(x){
  try{return httpishOrigin(x)===httpishOrigin(new URL(location.href));}catch(e){return false;}
}
function under(u){
  if(u==null||typeof u!=="string")return u;
  if(u.indexOf("://")!==-1){
    try{var x=new URL(u,location.href);if(!samePageHost(x))return u;u=x.pathname+x.search+x.hash;}catch(e){return u;}
  }
  if(u.charAt(0)!=="/")return u;
  if(u===BASE||u.indexOf(BASE+"/")===0||u.indexOf(BASE+"?")===0||u.indexOf(BASE+"#")===0)return u;
  return BASE+(u==="/"? "/":u);
}
function isLoopbackHost(host){
  if(!host)return false;
  var h=String(host).toLowerCase();
  return h==="localhost"||h==="127.0.0.1"||h==="0.0.0.0"||h==="[::1]"||h==="::1";
}
function underRequest(u){
  if(u==null||typeof u!=="string")return u;
  try{
    if(u.indexOf("://")!==-1){
      var x=new URL(u,location.href);
      if(samePageHost(x)){
        return x.protocol+"//"+x.host+under(x.pathname+x.search+x.hash);
      }
      if(isLoopbackHost(x.hostname)){
        var loopPath=x.pathname+x.search+x.hash;
        if(loopPath.charAt(0)!=="/")loopPath="/"+loopPath;
        return location.protocol+"//"+location.host+under(loopPath);
      }
      return u;
    }
    if(u.charAt(0)==="/")return under(u);
  }catch(e){}
  return u;
}
function appPath(p){
  if(p===BASE||p===BASE+"/")return "/";
  if(p.indexOf(BASE+"/")===0)return p.slice(BASE.length)||"/";
  return p;
}
function virtualFromUrl(u){
  if(u==null||typeof u!=="string"||u==="")return null;
  var path=u;
  if(path.indexOf("://")!==-1){
    try{var x=new URL(u,location.href);if(x.origin!==location.origin)return null;path=x.pathname+x.search+x.hash;}catch(e){return null;}
  }
  if(path.charAt(0)!=="/")return null;
  var hash="",search="",pathname=path,h=pathname.indexOf("#"),q;
  if(h>=0){hash=pathname.slice(h);pathname=pathname.slice(0,h);}
  q=pathname.indexOf("?");
  if(q>=0){search=pathname.slice(q);pathname=pathname.slice(0,q);}
  return {pathname:appPath(pathname),search:search,hash:hash};
}
function wrapState(s,u){
  var next=(s&&typeof s==="object")?Object.assign({},s):(s==null?{}:{usr:s});
  var virtual=virtualFromUrl(u);
  if(virtual)next.masked=virtual;
  else if(!next.masked)next.masked={pathname:appPath(location.pathname),search:location.search,hash:location.hash};
  return next;
}
try{
  var initial=location.pathname;
  var seeded={pathname:appPath(initial),search:location.search,hash:location.hash};
  var seedUrl=initial===BASE?BASE+"/"+location.search+location.hash:location.pathname+location.search+location.hash;
  history.replaceState(Object.assign({},history.state,{masked:seeded}),"",seedUrl);
}catch(e){}
var push=history.pushState.bind(history),repl=history.replaceState.bind(history);
history.pushState=function(s,t,u){return push(wrapState(s,arguments.length>2?u:undefined),t,arguments.length>2?under(u):u);};
history.replaceState=function(s,t,u){return repl(wrapState(s,arguments.length>2?u:undefined),t,arguments.length>2?under(u):u);};
var patchOk=false;
try{
  var desc=Object.getOwnPropertyDescriptor(Location.prototype,"pathname");
  if(desc&&desc.get){
    Object.defineProperty(Location.prototype,"pathname",{configurable:true,enumerable:true,get:function(){return appPath(desc.get.call(this));}});
    patchOk=location.pathname.indexOf(BASE)!==0;
  }
}catch(e){}
if(patchOk){
  try{
    var qs=Document.prototype.querySelector;
    Document.prototype.querySelector=function(sel){if(sel==="base"||sel==="BASE")return null;return qs.apply(this,arguments);};
  }catch(e){}
}
document.addEventListener("click",function(ev){
  if(ev.defaultPrevented||ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;
  var n=ev.target;
  var a=n&&n.closest?n.closest("a"):null;
  if(!a||a.target&&a.target!==""&&a.target!=="_self"||a.hasAttribute("download"))return;
  var raw=a.getAttribute("href");
  if(!raw||raw.charAt(0)==="#"||/^(mailto:|javascript:|tel:)/i.test(raw))return;
  try{
    var url=new URL(a.href);
    if(url.origin!==location.origin)return;
    var next=under(url.pathname+url.search+url.hash);
    if(next)a.setAttribute("href",next);
  }catch(e){}
},true);
document.addEventListener("submit",function(ev){
  var form=ev.target;
  if(!form||form.tagName!=="FORM")return;
  var action=form.getAttribute("action");
  if(action==null||action==="")return;
  if(/^(mailto:|javascript:|tel:)/i.test(action))return;
  try{
    if(action.indexOf("://")!==-1){
      var abs=new URL(action,location.href);
      if(samePageHost(abs)||isLoopbackHost(abs.hostname)){
        form.setAttribute("action",underRequest(action));
      }
      return;
    }
    if(action.charAt(0)==="/") form.setAttribute("action",under(action));
  }catch(e){}
},true);
try{
  try{
    var activeSlug=BASE.indexOf("/p/")===0?BASE.slice(3):"";
    if(activeSlug)document.cookie=${JSON.stringify(SHARE_ACTIVE_COOKIE)}+"="+encodeURIComponent(activeSlug)+"; Path=/; Max-Age=28800; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"");
  }catch(e){}
  var g=typeof window!=="undefined"?window:typeof globalThis!=="undefined"?globalThis:null;
  try{
    if(g&&g.location){
      var locAssign=g.location.assign.bind(g.location);
      var locReplace=g.location.replace.bind(g.location);
      g.location.assign=function(u){return locAssign(underRequest(String(u)));};
      g.location.replace=function(u){return locReplace(underRequest(String(u)));};
      var hrefDesc=Object.getOwnPropertyDescriptor(Location.prototype,"href");
      if(hrefDesc&&hrefDesc.set){
        Object.defineProperty(Location.prototype,"href",{
          configurable:true,
          enumerable:true,
          get:hrefDesc.get?function(){return hrefDesc.get.call(this);}:function(){return String(g.location);},
          set:function(v){return hrefDesc.set.call(this,underRequest(String(v)));}
        });
      }
    }
  }catch(e){}
  if(g&&typeof g.WebSocket==="function"){
    var NativeWS=g.WebSocket;
    function WrappedWS(url,protocols){
      var next=url;
      try{
        var parsed=new URL(String(url),location.href);
        if(samePageHost(parsed)||isLoopbackHost(parsed.hostname)){
          next=underRequest(String(url));
        }
      }catch(e){}
      return protocols!==undefined?new NativeWS(next,protocols):new NativeWS(next);
    }
    WrappedWS.prototype=NativeWS.prototype;
    try{Object.setPrototypeOf(WrappedWS,NativeWS);}catch(e){}
    WrappedWS.CONNECTING=NativeWS.CONNECTING;
    WrappedWS.OPEN=NativeWS.OPEN;
    WrappedWS.CLOSING=NativeWS.CLOSING;
    WrappedWS.CLOSED=NativeWS.CLOSED;
    g.WebSocket=WrappedWS;
  }
  if(g&&typeof g.fetch==="function"){
    var nativeFetch=g.fetch.bind(g);
    g.fetch=function(input,init){
      try{
        if(typeof input==="string") input=underRequest(input);
        else if(input&&typeof Request!=="undefined"&&input instanceof Request){
          var rewritten=underRequest(input.url);
          if(rewritten!==input.url) input=new Request(rewritten,input);
        }
      }catch(e){}
      return nativeFetch(input,init);
    };
  }
  if(g&&g.XMLHttpRequest&&g.XMLHttpRequest.prototype){
    var xo=g.XMLHttpRequest.prototype.open;
    g.XMLHttpRequest.prototype.open=function(method,url){
      if(typeof url==="string") arguments[1]=underRequest(url);
      return xo.apply(this,arguments);
    };
  }
}catch(e){}
})();`;
}

export function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  return contentType.toLowerCase().includes("text/html");
}

export function isJavaScriptContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const value = contentType.toLowerCase();
  return (
    value.includes("javascript") ||
    value.includes("ecmascript") ||
    value.includes("text/js")
  );
}

export function rewriteJsAssetPaths(source: string, shareSlug: string): string {
  const prefix = publicBasePath(shareSlug);
  return source.replace(/(["'`])\/assets\//g, `$1${prefix}/assets/`);
}
