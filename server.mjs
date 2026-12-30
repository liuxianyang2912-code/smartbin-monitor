import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.dirname(fileURLToPath(import.meta.url));
const port=Number(process.env.PORT||3000);
const ids=['bin01','bin02'];
const fields=['dist','pct','vbat','rssi','err','smoke','lidClosed','latitude','longitude','gpsValid'];
const mode=process.env.DATA_MODE==='onenet'?'onenet':'demo';
const started=Date.now();
const demoBase=[{dist:83,pct:36,vbat:4020,rssi:-65,err:0,smoke:0,lidClosed:1,latitude:0,longitude:0,gpsValid:0},{dist:38,pct:86,vbat:3890,rssi:-69,err:0,smoke:0,lidClosed:1,latitude:0,longitude:0,gpsValid:0}];
function demoHistory(id,field,hours){
 const i=ids.indexOf(id), n=Math.min(96,Math.max(12,Math.round(hours*4)));
 return Array.from({length:n},(_,j)=>{
  const f=j/(n-1), last=demoBase[i][field];
  const value=field==='pct'?Math.round(Math.max(0,last-(1-f)*(i?53:29)+Math.sin(j*.8)*(1-f)*2)):
    field==='vbat'?Math.round(last+(1-f)*65):last;
  return {time:started-(n-1-j)*900000,value};
 });
}
async function queryOneNet(action,params){
 const base=process.env.ONENET_APPLICATION_URL;
 const project=process.env.ONENET_PROJECT_ID, product=process.env.ONENET_PRODUCT_ID, token=process.env.ONENET_AUTHORIZATION;
 if(!base||!project||!product||!token) throw Error('OneNET 配置不完整');
 const url=new URL(base);
 for(const [k,v] of Object.entries({action,version:'1',project_id:project,product_id:product,...params})) url.searchParams.set(k,String(v));
 const response=await fetch(url,{headers:{Authorization:token},signal:AbortSignal.timeout(12000)});
 if(!response.ok) throw Error('OneNET 查询失败');
 const body=await response.json();
 if(!body.success) throw Error('OneNET 查询未成功');
 return body.data?.list||[];
}
function number(v){try {let x=typeof v==='string'?JSON.parse(v):v; if(typeof x==='object'&&x!==null)x=x.value; if(x===true)return 1;if(x===false)return 0;return x===null||x===undefined||x===''?null:Number.isFinite(Number(x))?Number(x):null;}catch{return null;}}
async function devices(){
 if(mode==='demo') return ids.map((id,i)=>({id,...demoBase[i],time:Date.now()-i*80000}));
 return Promise.all(ids.map(async id=>{
  const list=await queryOneNet('QueryDeviceProperty',{device_name:id});
  const d={id,time:null};
  for(const f of fields)d[f]=null;
  for(const row of list){if(fields.includes(row.identifier)){d[row.identifier]=number(row.value);const t=Number(row.time);if(Number.isFinite(t))d.time=Math.max(d.time||0,t);}}
  return d;
 }));
}
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
http.createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(req.method!=='GET') return json(res,405,{error:'请求方式不支持'});
  if(u.pathname==='/api/devices') return json(res,200,{mode,devices:await devices()});
  if(u.pathname==='/api/history'){
   const id=u.searchParams.get('device'),field=u.searchParams.get('field')||'pct';
   const hours=Math.min(168,Math.max(1,Number(u.searchParams.get('hours'))||24));
   if(!ids.includes(id)||!['pct','vbat'].includes(field))return json(res,400,{error:'参数无效'});
   let points;
   if(mode==='demo') points=demoHistory(id,field,hours);
   else {const end=Date.now(); const rows=await queryOneNet('QueryDevicePropertyHistory',{device_name:id,identifier:field,start_time:end-hours*3600000,end_time:end,sort:2,limit:100});points=rows.map(r=>({time:Number(r.time),value:number(r.value)})).filter(p=>Number.isFinite(p.time)&&p.value!==null).sort((a,b)=>a.time-b.time);}
   return json(res,200,{mode,points});
  }
  const name={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/style.css':'style.css'}[u.pathname];
  if(!name)return json(res,404,{error:'未找到'});
  const content=await readFile(path.join(root,'web',name));res.writeHead(200,{'Content-Type':types[path.extname(name)]});res.end(content);
 }catch{json(res,503,{error:'数据服务暂不可用，请检查服务配置或稍后重试。'});}
}).listen(port,'0.0.0.0',()=>console.log('SmartBin: http://localhost:'+port+' ('+mode+')'));
