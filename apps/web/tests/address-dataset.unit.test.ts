import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { handleAddressRegions } from '../lib/addresses/http.ts';

test('Emsifa snapshot checksum, coverage and hierarchy are consistent',async()=>{
  const root=new URL('../../../db/data/indonesia/',import.meta.url);
  const raw=await readFile(new URL('regions.json',root));
  const meta=JSON.parse(await readFile(new URL('sources.json',root),'utf8'));
  assert.equal(createHash('sha256').update(raw).digest('hex'),meta.sha256);
  const rows=JSON.parse(raw.toString()) as [string,string,string,string,string,string,string,string,string[]][];
  const codes=new Set<string>(),provinces=new Set<string>(),regencies=new Set<string>(),districts=new Set<string>(),postalCodes=new Set<string>();
  let missing=0;
  for(const row of rows){
    assert.equal(row.length,9);const [code,village,district,districtName,regency,regencyName,province,provinceName,postcodes]=row;
    assert.match(code,/^\d{2}\.\d{2}\.\d{2}\.\d{4}$/);
    assert.equal(code.slice(0,8),district);assert.equal(district.slice(0,5),regency);assert.equal(regency.slice(0,2),province);
    assert.ok([village,districtName,regencyName,provinceName].every(name=>typeof name==='string'&&name.trim().length>0));
    assert.ok(!codes.has(code));codes.add(code);provinces.add(province);regencies.add(regency);districts.add(district);
    if(!postcodes.length)missing++;
    for(const postcode of postcodes){assert.match(postcode,/^[1-9]\d{4}$/);postalCodes.add(postcode);}
  }
  assert.deepEqual({villages:codes.size,provinces:provinces.size,regencies:regencies.size,districts:districts.size,postalCodes:postalCodes.size,withoutPostalCode:missing},meta.coverage);
  assert.equal(meta.sources[0].repository,'https://github.com/emsifa/api-wilayah-indonesia');
  assert.match(meta.sources[0].commit,/^[a-f0-9]{40}$/);
  const index=await readFile(new URL(meta.sources[0].sourceIndex,root));
  assert.equal(createHash('sha256').update(index).digest('hex'),meta.sources[0].sourceIndexSha256);
  assert.ok(rows.filter(row=>row[1].toLowerCase().includes('blimbi')).length>1);
});

test('geographic lookup rejects malformed requests and fails closed without runtime',async()=>{
  const unavailable=()=>{throw new Error('private configuration must not leak');};
  for(const query of ['', '?query=ab','?query=abc&query=def','?query=abc&owner=1','?query='+ 'a'.repeat(101)]){
    assert.equal((await handleAddressRegions(new Request('https://example.test/v1/address-regions'+query),unavailable)).status,400);
  }
  assert.equal((await handleAddressRegions(new Request('https://example.test/v1/address-regions',{method:'POST'}),unavailable)).status,405);
  const response=await handleAddressRegions(new Request('https://example.test/v1/address-regions?query=blimbi'),unavailable);
  assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'UNAVAILABLE'});
});
