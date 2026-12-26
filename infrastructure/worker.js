// Cloudflare Pages Functions advanced mode. Copy to dist/_worker.js after build.
export default {
 async fetch(request, env) {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
  const origin = new URL(env.API_ORIGIN)
  if (origin.protocol !== 'https:') return new Response('HTTPS required',{status:503})
  origin.pathname = url.pathname
  origin.search = url.search
  const headers = new Headers()
  for(const name of ['authorization','content-type','x-tenant']){
   if(request.headers.has(name)) headers.set(name,request.headers.get(name))
  }
  return fetch(origin,{method:request.method,headers,body:request.body,redirect:'manual'})
 }
}
