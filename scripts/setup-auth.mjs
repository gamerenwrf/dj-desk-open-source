// Run only on an owner's local machine; never commit the generated secret file.
import { randomBytes, createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const password=randomBytes(32).toString('base64url');
const verifier=createHash('sha256').update(password).digest('hex');
const secret=randomBytes(32).toString('hex');
try {
  writeFileSync(new URL('../.dev.vars',import.meta.url),
    'DJ_PASSWORD_SHA256='+verifier+'\nDJ_SESSION_SECRET='+secret+'\n',
    {mode:0o600,flag:'wx'});
  console.log('Save this random owner access token in your password manager. It is not stored in the secret file:\n'+password);
  console.log('Created .dev.vars (ignored by Git). Do not share it. No existing file was overwritten.');
} catch(error) {
  console.error(error.code==='EEXIST'?'Secret file already exists. Nothing overwritten.':'Could not create secret file.');
  process.exitCode=1;
}
