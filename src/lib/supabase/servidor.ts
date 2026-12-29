import {cookiesSesion} from './cookies-sesion';
import 'server-only';
import { createServerClient } from '@supabase/ssr';
import {clienteSesion,comoClienteApp} from '../datos/servidor';
import {usaCloudflare} from '../datos/origen';
import { cookies } from 'next/headers';
import { configuracionSupabase } from './configuracion';
export async function crearClienteServidor() {
  if (usaCloudflare()) return clienteSesion();
  const configuracion = configuracionSupabase();
  if (!configuracion) return null;
  const almacen = await cookies();
  return comoClienteApp(createServerClient(configuracion.url, configuracion.llave, {
    cookieOptions:cookiesSesion(configuracion.url),
    cookies: {
      getAll: () => almacen.getAll(),
      setAll: nuevas => {
        try { nuevas.forEach(({name, value, options}) => almacen.set(name, value, options)); }
        catch { /* El proxy renueva cookies cuando el componente solo puede leerlas. */ }
      }
    }
  }));
}
