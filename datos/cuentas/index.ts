// Conecta cuentas con el núcleo. Se importa una vez (datos/funciones/todas.ts); migracionesCuentas se suma a las de objeto.ts.
import {registrarCuentas} from '../enganche';
import {definirFuncion} from '../funciones';
import type {Contexto,Sql} from '../tipos';
import {cuentaHabilitada,esAdministradorActivo,esAdministradorIdentificado,funcionesCuentas} from './funciones';
import {correoConfirmado,existeUsuario,operacionesCuentas,type Operaciones} from './operaciones';
registrarCuentas({existeUsuario,cuentaHabilitada,esAdministradorIdentificado,esAdministradorActivo,correoConfirmado});
for(const [nombre,funcion] of Object.entries(funcionesCuentas))definirFuncion(nombre,funcion);
/**
 * Entrada del objeto para el servicio de cuentas: una operación = una transacción, con identidad de servicio.
 * Es aparte de llamarFuncion a propósito: estos pasos internos no se pueden pedir con rpc().
 */
export function ejecutarCuentas<K extends keyof Operaciones>(base:{sql:Sql;transaccion<T>(accion:()=>T):T;ahora?:()=>Date},nombre:K,args:Parameters<Operaciones[K]>[1]):ReturnType<Operaciones[K]>{
 if(!Object.hasOwn(operacionesCuentas,nombre))throw new Error('OPERACION_DESCONOCIDA');
 const inicio=(base.ahora??(()=>new Date()))(),ctx:Contexto={sql:base.sql,identidad:{rol:'servicio'},ahora:()=>new Date(inicio)};
 return base.transaccion(()=>operacionesCuentas[nombre](ctx,args as Record<string,unknown>));
}
export {migracionesCuentas} from './esquema';
export {permitirAltaFactor,resolverIdentidad,type Operaciones} from './operaciones';
