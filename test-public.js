'use strict';
const {spawnSync}=require('child_process'),path=require('path'),fs=require('fs');
const checks=[['test-session.js'],['test-red-recovery.js'],['test-personal-controls.js'],['bridge.js','selftest'],['commands.js','selftest'],['extended-control.js'],['faction-control.js','selftest'],['request-cache.js','selftest'],['bridge-ops.js','selftest'],['trade-policy.js','selftest'],['game-chat.js','selftest'],['mission-auto.js','selftest'],['dedicated-search-test.js'],['mission-scheduler-test.js'],['sealed-delivery-test.js'],['difficulty-test.js'],['loaded-sunwatch-test.js'],['fleet-doctrine.js'],['fleet-doctrine-test.js']];
for(const a of checks){const r=spawnSync(process.execPath,a,{cwd:__dirname,stdio:'inherit',timeout:30000});if(r.status!==0)process.exit(r.status||1)}
for(const a of [['personal-trade-monitor.py','--selftest'],['income-report.py','--selftest']]){const r=spawnSync(process.env.GALAXY_PYTHON||'python',['-B',...a],{cwd:__dirname,stdio:'inherit',timeout:30000});if(r.status!==0)process.exit(r.status||1)}
console.log('Public offline test suite passed.');
