/** Build a larger offline seed from a legally obtained registry CSV, not a synthetic generator.
 * Usage: node tools/build_ru_catalog.mjs input.csv output.js [limit=150] [mapping.json]
 * Run inside the installed PharmaGate repository (ES modules, Node 22+). */
import {readFile,writeFile} from 'node:fs/promises';
import {basename,resolve} from 'node:path';
import {readCatalogFile} from '../js/services/scanner_catalog.js';
import {registryMapping,registryProducts} from '../js/domain/scanner_registry.js';
import {productKeys} from '../js/domain/scanner_engine.js';
import {RU_PHARMA_CATALOG,RU_UNCONFIRMED,RU_BASE_SOURCE,CRPT_REGISTRY_URL} from '../js/data/ru_pharma_catalog.js';
const [input,output,limitArg='150',mappingFile]=process.argv.slice(2);
if(!input||!output||!input.toLowerCase().endsWith('.csv'))throw Error('Usage: node tools/build_ru_catalog.mjs input.csv output.js [150] [mapping.json]');
if(resolve(input)===resolve(output)||resolve(output)===resolve('js/data/ru_pharma_catalog.js'))throw Error('Choose a separate output file; review before replacing seed');
const limit=Number(limitArg);if(!Number.isSafeInteger(limit)||limit<RU_PHARMA_CATALOG.length||limit>100000)throw Error('Invalid limit');
const raw=await readCatalogFile(new File([await readFile(input)],basename(input)));
const headers=Object.keys(raw[0]),mapping=mappingFile?JSON.parse(await readFile(mappingFile,'utf8')):registryMapping(headers);
if(!Object.values(mapping).some(x=>x==='NAME'||x==='TRADE')||!Object.values(mapping).some(x=>x==='GTIN'||x==='EAN13'))throw Error('Map name and GTIN/EAN columns explicitly: '+JSON.stringify(headers));
const seed=[...RU_PHARMA_CATALOG],seen=new Set(seed.flatMap(productKeys)),reported=new Set(Object.keys(RU_UNCONFIRMED).map(x=>'g:'+x.padStart(14,'0')));
let skipped=0;for(const p of registryProducts(raw,mapping)){if(seed.length>=limit)break;const keys=productKeys(p);if(!keys.length||keys.some(k=>seen.has(k)||reported.has(k))){skipped++;continue;}for(const k of keys)seen.add(k);seed.push({...p,catalogSource:RU_BASE_SOURCE,REFERENCE:`Импортированный файл: ${basename(input)}`,registryOnly:false});}
if(seed.length<limit)throw Error(`Only ${seed.length} distinct usable packages; no output written (target ${limit}). Check file and mapping.`);
const js='/** Generated from a user-supplied registry CSV; review provenance and package matching before deployment. */\nexport const RU_BASE_SOURCE='+JSON.stringify(RU_BASE_SOURCE)+';\nexport const CRPT_REGISTRY_URL='+JSON.stringify(CRPT_REGISTRY_URL)+';\nexport const RU_PHARMA_CATALOG=Object.freeze('+JSON.stringify(seed,null,2)+'.map(Object.freeze));\nexport const RU_UNCONFIRMED=Object.freeze('+JSON.stringify(RU_UNCONFIRMED,null,2)+');\n';
await writeFile(output,js,{encoding:'utf8',flag:'wx'});console.log(`Created ${seed.length} distinct package rows, ${seen.size} code keys; skipped ${skipped}. Review ${output} before replacing js/data/ru_pharma_catalog.js.`);
