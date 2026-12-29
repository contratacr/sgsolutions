import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {clienteAnonimo,comoClienteApp} from '../datos/servidor';
import {usaCloudflare} from '../datos/origen';
import {configuracionSupabase} from './configuracion';
/** Cliente sin cookies ni sesión: lo que lee puede compartirse entre visitantes. */
export function crearClienteAnonimo(){
 if(usaCloudflare())return clienteAnonimo();
 const c=configuracionSupabase();
 return c?comoClienteApp(createClient(c.url,c.llave,{auth:{persistSession:false,autoRefreshToken:false}})):null;
}
