import 'server-only';
import {rutaPedido} from './enlace-pedido';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {elegirServicio} from './datos/servidor';
import {usaCloudflare} from './datos/origen';

export type EstadoPedidoManual = 'revision' | 'pendiente_pago' | 'comprobante_recibido' | 'pagado' | 'cancelado';
export type MetodoPedidoManual = 'sinpe' | 'transferencia';

export function configuracionPedidosManuales() {
  if (process.env.PEDIDOS_MANUALES_ACTIVOS !== '1') return null;
  const nueva = usaCloudflare();
  // Con la base nueva no hay dirección ni llave: el acceso es el binding del Worker.
  const url = nueva ? '' : process.env.SUPABASE_URL;
  const llave = nueva ? '' : process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secreto = process.env.PEDIDOS_ENLACE_SECRET;
  const origen = process.env.PEDIDOS_ORIGEN_PUBLICO;
  if (url === undefined || llave === undefined || !nueva && (!url || !llave) || !secreto || secreto.length < 32 || !origen) return null;
  try {
    if (!nueva && process.env.SG_ENTORNO === 'local' && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) return null;
    const sitio = new URL(origen);
    if (sitio.protocol !== 'https:' && !(['local', 'test'].includes(process.env.SG_ENTORNO ?? '') && (sitio.origin === 'http://127.0.0.1:3107' || process.env.SG_ENTORNO==='local'&&process.env.SG_PRUEBAS_INTEGRACION==='1'&&['127.0.0.1','localhost'].includes(sitio.hostname)))) return null;
    return { url, llave, secreto, origen: sitio.origin };
  } catch { return null; }
}

export function basePedidosManuales(config: NonNullable<ReturnType<typeof configuracionPedidosManuales>>) {
  return elegirServicio(() => createClient(config.url, config.llave, { auth: { persistSession: false, autoRefreshToken: false } }));
}

export {referenciaPedido as numeroPedido} from './referencia-pedido';
export function accesoPedido(config: NonNullable<ReturnType<typeof configuracionPedidosManuales>>, id: string) {
  return createHmac('sha256', config.secreto).update(`pedido:${id}`).digest('hex');
}
export function accesoValido(config: NonNullable<ReturnType<typeof configuracionPedidosManuales>>, id: string, token: string) {
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{64}$/.test(token)) return false;
  return timingSafeEqual(Buffer.from(accesoPedido(config, id), 'hex'), Buffer.from(token, 'hex'));
}

export function enlacePedido(config: NonNullable<ReturnType<typeof configuracionPedidosManuales>>, id: string, origen: string) {
  return new URL(rutaPedido(id, accesoPedido(config, id)), origen).href;
}

export const estadosPermitidos: Record<EstadoPedidoManual, EstadoPedidoManual[]> = {
  revision: ['pendiente_pago', 'cancelado'],
  pendiente_pago: ['comprobante_recibido', 'pagado', 'cancelado'],
  comprobante_recibido: ['pendiente_pago', 'pagado', 'cancelado'],
  pagado: [],
  cancelado: [],
};
