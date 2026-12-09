import html from './page.mjs';

const mirr = 'https://www.mirra.my';
const mcp = mirr + '/api/mcp';
const callback = '/mirr/callback';
const secure = '; Path=/; Secure; HttpOnly; SameSite=Lax';
const names = {flow:'__Host-mirr-flow', token:'__Host-mirr-token'};
const headers = {'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const reply = (data, status=200) => Response.json(data, {status,headers});
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const cookie = (name,value,maxAge) => name+'='+encodeURIComponent(value)+secure+'; Max-Age='+maxAge;
function readCookie(req,name) {
  const pair = (req.headers.get('cookie') || '').split(/;\s*/).find(part=>part.startsWith(name+'='));
  return pair ? decodeURIComponent(pair.slice(name.length+1)) : '';
}
function redirect(location,cookies=[]) {
  const h = new Headers({...headers,Location:location});
  for (const value of cookies) h.append('Set-Cookie',value);
  return new Response(null,{status:303,headers:h});
}
async function begin(url,env) {
  const uri = url.origin + callback;
  const client_id = env.MIRR_CLIENT_ID;
  if (!client_id) return reply({error:'미르 앱 ID가 설정되지 않았습니다.'},503);
  const verifier = random(), state = random();
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const query = new URLSearchParams({client_id,redirect_uri:uri,response_type:'code',state,scope:'shorts',code_challenge:challenge,code_challenge_method:'S256',resource:mcp});
  const response = reply({authorize:mirr+'/api/oauth/mcp/authorize?'+query});
  response.headers.append('Set-Cookie',cookie(names.flow,JSON.stringify({state,verifier,client_id}),600));
  return response;
}
async function complete(req,url) {
  const clear = cookie(names.flow,'',0);
  if (url.searchParams.has('error')) return redirect('/?mirr=denied',[clear]);
  const flow = JSON.parse(readCookie(req,names.flow)||'null');
  const code = url.searchParams.get('code');
  if (!flow || !code || flow.state !== url.searchParams.get('state')) return redirect('/?mirr=expired',[clear]);
  const params = new URLSearchParams({grant_type:'authorization_code',client_id:flow.client_id,code,redirect_uri:url.origin+callback,code_verifier:flow.verifier,resource:mcp});
  const response = await fetch(mirr+'/api/oauth/mcp/token',{method:'POST',body:params,redirect:'error',signal:AbortSignal.timeout(15000)});
  if (!response.ok) {console.warn('Mirr token exchange HTTP status',response.status);return redirect('/?mirr=token',[clear]);}
  const token = await response.json();
  if (typeof token.access_token !== 'string' || token.access_token.length > 3700) {console.warn('Mirr token missing or exceeds cookie limit',typeof token.access_token,token.access_token?.length);return redirect('/?mirr=token',[clear]);}
  return redirect('/?mirr=connected',[clear,cookie(names.token,token.access_token,Math.min(Number(token.expires_in)||3600,86400))]);
}
async function rpc(token, method, params, connection, id=1) {
  const h = {'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+token};
  if (connection.session) h['MCP-Session-Id']=connection.session;
  if (connection.version) h['MCP-Protocol-Version']=connection.version;
  const body = {jsonrpc:'2.0',method,params};
  if (id !== null) body.id = id;
  const res = await fetch(mcp,{method:'POST',headers:h,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(100000)});
  if (!res.ok) throw Object.assign(new Error('미르 응답 코드 '+res.status),{status:res.status});
  connection.session = res.headers.get('MCP-Session-Id') || connection.session;
  if (id === null) {await res.body?.cancel();return null;}
  let result;
  if (res.headers.get('content-type')?.includes('text/event-stream')) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    try {
      while (!result) {
        const {value,done} = await reader.read();
        if (done) break;
        buffer += value;
        if (buffer.length > 4000000) throw new Error('미르 응답이 너무 큽니다.');
        let split;
        while ((split = /\r?\n\r?\n/.exec(buffer))) {
          const event = buffer.slice(0,split.index);
          buffer = buffer.slice(split.index+split[0].length);
          const data = event.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
          if (!data) continue;
          const item = JSON.parse(data);
          if (item.id === id) {result = item;break;}
        }
      }
    } finally {await reader.cancel();}
  } else result = await res.json();
  if (!result || result.error) throw new Error(result?.error?.message || '미르 응답을 읽을 수 없습니다.');
  return result.result;
}
async function listTools(token,connection) {
  const init = await rpc(token,'initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'jingumdari-shorts',version:'1.1.0'}},connection);
  connection.version = init.protocolVersion;
  await rpc(token,'notifications/initialized',{},connection,null);
  let cursor, shortlist=[];
  for (let page=0;page<8;page++) {
    const result = await rpc(token,'tools/list',cursor?{cursor}:{},connection,2);
    shortlist.push(...(result.tools||[]).filter(tool=>/^shorts_[a-z0-9_]+$/.test(tool.name)));
    cursor=result.nextCursor;
    if (!cursor) break;
  }
  return shortlist;
}
async function app(req,env) {
  const url = new URL(req.url);
  if (req.method === 'GET' && url.pathname === callback) {
    try {return await complete(req,url);} catch (error) {console.warn('Mirr token exchange exception',error.name,String(error.message).split('?')[0].slice(0,180));return redirect('/?mirr=token',[cookie(names.flow,'',0)]);}
  }
  if (req.method === 'GET' && url.pathname === '/') return new Response(html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
  if (req.method !== 'POST' || req.headers.get('origin') !== url.origin) return reply({error:'허용되지 않는 요청입니다.'},403);
  if (url.pathname === '/mirr/connect') {
    try {return await begin(url,env);} catch {return reply({error:'미르에서 앱 등록을 완료하지 못했습니다. 잠시 뒤 다시 시도해 주세요.'},502);}
  }
  if (url.pathname === '/mirr/logout') {
    const response = reply({disconnected:true});
    for (const name of Object.values(names)) response.headers.append('Set-Cookie',cookie(name,'',0));
    return response;
  }
  if (!['/mirr/tools','/mirr/run'].includes(url.pathname)) return reply({error:'경로를 찾을 수 없습니다.'},404);
  const token = readCookie(req,names.token);
  if (!token) return reply({error:'미르 계정을 연결해 주세요.'},401);
  try {
    const connection = {};
    if (url.pathname === '/mirr/tools') return reply({tools:await listTools(token,connection)});
    const body = await req.text();
    if (body.length > 50000) return reply({error:'입력 내용이 너무 깁니다.'},413);
    const input = JSON.parse(body);
    if (!input || !input.args || typeof input.args !== 'object' || Array.isArray(input.args)) return reply({error:'영상 생성 입력을 확인해 주세요.'},400);
    const tools = await listTools(token,connection);
    if (!tools.some(tool=>tool.name === input.name)) return reply({error:'사용할 수 없는 쇼츠 기능입니다.'},400);
    const result = await rpc(token,'tools/call',{name:input.name,arguments:input.args},connection,3);
    return reply({result},result?.isError?422:200);
  } catch (error) {
    if (error.status === 401) {
      const response = reply({error:'미르 로그인이 만료되었습니다. 다시 연결해 주세요.'},401);
      response.headers.append('Set-Cookie',cookie(names.token,'',0));
      return response;
    }
    return reply({error:error.name==='TimeoutError'?'미르 응답 시간이 지났습니다. 새 요청을 보내기 전에 미르에서 생성 상태를 확인해 주세요.':(error.message || '미르 요청에 실패했습니다.')},502);
  }
}
export default {fetch:app};
