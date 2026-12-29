const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const MAX_ITEMS=300,MAX_BODY=512000;
// Cloudflare Workers may serve many requests from one isolate. Cache schema readiness
// so CREATE TABLE IF NOT EXISTS is not executed on every API request.
let schemaReady=null;
async function ensureSchema(db){
 if(!schemaReady){
  schemaReady=db.prepare("CREATE TABLE IF NOT EXISTS audit_results (workspace_id TEXT NOT NULL,url_key TEXT NOT NULL,item_json TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(workspace_id,url_key))").run().catch(error=>{schemaReady=null;throw error;});
 }
 await schemaReady;
}
function validItem(x){
 if(!x||typeof x!=="object"||typeof x.url!=="string"||x.url.length>2048)return false;
 try{const u=new URL(x.url);return (u.protocol==="http:"||u.protocol==="https:")&&typeof x.status==="string"&&x.status.length<=40;}catch{return false;}
}
export async function onRequestGet({request,env}){
 if(!env.DB)return json({error:"Cloudflare D1 binding DB is not configured."},503);
 const u=new URL(request.url),workspace=(u.searchParams.get("workspace")||"public").slice(0,64);
 try{
  await ensureSchema(env.DB);
  const r=await env.DB.prepare("SELECT item_json,updated_at FROM audit_results WHERE workspace_id=? ORDER BY updated_at DESC LIMIT 300").bind(workspace).all();
  return json({ok:true,workspace,items:(r.results||[]).map(x=>({...JSON.parse(x.item_json),cloudUpdatedAt:x.updated_at}))});
 }catch(e){return json({error:"D1 read failed: "+String(e.message||e)},500)}
}
export async function onRequestPost({request,env}){
 if(!env.DB)return json({error:"Cloudflare D1 binding DB is not configured."},503);
 const raw=await request.text();if(raw.length>MAX_BODY)return json({error:"Payload exceeds 512 KB."},413);
 let body;try{body=JSON.parse(raw)}catch{return json({error:"Invalid JSON body."},400)}
 const workspace=String(body.workspace||"public").slice(0,64),items=Array.isArray(body.items)?body.items:[];
 if(!items.length||items.length>MAX_ITEMS||!items.every(validItem))return json({error:"Expected 1–300 valid HTTP/HTTPS audit items."},400);
 const now=new Date().toISOString();
 try{
  await ensureSchema(env.DB);
  const statements=items.map(item=>env.DB.prepare("INSERT INTO audit_results(workspace_id,url_key,item_json,updated_at) VALUES(?,?,?,?) ON CONFLICT(workspace_id,url_key) DO UPDATE SET item_json=excluded.item_json,updated_at=excluded.updated_at").bind(workspace,item.url.toLowerCase(),JSON.stringify(item),now));
  await env.DB.batch(statements);
  return json({ok:true,saved:items.length,workspace,updatedAt:now});
 }catch(e){return json({error:"D1 write failed: "+String(e.message||e)},500)}
}
