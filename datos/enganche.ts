// Punto de enganche con datos/cuentas/. El núcleo no conoce las tablas de cuentas: solo hace estas preguntas.
// datos/cuentas/ debe llamar una vez, al cargar el módulo: registrarCuentas({existeUsuario,cuentaHabilitada,...}).
// Sin registro todo se niega y correoConfirmado falla con NO_PORTADO. Al eliminar un usuario, cuentas llama antes a alBorrarUsuario(ctx,id) de escritura.ts,
// que aplica los ON DELETE CASCADE / SET NULL que hoy apuntan a auth.users. Sus tablas se agregan con aplicarMigraciones.
import {ErrorDatos,type Contexto} from './tipos';
export interface EngancheCuentas{
 /** ¿Hay una fila en auth.users con ese id? (sustituye las claves foráneas a auth.users) */
 existeUsuario(ctx:Contexto,id:string):boolean;
 /** public.cuenta_habilitada() para ctx.identidad. */
 cuentaHabilitada(ctx:Contexto):boolean;
 /** public.es_administrador_identificado(): rol y cuenta activos, sin exigir doble factor. */
 esAdministradorIdentificado(ctx:Contexto):boolean;
 /** public.es_administrador_activo(): lo anterior más sesión aal2 viva con factor verificado. */
 esAdministradorActivo(ctx:Contexto):boolean;
 /** Correo de esa cuenta solo si existe y lo confirmó; si no, null. Lo usa mis_pedidos. */
 correoConfirmado(ctx:Contexto,usuarioId:string):string|null;
}
const cerrado:EngancheCuentas={existeUsuario:()=>false,cuentaHabilitada:()=>false,esAdministradorIdentificado:()=>false,esAdministradorActivo:()=>false,
 correoConfirmado:()=>{throw new ErrorDatos('NO_PORTADO','Cuentas sin registrar: correoConfirmado');}};
let actual=cerrado;
export function registrarCuentas(enganche:EngancheCuentas){actual=enganche;}
export const cuentas=()=>actual;
