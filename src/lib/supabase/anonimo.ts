import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {configuracionSupabase} from './configuracion';
/** Cliente sin cookies ni sesión: lo que lee puede compartirse entre visitantes. */
export function crearClienteAnonimo(){
 const c=configuracionSupabase();
 return c?createClient(c.url,c.llave,{auth:{persistSession:false,autoRefreshToken:false}}):null;
}
