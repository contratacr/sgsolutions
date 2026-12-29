// Funciones SQL que dependían de `auth`, con el mismo nombre, argumentos, resultado y errores que en supabase/migrations.
// No había disparadores sobre auth.users: crear una cuenta nunca crea un perfil; los perfiles nacen en gestionar_acceso_usuario.
import {ErrorDatos,fechaTexto,type Contexto,type Funcion,type Valor} from '../tipos';
const fila=<T>(ctx:Contexto,consulta:string,...p:Valor[])=>ctx.sql.exec(consulta,...p).toArray()[0] as T|undefined;
const yo=(ctx:Contexto)=>ctx.identidad.rol==='usuario'?ctx.identidad.usuarioId:null;
const ya=(ctx:Contexto)=>fechaTexto(ctx.ahora());
const fallo=(mensaje:string)=>new ErrorDatos('P0001',mensaje);
const sinPermiso=()=>new ErrorDatos('42501','SIN_PERMISO');
const vigente="u.deleted_at is null and (u.banned_until is null or u.banned_until<=?) and coalesce(e.estado,'activo')='activo'";
const nombreSql="coalesce(u.raw_user_meta_data->>'nombre_completo',u.raw_user_meta_data->>'full_name','')";
const cortar=(v:string,n:number)=>[...v].slice(0,n).join('');
function uuid(v:unknown){
 if(v===null||v===undefined)return null;
 if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(v)))throw new ErrorDatos('22P02',`invalid input syntax for type uuid: "${v}"`);
 return String(v).toLowerCase();
}
export function esAdministradorIdentificado(ctx:Contexto){
 const id=yo(ctx);
 return !!id&&!!fila(ctx,`select 1 x from perfiles p join auth_users u on u.id=p.id left join estado_cuentas_usuario e on e.usuario_id=u.id where p.id=? and p.activo=1 and p.rol='administrador' and ${vigente}`,id,ya(ctx));
}
/** Exige la misma sesión aal2 vigente y el mismo factor verificado que la produjo. */
export function esAdministradorActivo(ctx:Contexto){
 const i=ctx.identidad;
 return i.rol==='usuario'&&i.aal==='aal2'&&esAdministradorIdentificado(ctx)&&!!fila(ctx,"select 1 x from auth_sessions s join auth_mfa_factors f on f.id=s.factor_id where s.id=? and s.user_id=? and s.aal='aal2' and s.vence_en>? and f.user_id=s.user_id and f.factor_type='totp' and f.status='verified'",i.sesionId,i.usuarioId,ya(ctx));
}
export function cuentaHabilitada(ctx:Contexto){
 const id=yo(ctx);
 return !!id&&!!fila(ctx,`select 1 x from auth_users u left join estado_cuentas_usuario e on e.usuario_id=u.id where u.id=? and ${vigente}`,id,ya(ctx));
}
const exigirAdmin=(ctx:Contexto)=>{if(!esAdministradorActivo(ctx))throw sinPermiso();};
const auditar=(ctx:Contexto,usuario:string|null,accion:string)=>{
 if(!usuario)throw new ErrorDatos('23502','null value in column "usuario_id" of relation "gestiones_usuarios" violates not-null constraint');
 ctx.sql.exec('insert into gestiones_usuarios(usuario_id,actor_id,accion,creado_en) values(?,?,?,?)',usuario,yo(ctx),accion,ya(ctx));
};

const funciones:Record<string,Funcion>={
 es_administrador_identificado:esAdministradorIdentificado,
 es_administrador_activo:esAdministradorActivo,
 cuenta_habilitada:cuentaHabilitada,
 estado_mfa_administradores(ctx){
  exigirAdmin(ctx);
  return Object.fromEntries(ctx.sql.exec<{id:string;listo:number}>("select p.id,exists(select 1 from auth_mfa_factors f where f.user_id=p.id and f.factor_type='totp' and f.status='verified') listo from perfiles p where p.rol='administrador' and p.activo=1").toArray().map(f=>[f.id,!!f.listo]));
 },
 listar_usuarios_panel(ctx,{busqueda,pagina=1,filtro}){
  exigirAdmin(ctx);
  const vista=filtro??'todos',n=pagina as number;
  if(!Number.isInteger(n)||n<1||n>100000||!['todos','administradores','clientes','bloqueados','sin_confirmar'].includes(String(vista)))throw fallo('DATOS_INVALIDOS');
  const texto=cortar(String(busqueda??'').replace(/^ +| +$/g,''),150).toLowerCase();
  // La búsqueda va en JS: lower() de SQLite no entiende tildes. Basta para miles de cuentas; si crecen más, guardar una columna normalizada.
  const todas=ctx.sql.exec<Record<string,string|number|null>>(`select u.id,u.email correo,${nombreSql} nombre,u.created_at creado_en,u.last_sign_in_at ultimo_acceso,u.email_confirmed_at is not null confirmado,p.rol rol_equipo,p.activo equipo_activo,
   case when e.estado='eliminando' then 'eliminando' when e.estado='bloqueado' or u.banned_until>? then 'bloqueado' else 'activo' end estado_cuenta,coalesce(e.version,0) version_gestion
   from auth_users u left join perfiles p on p.id=u.id left join estado_cuentas_usuario e on e.usuario_id=u.id where u.deleted_at is null order by u.created_at desc,u.id`,ya(ctx)).toArray();
  const filtradas=todas.filter(f=>{
   const admin=f.rol_equipo==='administrador'&&f.equipo_activo===1;
   return (!texto||String(f.correo??'').toLowerCase().includes(texto)||String(f.nombre).toLowerCase().includes(texto))
    &&(vista==='todos'||vista==='administradores'&&admin||vista==='clientes'&&!admin||vista==='bloqueados'&&f.estado_cuenta!=='activo'||vista==='sin_confirmar'&&!f.confirmado);
  });
  return {usuarios:filtradas.slice((n-1)*25,n*25).map(f=>({...f,nombre:cortar(String(f.nombre),150),confirmado:!!f.confirmado,rol_cliente:'particular',equipo_activo:f.equipo_activo===null?null:!!f.equipo_activo})),total:filtradas.length};
 },
 gestionar_acceso_usuario(ctx,args){
  exigirAdmin(ctx);
  const usuario=uuid(args.usuario),accion=args.accion as string,rol=(args.nuevo_rol??null) as string|null,version=args.version_esperada;
  if(!['rol','bloquear','desbloquear','eliminar'].includes(accion)||version===null||version===undefined)throw fallo('DATOS_INVALIDOS');
  const u=fila<{confirmado:number;vetado:number;nombre:string}>(ctx,"select u.email_confirmed_at is not null confirmado,coalesce(u.banned_until>?,0) vetado,coalesce(nullif(u.raw_user_meta_data->>'nombre_completo',''),nullif(u.raw_user_meta_data->>'full_name',''),u.email,'Usuario') nombre from auth_users u where u.id=? and u.deleted_at is null",ya(ctx),usuario);
  if(!u||!usuario)throw fallo('USUARIO_NO_EXISTE');
  const perfil=fila<{rol:string;activo:number}>(ctx,'select rol,activo from perfiles where id=?',usuario),anterior=perfil?.activo?perfil.rol:'sin_acceso';
  const estado=fila<{estado:string;version:number}>(ctx,'select estado,version from estado_cuentas_usuario where usuario_id=?',usuario)??{estado:'activo',version:0};
  if(estado.version!==Number(version))throw fallo('CONFLICTO');
  if(accion==='rol'&&rol!=='sin_acceso'&&rol!=='administrador')throw fallo('DATOS_INVALIDOS');
  const quita=accion==='bloquear'||accion==='eliminar'||accion==='rol'&&rol!=='administrador';
  if(usuario===yo(ctx)&&quita)throw fallo('PROPIA_CUENTA');
  if(anterior==='administrador'&&quita&&fila<{n:number}>(ctx,`select count(*) n from perfiles p join auth_users u on u.id=p.id left join estado_cuentas_usuario e on e.usuario_id=p.id where p.activo=1 and p.rol='administrador' and ${vigente}`,ya(ctx))!.n<=1)throw fallo('ULTIMO_ADMIN');
  if(estado.estado==='eliminando'&&accion!=='eliminar')throw fallo('ELIMINACION_PENDIENTE');
  if(accion==='rol'){
   if(rol==='administrador'){
    if(estado.estado!=='activo'||!u.confirmado||u.vetado)throw fallo('CONFIRMACION_REQUERIDA');
    ctx.sql.exec("insert into perfiles(id,nombre,rol,activo,creado_en) values(?,?,'administrador',1,?) on conflict(id) do update set rol=excluded.rol,activo=1",usuario,cortar(u.nombre,150),ya(ctx));
   }else ctx.sql.exec('update perfiles set activo=0 where id=?',usuario);
  }else if(accion!=='desbloquear')ctx.sql.exec('update perfiles set activo=0 where id=?',usuario);
  const nuevo=accion==='bloquear'?'bloqueado':accion==='eliminar'?'eliminando':accion==='desbloquear'?'activo':estado.estado;
  ctx.sql.exec('insert into estado_cuentas_usuario(usuario_id,estado,version) values(?,?,?) on conflict(usuario_id) do update set estado=excluded.estado,version=excluded.version',usuario,nuevo,estado.version+1);
  auditar(ctx,usuario,accion==='eliminar'?'eliminacion_solicitada':accion);return null;
 },
 registrar_gestion_usuario(ctx,{usuario,accion}){
  exigirAdmin(ctx);
  if(!['perfil','correo','recuperacion','confirmacion','eliminado'].includes(String(accion)))throw fallo('DATOS_INVALIDOS');
  auditar(ctx,uuid(usuario),String(accion));return null;
 },
 historial_gestion_usuario(ctx,{usuario}){
  exigirAdmin(ctx);const actor="coalesce(u.raw_user_meta_data->>'nombre_completo',u.email,'') actor",id=uuid(usuario);
  return ctx.sql.exec(`select accion,creado_en,actor from (
   select g.accion,g.creado_en,${actor},g.id orden from gestiones_usuarios g left join auth_users u on u.id=g.actor_id where g.usuario_id=?
   union all select 'tipo_cliente',h.creado_en,${actor},h.id from historial_roles_clientes h left join auth_users u on u.id=h.asignado_por where h.usuario_id=?
  ) order by creado_en desc,orden desc limit 20`,id,id).toArray();
 },
 desactivar_mi_cuenta(ctx){
  const id=yo(ctx),u=id&&fila<{last_sign_in_at:string|null}>(ctx,'select last_sign_in_at from auth_users where id=? and email_confirmed_at is not null and deleted_at is null',id);
  const negar=(m:string)=>new ErrorDatos('42501',m);
  if(!u)throw negar('SIN_SESION');
  if(fila(ctx,"select 1 x from perfiles where id=? and activo=1 and rol='administrador'",id))throw negar('ADMIN_PROTEGIDO');
  if(!u.last_sign_in_at||u.last_sign_in_at<fechaTexto(new Date(ctx.ahora().getTime()-15*60000)))throw negar('REAUTENTICAR');
  if(!cuentaHabilitada(ctx))throw negar('SIN_SESION');
  ctx.sql.exec("insert into estado_cuentas_usuario(usuario_id,estado,version) values(?,'bloqueado',1) on conflict(usuario_id) do update set estado='bloqueado',version=estado_cuentas_usuario.version+1",id);
  auditar(ctx,id,'bloquear');return null;
 }
};
/** Igual que los `revoke ... from public,anon`: sin sesión no se ejecutan. */
export const funcionesCuentas:Record<string,Funcion>=Object.fromEntries(Object.entries(funciones).map(([nombre,f])=>[nombre,(ctx,args)=>{
 if(ctx.identidad.rol==='anon')throw new ErrorDatos('42501',`permission denied for function ${nombre}`);
 return f(ctx,args);
}]));
