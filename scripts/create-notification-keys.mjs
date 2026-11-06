import {mkdir,writeFile} from 'node:fs/promises';
const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const privateJwk=await crypto.subtle.exportKey('jwk',pair.privateKey),publicRaw=await crypto.subtle.exportKey('raw',pair.publicKey);
await mkdir('.secrets',{recursive:true,mode:0o700});
await writeFile('.secrets/notifications-vapid.json',JSON.stringify({VAPID_PUBLIC_KEY:Buffer.from(publicRaw).toString('base64url'),VAPID_PRIVATE_KEY:privateJwk.d},null,2)+'\n',{mode:0o600,flag:'wx'});
console.log('Created protected notification keys. Values were not printed. Existing keys are never overwritten.');
