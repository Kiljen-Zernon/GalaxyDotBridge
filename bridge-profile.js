'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const profiles=Object.freeze({
 full:Object.freeze({name:'full',inventoryMs:10000,tradeMs:15000,economyMs:30000,searchMs:30000,rosterMs:60000,scale:1,missions:true,chat:true,factionMonitor:true}),
 lite:Object.freeze({name:'lite',inventoryMs:15000,tradeMs:15000,economyMs:15000,searchMs:15000,rosterMs:30000,scale:0.5,missions:false,chat:false,factionMonitor:false})
});
function read(base){try{const n=JSON.parse(fs.readFileSync(path.join(base,'bridge-profile.json'),'utf8')).mode;return Object.hasOwn(profiles,n)?profiles[n]:profiles.full}catch{return profiles.full}}
function set(base,mode){if(!Object.hasOwn(profiles,mode))throw Error('Expected full or lite');const f=path.join(base,'bridge-profile.json'),t=f+'.'+crypto.randomUUID()+'.tmp';try{fs.writeFileSync(t,JSON.stringify({mode}),{flag:'wx'});fs.renameSync(t,f)}finally{if(fs.existsSync(t))fs.unlinkSync(t)}return profiles[mode]}
module.exports={profiles,read,set};
