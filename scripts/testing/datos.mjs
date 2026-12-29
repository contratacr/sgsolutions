// Pruebas de la capa de datos en paralelo; todas locales y sin red.
import {spawn} from 'node:child_process';
import {readdir} from 'node:fs/promises';
const pruebas=(await readdir('tests/datos')).filter(f=>f.endsWith('.mjs')&&f!=='postgres.mjs');
const codigos=await Promise.all(pruebas.map(f=>new Promise(fin=>spawn(process.execPath,['--import','tsx',`tests/datos/${f}`],{stdio:'inherit'}).on('close',codigo=>{if(codigo)console.error(`FALLÓ ${f}`);fin(codigo);}))));
process.exitCode=codigos.some(Boolean)?1:0;
