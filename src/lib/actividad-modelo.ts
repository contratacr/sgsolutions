import {z} from 'zod';
import {rutaPublica} from './analitica-modelo';
/** Tipos con valor para el recorrido de un visitante. Los demas (scroll, filtros, formularios) solo se cuentan en agregado. */
export const tiposActividad=['pagina','producto','carrito','plan','plan_revisado','whatsapp','correo','telefono','mapa','red_social','galeria','pedido_revisado','busqueda'] as const;
/** Terminos de busqueda: sin correos, numeros largos (tarjetas, telefonos, cedulas), contrasenas ni enlaces; maximo 60 caracteres. */
export function limpiarTermino(texto:string):string|null{
 const t=texto.replace(/[\u0000-\u001f\u007f\s]+/g,' ').trim().slice(0,60);
 if(!t||t.includes('@')||t.replace(/\D/g,'').length>=9||/(contrase|passw|clave|cvv|cvc|https?:\/\/)/i.test(t))return null;
 return t;
}
export const eventoActividad=z.object({
 id:z.uuid(),sesion:z.uuid(),visitante:z.uuid(),tipo:z.enum(tiposActividad),ruta:z.string().refine(rutaPublica),
 detalle:z.string().max(100).regex(/^[a-zA-Z0-9_.:/-]*$/),dispositivo:z.enum(['movil','escritorio']),idioma:z.enum(['es','en']),
 campana:z.string().max(60).regex(/^[a-z0-9_-]*$/),termino:z.string().max(60).optional(),resultados:z.number().int().min(0).max(999999).optional()
}).strict().refine(e=>e.tipo==='busqueda'?Boolean(e.termino&&limpiarTermino(e.termino)===e.termino):e.termino===undefined&&e.resultados===undefined);
export type EventoActividad=z.infer<typeof eventoActividad>;
export const vinculoCuenta=z.object({visitante:z.uuid()}).strict();
/** Panel: filtros en la URL. Todos opcionales; el servidor valida cada uno. */
export const periodosActividad=['hoy','7','30','rango'] as const;
export type FiltrosActividad={periodo:typeof periodosActividad[number];desde?:string;hasta?:string;campana?:string;dispositivo?:'movil'|'escritorio';idioma?:'es'|'en';compra?:boolean;cuenta?:boolean;termino?:string;visitante?:string;cursor?:string};
