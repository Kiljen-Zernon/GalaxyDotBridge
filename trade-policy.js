'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const valid=new Set(['only','hybrid','mission-only']);
function setup(base){
 const file=path.join(base,'trade-policy.json');
 function snapshot(){try{const p=JSON.parse(fs.readFileSync(file,'utf8'));return Object.fromEntries(Object.entries(p).filter(([k,v])=>/^\d+$/.test(k)&&valid.has(v)))}catch{return {}}}
 function mode(id,pol=snapshot()){return pol[id]||'only';}
 function set(id,value){if(!Number.isSafeInteger(id)||id<=0||!valid.has(value))throw Error('Invalid trade mode');const p=snapshot();p[id]=value;const t=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(t,JSON.stringify(p),{flag:'wx'});fs.renameSync(t,file);return value;}
 return {snapshot,mode,set};
}
function selftest(){const os=require('os'),d=fs.mkdtempSync(path.join(os.tmpdir(),'galaxy-trade-policy-')),p=setup(d);assert.equal(p.mode(1),'only');p.set(1,'hybrid');assert.equal(setup(d).mode(1),'hybrid');p.set(1,'only');assert.equal(p.mode(1),'only');assert.throws(()=>p.set(1,'invalid'));assert.equal(p.mode(2),'only');console.log('5 trade policy checks passed')}
module.exports={setup,selftest};if(require.main===module)selftest();
