// Datos inventados para el modo local: catálogo, contenido y cuentas de ejemplo.
import {readFile} from 'node:fs/promises';
import {esquemaCatalogo,publicarCatalogo,calcularPrecio} from '../../../src/lib/catalogo-modelo.ts';
import {hashClave} from '../../../datos/cuentas/cripto.ts';
export const CLAVE='Local!2345';
export const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const articulos=[{codigo:'QA-RED-1',nombre:'Tarjeta de red QA',costo:20,stock:48},{codigo:'QA-RED-2',nombre:'Tarjeta de red QA dos',costo:30,stock:60}];
export const PRODUCTO='eurocomp-qa-tarjeta-de-red',MANUAL='manual-qa-equipo-propio';
export async function catalogoFicticio(){
 const inicial=JSON.parse(await readFile('src/lib/catalogo-inicial.json','utf8')),plantilla=inicial.productos[0],ahora=new Date().toISOString();
 const comun={...plantilla,imagen:'/imagenes/logo-principal.png',imagenes:[],publicado:true,destacado:false,costoCrc:null,precioReferencia:null,revisionPrecio:false};
 const privado=esquemaCatalogo.parse({...inicial,gestion:'manual',productos:[
  {...comun,id:PRODUCTO,nombre:{es:'Tarjeta de red QA',en:'QA network card'},codigoFabricante:'QA-RED-1',codigoEurocomp:'QA-RED-1',eurocomp:{codigo:'QA-RED-1',stock:48,costo:20,moneda:'USD',actualizado:ahora},costoUsd:20,precioManual:calcularPrecio(20,inicial.ajustes)},
  {...comun,id:MANUAL,origen:'manual',nombre:{es:'Equipo propio QA',en:'QA own device'},codigoFabricante:'QA-PROPIO',codigoEurocomp:undefined,eurocomp:undefined,stockManual:200,inventarioPropio:true,disponibilidadReferencia:'consultar',costoUsd:null,precioManual:25000},
  ...inicial.productos.slice(1)
 ]});
 return {privado,visible:publicarCatalogo(privado)};
}
/** local: función que llama a la puerta del Worker local. */
export async function sembrar(local){
 const servicio={rol:'servicio'},bien=r=>{if(r?.error)throw new Error(`SIEMBRA ${r.error.code??''} ${r.error.message}`);return r?.data;};
 const {privado,visible}=await catalogoFicticio();
 bien(await local('llamar','sincronizar_catalogo',{privado,visible,revision_esperada:0},servicio));
 const contenido=JSON.parse(await readFile('src/lib/contenido-base.json','utf8'));
 for(const tabla of ['contenido_privado','contenido_publico'])bien(await local('consultar',{tabla,accion:'upsert',filas:{id:1,contenido}},servicio));
 await crearCuenta(local,{id:uuid(1),correo:'admin@example.com',nombre:'Administración Local',administrador:true});
 await crearCuenta(local,{id:uuid(2),correo:'cliente@example.com',nombre:'Cliente Local'});
}
/** Cuenta confirmada con contraseña CLAVE, usando las mismas operaciones que la aplicación. */
export async function crearCuenta(local,{id,correo,nombre,administrador=false,idioma='es'}){
 const ahora=new Date().toISOString(),op=async(n,a)=>{const r=await local('cuentas',n,a);if(r?.error)throw new Error(`CUENTA ${typeof r.error==='string'?r.error:r.error.message}`);return r;};
 await op('cuentas_importar',{usuarios:[{id,email:correo,raw_user_meta_data:{nombre_completo:nombre,idioma},email_confirmed_at:ahora,created_at:ahora}]});
 if(administrador)await local('consultar',{tabla:'perfiles',accion:'upsert',filas:{id,nombre,rol:'administrador',activo:true}},{rol:'servicio'});
 // El camino de una persona importada: enlace de recuperación y contraseña nueva.
 const enlace='semilla-'+id,sesion='semilla-sesion-'+id;
 await op('cuentas_crear_enlace',{correo,tipo:'recovery',hash:enlace});
 await op('cuentas_usar_enlace',{hash:enlace,tipo:'recovery',nueva:{token:sesion,previa:null}});
 await op('cuentas_cambiar_clave',{sesion,anterior:null,clave:await hashClave(CLAVE),nueva:{token:sesion+'-2',previa:null}});
 await op('cuentas_salir',{sesion:sesion+'-2',alcance:'global'});
}
