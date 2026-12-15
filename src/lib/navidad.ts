/**
 * Toque navideño del sitio (gorro en el logo y nieve en la tienda pública).
 * Único lugar donde se define la temporada; fuera de estas fechas todo se apaga solo.
 * Hora de Costa Rica (UTC-6, sin horario de verano): del 1 de diciembre de 2026 al 6 de enero de 2027, inclusive.
 */
export const NAVIDAD_DESDE=Date.parse('2026-12-01T00:00:00-06:00');
export const NAVIDAD_HASTA=Date.parse('2027-01-07T00:00:00-06:00');
export const navidadActiva=(ahora:number=Date.now())=>ahora>=NAVIDAD_DESDE&&ahora<NAVIDAD_HASTA;
/** Rutas de compra, pago, pedidos, cuenta y administración: nunca llevan nieve. */
const SIN_NIEVE=['/finalizar-compra','/pagar','/pago','/compra','/pedido','/pedidos','/cuenta','/panel','/admin','/acceso','/vista-previa','/api'];
export const rutaConNieve=(ruta:string)=>!SIN_NIEVE.some(base=>ruta===base||ruta.startsWith(`${base}/`));
