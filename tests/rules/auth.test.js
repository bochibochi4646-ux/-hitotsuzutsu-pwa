import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import * as auth from 'firebase/auth';
import {SyncEngine} from '../../sync/engine.js';
test('Auth emulator: registration, separate UIDs, logout, login and password reset SDK calls',async()=>{
  assert.ok(process.env.FIREBASE_AUTH_EMULATOR_HOST,'Auth emulator is required; never run this against production');
  const projectId='demo-hitotsuzutsu',stamp=crypto.randomUUID(),appA=initializeApp({projectId,apiKey:'emulator-only'},'auth-a-'+stamp),appB=initializeApp({projectId,apiKey:'emulator-only'},'auth-b-'+stamp);
  const a=auth.initializeAuth(appA,{persistence:auth.inMemoryPersistence}),b=auth.initializeAuth(appB,{persistence:auth.inMemoryPersistence});
  for(const instance of [a,b])auth.connectAuthEmulator(instance,'http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST,{disableWarnings:true});
  const e=new SyncEngine();e.f=auth;e.auth=a;
  const emailA=`a-${stamp}@example.test`,emailB=`b-${stamp}@example.test`,password=crypto.randomUUID()+'Aa9!';
  try{
    await e.authAction('register',emailA,password);const uidA=a.currentUser.uid;
    await auth.createUserWithEmailAndPassword(b,emailB,password);assert.notEqual(b.currentUser.uid,uidA);
    await e.authAction('logout');assert.equal(a.currentUser,null);
    await e.authAction('login',emailA,password);assert.equal(a.currentUser.uid,uidA);
    await e.authAction('reset',emailA);
    await assert.rejects(e.authAction('login',emailA,password+'incorrect'));
  }finally{await Promise.all([deleteApp(appA),deleteApp(appB)]);}
});
