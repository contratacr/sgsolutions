// Calcula qué espacios de nombres de textos usan los componentes de cliente de las páginas públicas.
// El proveedor raíz solo envía esos textos; panel, admin y vista previa reciben todos con su propio proveedor.
// Uso: node scripts/espacios-publicos.mjs          (regenera src/i18n/espacios-publicos.json)
//      node scripts/espacios-publicos.mjs --check  (falla si el archivo quedó desactualizado)
import {readdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,dirname,normalize} from 'node:path';
const raiz=new URL('..',import.meta.url).pathname;
const archivos=new Map();
(function recorrer(d){for(const e of readdirSync(join(raiz,d),{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory())recorrer(p);else if(/\.(tsx?|mjs)$/.test(e.name))archivos.set(p,readFileSync(join(raiz,p),'utf8'));}})('src');
function resolver(desde,esp){
 let base;
 if(esp.startsWith('@/'))base=join('src',esp.slice(2));else if(esp.startsWith('.'))base=normalize(join(dirname(desde),esp));else return null;
 for(const ext of ['.tsx','.ts','/index.tsx','/index.ts'])if(archivos.has(base+ext))return base+ext;
 return null;
}
const importa=new Map();
for(const [p,s] of archivos){const set=new Set();for(const m of s.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)){const r=resolver(p,m[1]);if(r)set.add(r);}importa.set(p,set);}
const esRaiz=p=>/^src\/app\/(?:.*\/)?(page|layout|route|template|loading|error|not-found|global-error|manifest|sitemap|robots)\.tsx?$/.test(p)&&!/^src\/app\/(panel|admin|vista-previa)\//.test(p);
const vistos=new Set(),pila=[...archivos.keys()].filter(esRaiz);
while(pila.length){const x=pila.pop();if(vistos.has(x))continue;vistos.add(x);for(const y of importa.get(x)??[])pila.push(y);}
const espacios=new Set();
for(const p of vistos){const s=archivos.get(p);
 if(/useTranslations\(\s*\)/.test(s)||/useMessages\(/.test(s))throw new Error(`Uso sin espacio de nombres en ${p}; no se puede reducir.`);
 for(const m of s.matchAll(/useTranslations\(\s*(['"])([^'"]+)\1\s*\)/g))espacios.add(m[2]);
 for(const m of s.matchAll(/useTranslations\(\s*([^'")\s][^)]*)\)/g))throw new Error(`Espacio dinámico en ${p}: ${m[0]}`);
}
const salida=JSON.stringify([...espacios].sort(),null,1)+'\n';
const destino=join(raiz,'src/i18n/espacios-publicos.json');
if(process.argv.includes('--check')){
 if(!existsSync(destino)||readFileSync(destino,'utf8')!==salida){console.error('src/i18n/espacios-publicos.json está desactualizado: ejecute node scripts/espacios-publicos.mjs');process.exit(1);}
 console.log(`Espacios de nombres públicos al día (${espacios.size}).`);
}else{writeFileSync(destino,salida);console.log(`Escrito ${espacios.size} espacios de nombres.`);}
