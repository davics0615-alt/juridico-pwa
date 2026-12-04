import { webcrypto } from 'node:crypto';

const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const privateKey = await webcrypto.subtle.exportKey('pkcs8', pair.privateKey);
const publicKey = await webcrypto.subtle.exportKey('raw', pair.publicKey);
const b64u = bytes => Buffer.from(bytes).toString('base64url');
console.log(`VAPID_PUBLIC_KEY=${b64u(publicKey)}`);
console.log(`VAPID_PRIVATE_KEY=${b64u(privateKey)}`);
