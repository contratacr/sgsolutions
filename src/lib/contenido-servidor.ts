import "server-only";
import { cache } from "react";
import base from "./contenido-base.json";
import { esquemaContenido } from "./contenido-modelo";
import { crearClienteServidor } from "./supabase/servidor";
import {leerLocal} from './admin-local';
import {conTtl} from './cache-ttl';
import {crearClienteAnonimo} from './supabase/anonimo';
export const contenidoInicial = esquemaContenido.parse(base);
export const leerContenido = cache(async () => {
  const local=await leerLocal('contenido');
  if(local){const contenido=esquemaContenido.parse(local.contenido);return {...contenido,casos:contenido.casos.filter(c=>c.publicado)};}
  const c = await crearClienteServidor();
  if (!c) return contenidoInicial;
  const { data } = await c
    .from("contenido_publico")
    .select("contenido")
    .eq("id", 1)
    .maybeSingle();
  const p = esquemaContenido.safeParse(data?.contenido);
  return p.success ? p.data : contenidoInicial;
});

// La lectura compartida no usa las cookies del visitante y falla en voz alta: así nunca se guarda el respaldo para los demás.
async function leerContenidoCompartido(){
  const c=crearClienteAnonimo();
  if(!c) return contenidoInicial;
  const {data,error}=await c.from('contenido_publico').select('contenido').eq('id',1).maybeSingle();
  const p=esquemaContenido.safeParse(data?.contenido);
  if(error||!p.success) throw new Error('CONTENIDO_NO_DISPONIBLE');
  return p.data;
}

/** Para pintar páginas públicas: reutiliza la lectura entre solicitudes durante 30 s. Pagos y panel usan leerContenido (siempre fresco). */
export const leerContenidoRapido = cache(async () => process.env.SG_ENTORNO==='local' ? leerContenido() : conTtl('contenido-publico',30_000,leerContenidoCompartido).catch(error=>{console.error('CONTENIDO_COMPARTIDO_NO_DISPONIBLE',error instanceof Error?error.message:'desconocido');return contenidoInicial;}));
