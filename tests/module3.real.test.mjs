// Acceptance tests. Fails (not skips) if the actual reader bundle or fixture manifest is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { inspectAccessDatabase, readAccessTable } from '../js/services/access_wasm_driver.js';
const asBuffer = b => b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
const normalize = value => value instanceof Date ? value.toISOString() : value instanceof Uint8Array ? '0x'+Array.from(value,b=>b.toString(16).padStart(2,'0')).join('') : typeof value === 'bigint' ? String(value) : value;
const manifestPath = process.env.ACCESS_FIXTURES;
test('Acceptance: реальный локальный бандл, независимые эталонные данные Jet3 / Jet4 / ACE', async t => {
    assert(existsSync(new URL('../js/vendor/access_reader.bundle.js',import.meta.url)), 'Сначала соберите локальный Access reader (см. README_MODULE3.md)');
    assert(manifestPath,'Укажите ACCESS_FIXTURES — JSON с независимо известными числами строк и значениями');
    const path=resolve(manifestPath); const manifest=JSON.parse(readFileSync(path,'utf8'));
    assert(Array.isArray(manifest)&&manifest.length>=3);
    const versions=new Set(manifest.filter(f=>!f.errorCode).map(f=>f.version));
    assert(versions.has(0)&&versions.has(1)&&[...versions].some(v=>v>=2&&v<=6),'Нужны реальные Jet 3, Jet 4 и ACE');
    for (const fixture of manifest) await t.test(fixture.file,async()=>{
        const bytes=readFileSync(resolve(dirname(path),fixture.file)), buffer=asBuffer(bytes);
        const original=Buffer.from(bytes);
        if(fixture.errorCode) {await assert.rejects(inspectAccessDatabase(buffer),{code:fixture.errorCode});return;}
        const info=await inspectAccessDatabase(buffer);assert.equal(info.version,fixture.version);
        const expected=Object.entries(fixture.tables);assert(expected.length,'Нужен независимый список таблиц');
        assert.deepEqual(info.tables.map(t=>t.name).sort(),expected.map(([name])=>name).sort());
        for(const [name,expect] of expected){
            const table=info.tables.find(t=>t.name===name);assert.equal(table.rowCount,expect.rowCount);assert.deepEqual(table.columns.map(c=>c.name),expect.columns);
            if(expect.unsupported){assert(table.error);await assert.rejects(readAccessTable(buffer,name));continue;}
            assert(!table.error,table.error);const rows=await readAccessTable(buffer,name);assert.equal(rows.length,expect.rowCount);
            assert(Array.isArray(expect.samples),'samples обязателен (для пустой таблицы допустим [])');
            if(rows.length)assert(expect.samples.length,'Для непустой таблицы задайте проверяемые значения');
            for(const sample of expect.samples){
                // Match by expected fields, not storage order unless index is provided.
                const match=r=>r&&Object.entries(sample.values).every(([key,v])=>Object.hasOwn(r,key)&&Object.is(normalize(r[key]),v));
                assert(sample.index===undefined?rows.some(match):match(rows[sample.index]),`Не совпали значения ${name}: ${JSON.stringify(sample)}`);
            }
        }
        assert.deepEqual(Buffer.from(buffer),original,'Изменены входные байты');
    });
});
