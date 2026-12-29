import {VERSION_POLITICAS} from '@/lib/politicas';
import {retornoCompra} from '@/lib/retorno-compra';
import {solicitudCuenta,errorCuenta} from '@/lib/cuenta-errores';
import { NextRequest, NextResponse } from 'next/server';
import { crearClienteCuenta } from '@/lib/supabase/cuenta';
import { cookies } from 'next/headers';

export async function GET(request: NextRequest) {
  // Next puede construir request.url con localhost aunque la petición use 127.0.0.1.
  const host=request.headers.get('host')??'';
  const origen = (process.env.NODE_ENV === 'development' || process.env.SG_ENTORNO === 'local') && /^(127\.0\.0\.1|localhost):\d{1,5}$/.test(host)
    ? `http://${host}` : new URL(request.url).origin;
  const almacenRetorno=await cookies();
  const regreso=retornoCompra(almacenRetorno.get('sg-retorno-compra')?.value);
  const destino = new URL('/cuenta', origen);
  if(regreso)destino.searchParams.set('retorno',regreso);
  const fallo=request.nextUrl.searchParams.get('error');
  if(fallo){
    destino.searchParams.set('error',request.nextUrl.searchParams.get('error_code')==='user_banned'?'bloqueada':fallo==='access_denied'?'cancelado':'oauth');
    (await cookies()).delete('sg-aceptacion-oauth');
    return NextResponse.redirect(destino);
  }
  const codigo = request.nextUrl.searchParams.get('code');
  const hash = request.nextUrl.searchParams.get('token_hash');
  const tipo = request.nextUrl.searchParams.get('type');
  if ((codigo && codigo.length > 2048) || (!codigo && (!hash || hash.length > 2048 || !['email', 'magiclink', 'signup', 'recovery', 'email_change'].includes(tipo ?? '')))) {
    destino.searchParams.set('error', 'acceso');
    return NextResponse.redirect(destino);
  }
  const cliente = await crearClienteCuenta();
  if (!cliente) {
    destino.searchParams.set('error', 'configuracion');
    return NextResponse.redirect(destino);
  }
  const { error } = await solicitudCuenta(()=>codigo
    ? cliente.auth.exchangeCodeForSession(codigo, request.nextUrl.searchParams.get('state'))
    : cliente.auth.verifyOtp({ token_hash: hash!, type: tipo! }));
  if(!error && codigo){
    const almacen=await cookies();
    const aceptacion=almacen.get('sg-aceptacion-oauth')?.value;
    if(aceptacion){
      const guardado=await solicitudCuenta(()=>cliente.auth.updateUser({data:{aceptacion_terminos_fecha:aceptacion,aceptacion_terminos_version:VERSION_POLITICAS}}));
      if(guardado.error){
        await solicitudCuenta(()=>cliente.auth.signOut());
        destino.searchParams.set('error','conexion');
        return NextResponse.redirect(destino);
      }
      almacen.delete('sg-aceptacion-oauth');
    }
  }
  if (error) {
    (await cookies()).delete('sg-aceptacion-oauth');
    destino.searchParams.set('error',errorCuenta(error)==='cuentaBloqueada'?'bloqueada':errorCuenta(error)==='conexion'?'conexion':codigo?'oauth':'acceso');
  }
  else if (tipo === 'recovery' || request.nextUrl.searchParams.get('flujo') === 'recuperar') {
    const respuesta=await solicitudCuenta(()=>cliente.auth.getUser());
    const usuario='data' in respuesta?respuesta.data.user:null;
    if (usuario) {
      (await cookies()).set('sg-recuperacion', usuario.id, {httpOnly:true,secure:request.nextUrl.protocol==='https:',sameSite:'lax',path:'/cuenta',maxAge:600});
      return NextResponse.redirect(new URL('/cuenta/recuperar',origen));
    } else destino.searchParams.set('error','acceso');
  }
  if(!error&&tipo==='email_change'){destino.searchParams.delete('retorno');destino.searchParams.set('seccion','seguridad');}
  else if(!error&&regreso){
    const habilitada=await solicitudCuenta(()=>cliente.rpc('cuenta_habilitada'));
    if('data' in habilitada&&habilitada.data===false){await cliente.auth.signOut();destino.searchParams.set('error','bloqueada');}
    else{almacenRetorno.set('sg-retorno-compra','',{path:'/cuenta',maxAge:0});return NextResponse.redirect(new URL(regreso,origen));}
  }
  return NextResponse.redirect(destino);
}
