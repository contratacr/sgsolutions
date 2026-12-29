import {cookiesSesion} from './cookies-sesion';
import 'server-only';
import { createServerClient } from '@supabase/ssr';
import {clienteSesion,comoClienteApp} from '../datos/servidor';
import {usaCloudflare} from '../datos/origen';
import { cookies } from 'next/headers';
import { configuracionCuenta } from './configuracion-cuenta';

export async function crearClienteCuenta() {
  if (usaCloudflare()) return clienteSesion();
  const configuracion = configuracionCuenta();
  if (!configuracion) return null;
  const almacen = await cookies();
  return comoClienteApp(createServerClient(configuracion.url, configuracion.llave, {cookieOptions:cookiesSesion(configuracion.url),cookies:{
    getAll: () => almacen.getAll(),
    setAll: nuevas => {
      try { nuevas.forEach(({name,value,options}) => almacen.set(name,value,options)); }
      catch { /* El proxy renueva la sesión fuera de Server Components. */ }
    },
  }}));
}
