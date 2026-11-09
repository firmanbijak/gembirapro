import assert from 'node:assert/strict';
import test from 'node:test';
import { AddressError,formatAddress,validateAddressDetails,type AddressDetails } from '../lib/addresses/service.ts';
import { validateShippingRecipient } from '../lib/registration/shipping.ts';

const manual:AddressDetails={street:'Jalan fixture',houseNumber:'1',rt:'001',rw:'002',village:'Desa fixture',district:'Kecamatan fixture',regency:'Kota fixture',province:'Provinsi fixture',postalCode:'12345',regionCode:null,districtCode:null,regencyCode:null,provinceCode:null};
test('address fallback preserves provided postcode, rejects hierarchy claims, and never guesses official codes',()=>{
  const value=validateAddressDetails(manual);assert.ok(Object.isFrozen(value));assert.equal(value.postalCode,'12345');
  for(const invalid of [{...manual,postalCode:''},{...manual,postalCode:'1234'},{...manual,rt:'x'},
    {...manual,provinceCode:'11'},{...manual,regionCode:'11.01.01.2001'},
    {...manual,regionCode:'11.01.01.2001',districtCode:'11.01.02',regencyCode:'11.01',provinceCode:'11'},
    {...manual,source:'official'},{...manual,street:'\0'},null])assert.throws(()=>validateAddressDetails(invalid),AddressError);
});
test('one registration address is canonicalized into a frozen shipping snapshot',()=>{
  const recipient=validateShippingRecipient({name:'Calon fixture',phone:'08000000000',address:'Another untrusted string',addressDetails:manual});
  assert.equal(recipient.address,formatAddress(manual));assert.equal(recipient.addressDetails?.street,manual.street);
  assert.ok(Object.isFrozen(recipient.addressDetails));
});
