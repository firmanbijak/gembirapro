import assert from 'node:assert/strict';
import test from 'node:test';
import { registrationEmailWarning } from '../lib/registration/email.ts';

test('registration Email accepts complete provider-independent addresses',()=>{
  for(const value of ['nama@gmail.com','nama+tag@outlook.com','Nama@perusahaan.co.id','a_b@example.test'])assert.equal(registrationEmailWarning(value),'');
});
test('registration Email rejects incomplete or malformed input with a clear warning',()=>{
  for(const value of ['', 'nama','nama@gmail','@gmail.com','nama@@gmail.com','nama @gmail.com','nama@gmail..com','.nama@gmail.com','nama..lain@gmail.com','nama@-gmail.com','nama@gmail.com ', 'a'.repeat(65)+'@gmail.com'])assert.ok(registrationEmailWarning(value));
});
